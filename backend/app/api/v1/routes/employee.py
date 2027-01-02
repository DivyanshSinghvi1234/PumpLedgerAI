from __future__ import annotations

from datetime import date
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.csv_export import csv_streaming_response
from app.core.dependencies import get_current_user, get_db, require_roles
from app.core.enums import UserRole
from app.core.exceptions import (
    DuplicateEmployeeEmailError,
    EmployeeNotFoundError,
)
from app.models.employee import Employee
from app.models.staff_daily_record import StaffDailyRecord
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
from app.schemas.staff_daily import (
    StaffAcknowledgeRequest,
    StaffConfirmReceiptRequest,
    StaffConfirmShortageDeductionRequest,
    StaffDailyRecordResponse,
    StaffDailyRecordUpsertRequest,
    StaffDailyReversalRequest,
    StaffDailySummaryResponse,
    StaffHandoverSubmitRequest,
    StaffMonthlyHistoryResponse,
    StaffReviewRequest,
)
from app.services.employee_service import EmployeeService
from app.services.payroll_service import (
    PayrollConflictError,
    PayrollPermissionError,
    PayrollService,
)
from app.schemas.payroll import (
    BatchSafePayRequest,
    BatchSafePayResponse,
    BulkSalaryRequest,
    PayrollAdjustmentCreate,
    PayrollAdjustmentResponse,
    PayrollMonthResponse,
    PayrollRowResponse,
    ResolveNeedsReviewRequest,
    ReversePaymentRequest,
    SafePayrollPayRequest,
    SafePayrollPayResult,
    SalaryHistoryCreate,
    SalaryHistoryResponse,
    TimelineEvent,
)
from app.services.staff_daily_record_service import (
    DayLockedConflictError,
    StaffDailyRecordService,
)

router = APIRouter(prefix="/employees", tags=["Employee Management"])
service = EmployeeService()
payroll_service = PayrollService()
daily_service = StaffDailyRecordService()


@router.get(
    "",
    response_model=list[EmployeeResponse],
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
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
    "/me",
    response_model=EmployeeResponse | None,
)
def get_my_employee_profile(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return the Employee profile linked to the logged-in user (for My Shift)."""
    return db.scalar(
        select(Employee).where(Employee.user_id == current_user.id).limit(1)
    )


@router.get(
    "/daily-summary",
    response_model=StaffDailySummaryResponse,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def get_staff_daily_summary(
    on_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
):
    """Daily money summary across all staff (used by Staff cards, Day Closing, WhatsApp)."""
    return daily_service.get_daily_summary(db, on_date or date.today())


@router.get(
    "/payroll/safe",
    response_model=PayrollMonthResponse,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def get_safe_payroll(
    month: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}$"),
    db: Session = Depends(get_db),
):
    """Return safe monthly payroll (defaults to last completed month, Decimal math, status flags)."""
    return payroll_service.get_month_payroll(db, month)


@router.post(
    "/salaries/bulk",
    response_model=list[SalaryHistoryResponse],
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def bulk_set_salaries(
    data: BulkSalaryRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Set salaries & effective start dates for many staff at once (Owner/ADMIN only)."""
    try:
        return payroll_service.bulk_set_salaries(db, data, actor=current_user)
    except PayrollPermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post(
    "/payroll/pay-batch",
    response_model=BatchSafePayResponse,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def pay_batch_salaries_safe(
    data: BatchSafePayRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Atomically pay each selected employee with idempotency keys & per-person results."""
    return payroll_service.pay_batch_atomic(db, data, actor=current_user)


@router.post(
    "/payroll/payments/{payment_uuid}/reverse",
    response_model=SafePayrollPayResult,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def reverse_salary_payment(
    payment_uuid: str,
    data: ReversePaymentRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Reverse a salary payment without editing or deleting the original record."""
    try:
        return payroll_service.reverse_payment_atomic(db, payment_uuid, data, actor=current_user)
    except PayrollPermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except PayrollConflictError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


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
        return service.update(db, uuid, data, actor_id=current_user.id, actor=current_user)
    except PayrollPermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc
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
    "/{uuid}",
    response_model=EmployeeResponse,
)
def get_employee_detail(
    uuid: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get a single employee profile (attendants can only view their own)."""
    try:
        emp = service.get_by_uuid(db, uuid)
        daily_service.ensure_can_access_employee(current_user, emp)
        return emp
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.get(
    "/{uuid}/daily-records",
    response_model=StaffDailyRecordResponse,
)
def get_employee_daily_record(
    uuid: str,
    on_date: date | None = Query(default=None),
    shift_label: str = Query(default="ALL_DAY"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get the 10-item daily money record (attendants can only view their own)."""
    try:
        emp = service.get_by_uuid(db, uuid)
        daily_service.ensure_can_access_employee(current_user, emp)
        return daily_service.get_for_date(db, emp, on_date or date.today(), shift_label)
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.get(
    "/{uuid}/daily-records/history",
    response_model=StaffMonthlyHistoryResponse,
)
def get_employee_daily_history(
    uuid: str,
    month: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}$"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Month history of daily money records including locked snapshots & reversals."""
    try:
        emp = service.get_by_uuid(db, uuid)
        daily_service.ensure_can_access_employee(current_user, emp)
        return daily_service.get_monthly_history(db, emp, month or date.today().strftime("%Y-%m"))
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.put(
    "/{uuid}/daily-records/{record_date}",
    response_model=StaffDailyRecordResponse,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def upsert_employee_daily_record(
    uuid: str,
    record_date: date,
    data: StaffDailyRecordUpsertRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Save typed fields (4, 6, 7, 9). Never overwrites auto fields (1, 2, 3, 5). Blocked when day is locked."""
    try:
        emp = service.get_by_uuid(db, uuid)
        return daily_service.upsert(db, emp, record_date, data, actor_id=current_user.id)
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except DayLockedConflictError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc


@router.post(
    "/{uuid}/daily-records/{record_date}/handover",
    response_model=StaffDailyRecordResponse,
)
def submit_staff_handover(
    uuid: str,
    record_date: date,
    data: StaffHandoverSubmitRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Attendant presses 'Hand over cash' for self (or MANAGER/ADMIN for any staff)."""
    try:
        emp = service.get_by_uuid(db, uuid)
        daily_service.ensure_can_access_employee(current_user, emp)
        return daily_service.submit_handover(db, emp, record_date, data, actor_id=current_user.id)
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except DayLockedConflictError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc


@router.post(
    "/{uuid}/daily-records/{record_uuid}/confirm-receipt",
    response_model=StaffDailyRecordResponse,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def confirm_staff_cash_receipt(
    uuid: str,
    record_uuid: str,
    data: StaffConfirmReceiptRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Manager confirms cash received with counted amount. Never auto-assigns shortage."""
    try:
        emp = service.get_by_uuid(db, uuid)
        rec = db.scalar(
            select(StaffDailyRecord).where(
                StaffDailyRecord.uuid == record_uuid,
                StaffDailyRecord.employee_id == emp.id,
            )
        )
        if rec is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Daily record not found.")
        return daily_service.confirm_receipt(db, rec, data, actor_id=current_user.id)
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except DayLockedConflictError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc


@router.post(
    "/{uuid}/daily-records/{record_uuid}/review",
    response_model=StaffDailyRecordResponse,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def review_staff_daily_record(
    uuid: str,
    record_uuid: str,
    data: StaffReviewRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Manager adds a review note for the difference."""
    try:
        emp = service.get_by_uuid(db, uuid)
        rec = db.scalar(
            select(StaffDailyRecord).where(
                StaffDailyRecord.uuid == record_uuid,
                StaffDailyRecord.employee_id == emp.id,
            )
        )
        if rec is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Daily record not found.")
        return daily_service.add_review(db, rec, data, actor_id=current_user.id)
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post(
    "/{uuid}/daily-records/{record_uuid}/acknowledge",
    response_model=StaffDailyRecordResponse,
)
def acknowledge_staff_daily_record(
    uuid: str,
    record_uuid: str,
    data: StaffAcknowledgeRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Staff member acknowledges the reviewed difference."""
    try:
        emp = service.get_by_uuid(db, uuid)
        daily_service.ensure_can_access_employee(current_user, emp)
        rec = db.scalar(
            select(StaffDailyRecord).where(
                StaffDailyRecord.uuid == record_uuid,
                StaffDailyRecord.employee_id == emp.id,
            )
        )
        if rec is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Daily record not found.")
        return daily_service.acknowledge(db, rec, data, actor_id=current_user.id)
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.post(
    "/{uuid}/daily-records/{record_uuid}/confirm-shortage-deduction",
    response_model=StaffDailyRecordResponse,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def confirm_shortage_deduction(
    uuid: str,
    record_uuid: str,
    data: StaffConfirmShortageDeductionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Separate explicit manager confirmation before posting SHORTAGE to staff_ledger_entries."""
    try:
        emp = service.get_by_uuid(db, uuid)
        rec = db.scalar(
            select(StaffDailyRecord).where(
                StaffDailyRecord.uuid == record_uuid,
                StaffDailyRecord.employee_id == emp.id,
            )
        )
        if rec is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Daily record not found.")
        return daily_service.confirm_shortage_deduction(db, rec, data, actor_id=current_user.id)
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post(
    "/{uuid}/daily-records/{record_uuid}/reverse",
    response_model=StaffDailyRecordResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def reverse_staff_daily_record(
    uuid: str,
    record_uuid: str,
    data: StaffDailyReversalRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a reversing/correction entry (required for locked days; keeps history intact)."""
    try:
        emp = service.get_by_uuid(db, uuid)
        rec = db.scalar(
            select(StaffDailyRecord).where(
                StaffDailyRecord.uuid == record_uuid,
                StaffDailyRecord.employee_id == emp.id,
            )
        )
        if rec is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Daily record not found.")
        return daily_service.reverse_record(db, rec, data, actor_id=current_user.id)
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get(
    "/{uuid}/monthly-export.csv",
)
def export_employee_monthly_csv(
    uuid: str,
    month: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}$"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Export one staff member's monthly daily money records as CSV."""
    try:
        emp = service.get_by_uuid(db, uuid)
        daily_service.ensure_can_access_employee(current_user, emp)
        m = month or date.today().strftime("%Y-%m")
        header, rows = daily_service.build_monthly_csv(db, emp, m)
        safe_name = emp.full_name.replace(" ", "_")
        return csv_streaming_response(f"staff_{safe_name}_{m}.csv", header, rows)
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.get(
    "/{uuid}/monthly-export.pdf",
)
def export_employee_monthly_pdf(
    uuid: str,
    month: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}$"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Export one staff member's monthly daily money records as PDF."""
    try:
        emp = service.get_by_uuid(db, uuid)
        daily_service.ensure_can_access_employee(current_user, emp)
        m = month or date.today().strftime("%Y-%m")
        pdf_bytes = daily_service.build_monthly_pdf(db, emp, m)
        safe_name = emp.full_name.replace(" ", "_")
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="staff_{safe_name}_{m}.pdf"'},
        )
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.get(
    "/{uuid}/ledger",
    response_model=StaffLedgerSummaryResponse,
)
def get_employee_ledger(
    uuid: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get an employee's advance/loan/shortage balance and ledger entries (attendants can only view their own)."""
    try:
        emp = service.get_by_uuid(db, uuid)
        daily_service.ensure_can_access_employee(current_user, emp)
        return service.get_ledger(db, uuid)
    except EmployeeNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except PermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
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


@router.get(
    "/{uuid}/salary-history",
    response_model=list[SalaryHistoryResponse],
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def get_employee_salary_history(uuid: str, db: Session = Depends(get_db)):
    try:
        return payroll_service.get_salary_history(db, uuid)
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post(
    "/{uuid}/salary-history",
    response_model=SalaryHistoryResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def add_employee_salary_history(
    uuid: str,
    data: SalaryHistoryCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return payroll_service.add_salary_history(db, uuid, data, actor=current_user)
    except PayrollPermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post(
    "/{uuid}/adjustments",
    response_model=PayrollAdjustmentResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def add_employee_adjustment(
    uuid: str,
    data: PayrollAdjustmentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return payroll_service.add_adjustment(db, uuid, data, actor=current_user)
    except PayrollConflictError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post(
    "/{uuid}/payroll/pay",
    response_model=SafePayrollPayResult,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def pay_employee_salary_safe(
    uuid: str,
    data: SafePayrollPayRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return payroll_service.pay_salary_atomic(db, uuid, data, actor=current_user)
    except PayrollPermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except PayrollConflictError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post(
    "/{uuid}/payroll/{billing_month}/resolve-review",
    response_model=PayrollRowResponse,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def resolve_employee_needs_review(
    uuid: str,
    billing_month: str,
    data: ResolveNeedsReviewRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return payroll_service.resolve_needs_review(db, uuid, billing_month, data, actor=current_user)
    except PayrollPermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except PayrollConflictError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get(
    "/{uuid}/timeline",
    response_model=list[TimelineEvent],
)
def get_employee_timeline(
    uuid: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        emp = service.get_by_uuid(db, uuid)
        daily_service.ensure_can_access_employee(current_user, emp)
        return payroll_service.get_employee_timeline(db, uuid)
    except EmployeeNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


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
        emp = service.get_by_uuid(db, uuid)
        payroll_service.ensure_can_pay_employee(current_user, emp)
        return service.pay_salary(db, uuid, data, actor_id=current_user.id)
    except PayrollPermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc
    except EmployeeNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
