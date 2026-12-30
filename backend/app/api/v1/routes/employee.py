from __future__ import annotations

from datetime import date
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user, get_db, require_roles
from app.core.enums import UserRole
from app.core.exceptions import (
    DuplicateEmployeeEmailError,
    EmployeeNotFoundError,
)
from app.models.user import User
from app.schemas.employee import (
    AttendanceRecordResponse,
    AttendanceRecordUpsert,
    AttendanceSyncResponse,
    EmployeeCreate,
    EmployeeMarkLeftRequest,
    EmployeeOffboardingCheckResponse,
    EmployeeReactivateRequest,
    EmployeeResponse,
    EmployeeUpdate,
    StaffBatchPayrollRequest,
    StaffBatchPayrollResponse,
    StaffLedgerEntryCreate,
    StaffLedgerEntryResponse,
    StaffLedgerSummaryResponse,
    StaffPayrollPayRequest,
    StaffPayrollPayResponse,
    StaffPayrollPreviewResponse,
)
from app.services.employee_service import EmployeeService

router = APIRouter(prefix="/employees", tags=["Employee Management"])
service = EmployeeService()


@router.get(
    "",
    response_model=list[EmployeeResponse],
)
def list_employees(
    status_filter: str = Query(default="active", alias="status", pattern="^(active|left|all)$"),
    db: Session = Depends(get_db),
):
    """Retrieve employees filtered by active / left / all (defaults to active for pickers)."""
    return service.list_by_status(db, status_filter)


@router.post(
    "",
    response_model=EmployeeResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def create_employee(
    data: EmployeeCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a new employee profile."""
    try:
        return service.create(db, data, actor_id=current_user.id)
    except DuplicateEmployeeEmailError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@router.get(
    "/payroll/preview",
    response_model=StaffPayrollPreviewResponse,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def preview_payroll(
    month: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}$"),
    db: Session = Depends(get_db),
):
    """Preview monthly salary, commission, advances/shortage deductions, and net pay."""
    billing_month = month or date.today().strftime("%Y-%m")
    return service.payroll_preview(db, billing_month)


@router.post(
    "/payroll/pay-all",
    response_model=StaffBatchPayrollResponse,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def pay_all_salaries(
    data: StaffBatchPayrollRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Settle monthly salaries for all unpaid active staff in one batch."""
    return service.pay_all_salaries(db, data, actor_id=current_user.id)


@router.post(
    "/sync-from-users",
    response_model=list[EmployeeResponse],
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def sync_employees_from_users(
    db: Session = Depends(get_db),
):
    """Import active OPERATOR/MANAGER login accounts as Staff profiles."""
    return service.sync_from_users(db)


@router.get(
    "/attendance",
    response_model=list[AttendanceRecordResponse],
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def list_attendance(
    month: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}$"),
    db: Session = Depends(get_db),
):
    billing_month = month or date.today().strftime("%Y-%m")
    return service.list_attendance(db, billing_month)


@router.post(
    "/attendance",
    response_model=AttendanceRecordResponse,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def upsert_attendance(
    data: AttendanceRecordUpsert,
    db: Session = Depends(get_db),
):
    try:
        return service.upsert_attendance(db, data)
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post(
    "/attendance/sync-from-shifts",
    response_model=AttendanceSyncResponse,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def sync_attendance_from_shifts(
    attendance_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
):
    return service.sync_attendance_from_shifts(db, attendance_date or date.today())


@router.put(
    "/{uuid}",
    response_model=EmployeeResponse,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def update_employee(
    uuid: str,
    data: EmployeeUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Update an employee profile."""
    try:
        return service.update(db, uuid, data, actor_id=current_user.id)
    except EmployeeNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except DuplicateEmployeeEmailError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@router.get(
    "/{uuid}/offboarding-check",
    response_model=EmployeeOffboardingCheckResponse,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def offboarding_check(
    uuid: str,
    db: Session = Depends(get_db),
):
    """Check pending salary, advances, shortages, open shift, and record count before marking left or deleting."""
    try:
        return service.get_offboarding_check(db, uuid)
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post(
    "/{uuid}/mark-left",
    response_model=EmployeeResponse,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def mark_employee_left(
    uuid: str,
    data: EmployeeMarkLeftRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Safely mark a staff member as left, disable linked login, preserve all history."""
    try:
        return service.mark_as_left(db, uuid, data, actor_id=current_user.id)
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        msg = str(exc)
        code = status.HTTP_409_CONFLICT if "open shift" in msg.lower() else status.HTTP_400_BAD_REQUEST
        raise HTTPException(status_code=code, detail=msg) from exc


@router.post(
    "/{uuid}/reactivate",
    response_model=EmployeeResponse,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def reactivate_employee(
    uuid: str,
    data: EmployeeReactivateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Reactivate a left staff member with a required reason."""
    try:
        return service.reactivate(db, uuid, data, actor_id=current_user.id)
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.delete(
    "/{uuid}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def delete_employee(
    uuid: str,
    confirm_name: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Hard-delete an employee (ADMIN only, zero linked records, typed name confirmation required)."""
    try:
        service.delete(db, uuid, actor_id=current_user.id, confirm_name=confirm_name)
    except EmployeeNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        msg = str(exc)
        code = status.HTTP_409_CONFLICT if "linked records" in msg.lower() else status.HTTP_400_BAD_REQUEST
        raise HTTPException(status_code=code, detail=msg) from exc


@router.get(
    "/{uuid}/ledger",
    response_model=StaffLedgerSummaryResponse,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def get_employee_ledger(
    uuid: str,
    db: Session = Depends(get_db),
):
    """Get an employee's advance/loan/shortage balance and ledger entries."""
    try:
        return service.get_ledger(db, uuid)
    except EmployeeNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc


@router.post(
    "/{uuid}/ledger",
    response_model=StaffLedgerEntryResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def record_employee_ledger_entry(
    uuid: str,
    data: StaffLedgerEntryCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Record an advance, loan, shift shortage, commission, or repayment for an employee."""
    try:
        return service.record_ledger_entry(db, uuid, data, actor_id=current_user.id)
    except EmployeeNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc


@router.post(
    "/{uuid}/pay-salary",
    response_model=StaffPayrollPayResponse,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def pay_employee_salary(
    uuid: str,
    data: StaffPayrollPayRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Settle monthly salary, auto-deduct advances/shortages, and record expense."""
    try:
        return service.pay_salary(db, uuid, data, actor_id=current_user.id)
    except EmployeeNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
