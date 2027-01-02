from __future__ import annotations

from calendar import monthrange
from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.enums import IncomeKind, PaymentMode, UserRole
from app.models.employee import Employee
from app.models.nozzle_reading import NozzleReading
from app.models.shift import Shift
from app.models.staff_ledger_entry import StaffLedgerEntry
from app.models.user import User
from app.repositories.employee_repository import EmployeeRepository
from app.schemas.employee import (
    EmployeeCreate,
    EmployeeMarkLeftRequest,
    EmployeeOffboardingCheckResponse,
    EmployeeReactivateRequest,
    EmployeeUpdate,
    StaffLedgerEntryCreate,
    AttendanceRecordResponse,
    AttendanceRecordUpsert,
    AttendanceSyncResponse,
    StaffLedgerEntryResponse,
    StaffLedgerSummaryResponse,
    StaffBatchPayrollRequest,
    StaffBatchPayrollResponse,
    StaffPayrollPayRequest,
    StaffPayrollPayResponse,
    StaffPayrollPreviewResponse,
    StaffPayrollRow,
)
from app.core.exceptions import (
    EmployeeNotFoundError,
    DuplicateEmployeeEmailError,
)
from app.services.audit_log_service import AuditLogService
from app.services.staff_ledger_service import StaffLedgerService


class EmployeeService:

    def __init__(self) -> None:
        self.repository = EmployeeRepository()
        self.audit_service = AuditLogService()
        self.staff_ledger_service = StaffLedgerService()

    # -----------------------------------
    # Create
    # -----------------------------------

    def create(
        self,
        db: Session,
        data: EmployeeCreate,
        actor_id: int | None = None,
    ) -> Employee:

        if data.email:
            existing = self.repository.get_by_email(
                db,
                data.email,
            )

            if existing:
                raise DuplicateEmployeeEmailError(
                    data.email,
                )

        payload = data.model_dump(exclude={"user_uuid", "upi_account_uuid"})
        if data.user_uuid:
            user = db.scalar(select(User).where(User.uuid == data.user_uuid))
            if user is None:
                raise ValueError("Linked login user not found.")
            payload["user_id"] = user.id
        if data.upi_account_uuid:
            from app.models.bank_account import UpiAccount
            upi = db.scalar(select(UpiAccount).where(UpiAccount.uuid == data.upi_account_uuid, UpiAccount.is_active.is_(True)))
            if upi is None:
                raise ValueError("UPI account not found.")
            payload["upi_account_id"] = upi.id

        employee = Employee(**payload)

        employee = self.repository.create(
            db,
            employee,
        )

        # Log audit log
        self.audit_service.log_action(
            db,
            action="Created Employee",
            target_table="employees",
            target_id=str(employee.id),
            actor_id=actor_id,
            new_values={
                "full_name": employee.full_name,
                "email": employee.email,
                "phone": employee.phone,
                "role": employee.role,
                "is_active": employee.is_active,
            }
        )

        return employee

    # -----------------------------------
    # Get All (active only)
    # -----------------------------------

    def get_all_active(
        self,
        db: Session,
    ) -> list[Employee]:

        return db.scalars(
            select(Employee)
            .where(Employee.is_active == True)
            .order_by(Employee.full_name.asc())
        ).all()

    def list_by_status(
        self,
        db: Session,
        status_filter: str = "active",
    ) -> list[Employee]:
        stmt = select(Employee).order_by(Employee.is_active.desc(), Employee.full_name.asc())
        if status_filter == "active":
            stmt = stmt.where(Employee.is_active.is_(True))
        elif status_filter == "left":
            stmt = stmt.where(Employee.is_active.is_(False))
        return list(db.scalars(stmt).all())

    # -----------------------------------
    # Get All
    # -----------------------------------

    def get_all(
        self,
        db: Session,
    ) -> list[Employee]:

        return self.repository.get_all(db)

    # -----------------------------------
    # Search
    # -----------------------------------

    def search(
        self,
        db: Session,
        *,
        search: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[Employee], int]:

        return self.repository.search(
            db,
            search=search,
            page=page,
            page_size=page_size,
        )

    # -----------------------------------
    # Get By UUID
    # -----------------------------------

    def get_by_uuid(
        self,
        db: Session,
        employee_uuid: str,
    ) -> Employee:

        employee = self.repository.get_by_uuid(
            db,
            employee_uuid,
        )

        if employee is None:
            raise EmployeeNotFoundError(
                employee_uuid,
            )

        return employee

    # -----------------------------------
    # Update
    # -----------------------------------

    def update(
        self,
        db: Session,
        employee_uuid: str,
        data: EmployeeUpdate,
        actor_id: int | None = None,
        actor: User | None = None,
    ) -> Employee:

        employee = self.repository.get_by_uuid(
            db,
            employee_uuid,
        )

        if employee is None:
            raise EmployeeNotFoundError(
                employee_uuid,
            )

        # Enforce Owner-only rule: Managers cannot change ANY salary or commission rate.
        update_fields = data.model_fields_set
        changing_salary = (
            ("base_salary" in update_fields and data.base_salary is not None and Decimal(str(data.base_salary)) != Decimal(str(employee.base_salary or 0)))
            or ("commission_rate_per_liter" in update_fields and data.commission_rate_per_liter is not None and Decimal(str(data.commission_rate_per_liter)) != Decimal(str(employee.commission_rate_per_liter or 0)))
        )
        if changing_salary and actor is not None:
            from app.services.payroll_service import PayrollService
            PayrollService().ensure_can_edit_salary(actor)

        old_values = {
            "full_name": employee.full_name,
            "email": employee.email,
            "phone": employee.phone,
            "role": employee.role,
            "is_active": employee.is_active,
        }

        update_data = data.model_dump(
            exclude_unset=True,
            exclude={"user_uuid", "upi_account_uuid"},
        )
        if "user_uuid" in data.model_fields_set:
            if data.user_uuid:
                user = db.scalar(select(User).where(User.uuid == data.user_uuid))
                if user is None:
                    raise ValueError("Linked login user not found.")
                update_data["user_id"] = user.id
            else:
                update_data["user_id"] = None
        if "upi_account_uuid" in data.model_fields_set:
            if data.upi_account_uuid:
                from app.models.bank_account import UpiAccount
                upi = db.scalar(select(UpiAccount).where(UpiAccount.uuid == data.upi_account_uuid, UpiAccount.is_active.is_(True)))
                if upi is None:
                    raise ValueError("UPI account not found.")
                update_data["upi_account_id"] = upi.id
            else:
                update_data["upi_account_id"] = None

        # Duplicate Email check
        if (
            "email" in update_data
            and update_data["email"]
            and update_data["email"] != employee.email
        ):

            existing = self.repository.get_by_email(
                db,
                update_data["email"],
            )

            if existing:
                raise DuplicateEmployeeEmailError(
                    update_data["email"],
                )

        for field, value in update_data.items():
            setattr(
                employee,
                field,
                value,
            )

        employee = self.repository.update(
            db,
            employee,
        )

        # Log audit log
        new_values = {
            "full_name": employee.full_name,
            "email": employee.email,
            "phone": employee.phone,
            "role": employee.role,
            "is_active": employee.is_active,
        }
        self.audit_service.log_action(
            db,
            action="Updated Employee",
            target_table="employees",
            target_id=str(employee.id),
            actor_id=actor_id,
            old_values=old_values,
            new_values=new_values,
        )

        return employee

    # -----------------------------------
    # Safe Staff Offboarding, Reactivation & Hard Delete
    # -----------------------------------

    def _record_breakdown(self, db: Session, employee_id: int) -> dict[str, int]:
        from app.models.employee_attendance import EmployeeAttendance
        from app.models.income import Income
        from app.models.payment import Payment
        from app.models.shift_handover import ShiftHandover
        from app.models.shift_settlement import ShiftSettlement
        from app.models.shift_timetable import ShiftTimetable
        from app.models.staff_daily_record import StaffDailyRecord
        from app.models.voucher import Voucher

        return {
            "shifts": int(db.scalar(select(func.count(Shift.id)).where(Shift.employee_id == employee_id)) or 0),
            "timetables": int(db.scalar(select(func.count(ShiftTimetable.id)).where(ShiftTimetable.employee_id == employee_id)) or 0),
            "handovers": int(
                db.scalar(
                    select(func.count(ShiftHandover.id)).where(
                        or_(
                            ShiftHandover.outgoing_employee_id == employee_id,
                            ShiftHandover.incoming_employee_id == employee_id,
                        )
                    )
                )
                or 0
            ),
            "settlements": int(db.scalar(select(func.count(ShiftSettlement.id)).where(ShiftSettlement.responsible_employee_id == employee_id)) or 0),
            "attendance": int(db.scalar(select(func.count(EmployeeAttendance.id)).where(EmployeeAttendance.employee_id == employee_id)) or 0),
            "ledger_entries": int(db.scalar(select(func.count(StaffLedgerEntry.id)).where(StaffLedgerEntry.employee_id == employee_id)) or 0),
            "daily_records": int(db.scalar(select(func.count(StaffDailyRecord.id)).where(StaffDailyRecord.employee_id == employee_id)) or 0),
            "incomes": int(db.scalar(select(func.count(Income.id)).where(Income.employee_id == employee_id)) or 0),
            "vouchers": int(db.scalar(select(func.count(Voucher.id)).where(Voucher.employee_id == employee_id)) or 0),
            "payments": int(db.scalar(select(func.count(Payment.id)).where(Payment.employee_id == employee_id)) or 0),
        }

    def get_offboarding_check(
        self,
        db: Session,
        employee_uuid: str,
    ) -> EmployeeOffboardingCheckResponse:
        employee = self.get_by_uuid(db, employee_uuid)
        open_shift_id = db.scalar(
            select(Shift.id).where(
                Shift.employee_id == employee.id,
                Shift.end_time.is_(None),
            ).limit(1)
        )
        has_open_shift = open_shift_id is not None

        current_month = date.today().strftime("%Y-%m")
        unpaid_salary = Decimal("0.00")
        if employee.is_active and not self._is_paid_for_month(db, employee, current_month):
            prorated_base, _, _ = self._prorated_base_salary(db, employee, current_month)
            period_start, period_end = self._month_bounds(current_month)
            comm = self._monthly_commission(db, employee, period_start, period_end)
            unpaid_salary = (prorated_base + comm).quantize(Decimal("0.01"))

        breakdown = self.staff_ledger_service.get_pending_breakdown(db, employee.id)
        rec_breakdown = self._record_breakdown(db, employee.id)
        record_count = sum(rec_breakdown.values())

        has_pending_money = (
            unpaid_salary > Decimal("0.00")
            or breakdown["advances_and_loans"] > Decimal("0.00")
            or breakdown["unsettled_shortage"] > Decimal("0.00")
            or breakdown["outstanding_balance"] > Decimal("0.00")
        )
        return EmployeeOffboardingCheckResponse(
            employee_uuid=str(employee.uuid),
            full_name=employee.full_name,
            is_active=employee.is_active,
            has_open_shift=has_open_shift,
            unpaid_salary=unpaid_salary,
            advances_and_loans=breakdown["advances_and_loans"],
            unsettled_shortage=breakdown["unsettled_shortage"],
            outstanding_balance=breakdown["outstanding_balance"],
            has_pending_money=has_pending_money,
            record_count=record_count,
            record_breakdown=rec_breakdown,
            can_mark_left=employee.is_active and not has_open_shift,
            can_hard_delete=record_count == 0,
            login_linked=employee.user_id is not None,
        )

    def mark_as_left(
        self,
        db: Session,
        employee_uuid: str,
        data: EmployeeMarkLeftRequest,
        actor_id: int | None = None,
    ) -> Employee:
        employee = self.get_by_uuid(db, employee_uuid)
        if not employee.is_active:
            raise ValueError(f"{employee.full_name} is already marked as left.")

        check = self.get_offboarding_check(db, employee_uuid)
        if check.has_open_shift:
            raise ValueError(
                f"Cannot mark {employee.full_name} as left while they have an open shift. Close the shift first."
            )
        note = (data.note or "").strip()
        if check.has_pending_money and not note:
            raise ValueError(
                f"{employee.full_name} has pending dues/salary. A manager note is required to mark them as left."
            )

        linked_user_disabled = False
        if employee.user_id is not None:
            user = db.get(User, employee.user_id)
            if user is not None and user.is_active:
                if user.role == UserRole.ADMIN:
                    active_admins = db.scalar(
                        select(func.count(User.id)).where(
                            User.role == UserRole.ADMIN,
                            User.is_active.is_(True),
                        )
                    ) or 0
                    if active_admins <= 1:
                        raise ValueError("Cannot disable the sole active administrator login.")
                user.is_active = False
                linked_user_disabled = True

        old_values = {
            "is_active": employee.is_active,
            "left_date": str(employee.left_date) if employee.left_date else None,
            "left_reason": employee.left_reason,
        }
        employee.is_active = False
        employee.left_date = data.last_working_day
        employee.left_reason = data.reason
        employee.left_note = note or None

        db.commit()
        db.refresh(employee)

        self.audit_service.log_action(
            db,
            action="Marked Staff As Left",
            target_table="employees",
            target_id=str(employee.id),
            actor_id=actor_id,
            old_values=old_values,
            new_values={
                "is_active": False,
                "left_date": data.last_working_day.isoformat(),
                "left_reason": data.reason,
                "left_note": note or None,
                "login_disabled": linked_user_disabled,
                "pending_unpaid_salary": str(check.unpaid_salary),
                "pending_advances": str(check.advances_and_loans),
                "pending_shortage": str(check.unsettled_shortage),
            },
        )
        return employee

    def reactivate(
        self,
        db: Session,
        employee_uuid: str,
        data: EmployeeReactivateRequest,
        actor_id: int | None = None,
    ) -> Employee:
        employee = self.get_by_uuid(db, employee_uuid)
        if employee.is_active:
            raise ValueError(f"{employee.full_name} is already active.")

        reason = data.reason.strip()
        if not reason:
            raise ValueError("A reason is required to reactivate staff.")

        old_values = {
            "is_active": employee.is_active,
            "left_date": str(employee.left_date) if employee.left_date else None,
            "left_reason": employee.left_reason,
        }
        employee.is_active = True
        employee.reactivated_at = datetime.now(timezone.utc)
        employee.reactivated_reason = reason

        login_reenabled = False
        if employee.user_id is not None:
            user = db.get(User, employee.user_id)
            if user is not None and not user.is_active:
                user.is_active = True
                login_reenabled = True

        db.commit()
        db.refresh(employee)

        self.audit_service.log_action(
            db,
            action="Reactivated Staff",
            target_table="employees",
            target_id=str(employee.id),
            actor_id=actor_id,
            old_values=old_values,
            new_values={
                "is_active": True,
                "reactivated_reason": reason,
                "login_reenabled": login_reenabled,
            },
        )
        return employee

    def delete(
        self,
        db: Session,
        employee_uuid: str,
        actor_id: int | None = None,
        confirm_name: str | None = None,
    ) -> None:
        employee = self.get_by_uuid(db, employee_uuid)
        rec_breakdown = self._record_breakdown(db, employee.id)
        record_count = sum(rec_breakdown.values())
        if record_count > 0:
            non_zero = ", ".join(f"{k}: {v}" for k, v in rec_breakdown.items() if v > 0)
            raise ValueError(
                f"Cannot permanently delete {employee.full_name} because they have linked records ({non_zero}). Use 'Mark as left' instead."
            )

        typed = (confirm_name or "").strip()
        if typed.lower() != employee.full_name.strip().lower():
            raise ValueError(
                f"Typed confirmation must match '{employee.full_name}' to permanently delete."
            )

        old_values = {
            "full_name": employee.full_name,
            "email": employee.email,
            "phone": employee.phone,
            "role": employee.role,
            "is_active": employee.is_active,
        }

        self.repository.delete(db, employee)

        self.audit_service.log_action(
            db,
            action="Hard Deleted Employee (Zero Records)",
            target_table="employees",
            target_id=str(employee.id),
            actor_id=actor_id,
            old_values=old_values,
            new_values={"confirm_name": typed},
        )

    # -----------------------------------
    # Staff Ledger (Advances, Loans, Shortages, Repayments)
    # -----------------------------------

    def _outstanding_balance(self, db: Session, employee_id: int) -> Decimal:
        return self.staff_ledger_service.get_balance(db, employee_id)

    def get_ledger(
        self,
        db: Session,
        employee_uuid: str,
    ) -> StaffLedgerSummaryResponse:
        employee = self.get_by_uuid(db, employee_uuid)
        entries = db.scalars(
            select(StaffLedgerEntry)
            .where(StaffLedgerEntry.employee_id == employee.id)
            .order_by(StaffLedgerEntry.entry_date.desc(), StaffLedgerEntry.id.desc())
        ).all()
        balance = self._outstanding_balance(db, employee.id)
        return StaffLedgerSummaryResponse(
            employee_uuid=str(employee.uuid),
            full_name=employee.full_name,
            role=employee.role,
            base_salary=employee.base_salary or Decimal("0.00"),
            commission_rate_per_liter=employee.commission_rate_per_liter or Decimal("0.0000"),
            outstanding_balance=balance,
            entries=[StaffLedgerEntryResponse.model_validate(e) for e in entries],
        )

    def record_ledger_entry(
        self,
        db: Session,
        employee_uuid: str,
        data: StaffLedgerEntryCreate,
        actor_id: int | None = None,
    ) -> StaffLedgerEntry:
        employee = self.get_by_uuid(db, employee_uuid)
        return self.staff_ledger_service.post(
            db,
            employee,
            data.entry_type,
            data.amount,
            entry_date=data.entry_date,
            remarks=data.remarks,
            actor_id=actor_id,
            commit=True,
        )

    # -----------------------------------
    # Monthly Payroll Preview & Settlement
    # -----------------------------------

    def _month_bounds(self, billing_month: str) -> tuple[date, date]:
        year_str, month_str = billing_month.split("-")
        year, month = int(year_str), int(month_str)
        _, last_day = monthrange(year, month)
        return date(year, month, 1), date(year, month, last_day)

    def _monthly_commission(
        self,
        db: Session,
        employee: Employee,
        period_start: date,
        period_end: date,
    ) -> Decimal:
        rate = Decimal(str(employee.commission_rate_per_liter or 0))
        if rate <= Decimal("0"):
            return Decimal("0.00")

        liters = db.scalar(
            select(func.coalesce(func.sum(NozzleReading.sales), 0.0))
            .join(Shift, NozzleReading.shift_id == Shift.id)
            .where(
                Shift.employee_id == employee.id,
                NozzleReading.reading_date >= period_start,
                NozzleReading.reading_date <= period_end,
            )
        ) or 0.0
        return (Decimal(str(liters)) * rate).quantize(Decimal("0.01"))

    def _prorated_base_salary(
        self,
        db: Session,
        employee: Employee,
        billing_month: str,
    ) -> tuple[Decimal, float | None, int]:
        """Return (effective_base_salary, days_worked_or_None, days_in_month).
        If attendance records exist for the employee in billing_month, pro-rate base salary;
        otherwise fall back to full base_salary."""
        from app.models.employee_attendance import EmployeeAttendance

        period_start, period_end = self._month_bounds(billing_month)
        days_in_month = (period_end - period_start).days + 1
        base = Decimal(str(employee.base_salary or 0)).quantize(Decimal("0.01"))

        records = list(
            db.scalars(
                select(EmployeeAttendance).where(
                    EmployeeAttendance.employee_id == employee.id,
                    EmployeeAttendance.attendance_date >= period_start,
                    EmployeeAttendance.attendance_date <= period_end,
                )
            ).all()
        )
        if not records:
            return base, None, days_in_month

        days_worked = 0.0
        for rec in records:
            if rec.status in ("PRESENT", "LEAVE"):
                days_worked += 1.0
            elif rec.status == "HALF_DAY":
                days_worked += 0.5

        effective = (base * Decimal(str(days_worked)) / Decimal(days_in_month)).quantize(
            Decimal("0.01")
        )
        return effective, days_worked, days_in_month

    def payroll_preview(
        self,
        db: Session,
        billing_month: str,
    ) -> StaffPayrollPreviewResponse:
        period_start, period_end = self._month_bounds(billing_month)
        employees = self.get_all_active(db)

        rows: list[StaffPayrollRow] = []
        total_base = Decimal("0.00")
        total_comm = Decimal("0.00")
        total_ded = Decimal("0.00")
        total_net = Decimal("0.00")

        for emp in employees:
            base = Decimal(str(emp.base_salary or 0)).quantize(Decimal("0.01"))
            prorated_base, days_worked, days_in_month = self._prorated_base_salary(
                db, emp, billing_month
            )
            comm = self._monthly_commission(db, emp, period_start, period_end)

            entries = db.scalars(
                select(StaffLedgerEntry).where(StaffLedgerEntry.employee_id == emp.id)
            ).all()
            adv_loan = sum(
                (Decimal(str(e.amount)) for e in entries if e.entry_type in {"ADVANCE", "LOAN"}),
                Decimal("0.00"),
            )
            shortages = sum(
                (Decimal(str(e.amount)) for e in entries if e.entry_type == "SHORTAGE"),
                Decimal("0.00"),
            )
            outstanding = sum(
                (Decimal(str(e.signed_amount)) for e in entries),
                Decimal("0.00"),
            )

            gross = prorated_base + comm
            deductible = max(Decimal("0.00"), outstanding)
            deducted = min(gross, deductible)
            net_payable = max(Decimal("0.00"), gross - deducted)

            total_base += prorated_base
            total_comm += comm
            total_ded += deducted
            total_net += net_payable

            rows.append(
                StaffPayrollRow(
                    employee_uuid=str(emp.uuid),
                    full_name=emp.full_name,
                    role=emp.role,
                    base_salary=base,
                    days_worked=days_worked,
                    days_in_month=days_in_month,
                    prorated_base_salary=prorated_base,
                    commission_earned=comm,
                    advances_and_loans=adv_loan,
                    shift_shortages=shortages,
                    outstanding_balance=outstanding,
                    net_payable=net_payable,
                    already_paid_this_month=self._is_paid_for_month(db, emp, billing_month),
                )
            )

        return StaffPayrollPreviewResponse(
            billing_month=billing_month,
            total_base_salary=total_base,
            total_commission=total_comm,
            total_deductions=total_ded,
            total_net_payable=total_net,
            rows=rows,
        )

    def pay_salary(
        self,
        db: Session,
        employee_uuid: str,
        data: StaffPayrollPayRequest,
        actor_id: int | None = None,
    ) -> StaffPayrollPayResponse:
        employee = self.get_by_uuid(db, employee_uuid)
        period_start, period_end = self._month_bounds(data.billing_month)
        payout_date = data.payment_date or date.today()

        if data.amount_override is not None:
            gross_pay = data.amount_override
        else:
            base, _, _ = self._prorated_base_salary(db, employee, data.billing_month)
            comm = (
                data.commission_override
                if data.commission_override is not None
                else self._monthly_commission(db, employee, period_start, period_end)
            )
            gross_pay = base + comm
        outstanding = self._outstanding_balance(db, employee.id)

        deducted_amount = Decimal("0.00")
        if data.deduct_outstanding and outstanding > Decimal("0.00"):
            deducted_amount = min(gross_pay, outstanding)

        net_paid = max(Decimal("0.00"), gross_pay - deducted_amount)

        if deducted_amount > Decimal("0.00"):
            self.staff_ledger_service.post(
                db,
                employee,
                "SALARY_PAYMENT",
                deducted_amount,
                entry_date=payout_date,
                remarks=data.remarks or f"Salary deduction for {data.billing_month}",
                reference_type="PAYROLL",
                actor_id=actor_id,
                commit=True,
            )

        if net_paid > Decimal("0.00"):
            from app.schemas.income import IncomeCreate
            from app.services.income_service import IncomeService

            base_desc = f"Salary payout ({data.billing_month}) — {employee.full_name}"
            income_req = IncomeCreate(
                income_date=payout_date,
                kind=IncomeKind.EXPENSE,
                description=f"{base_desc} · {data.remarks}" if data.remarks else base_desc,
                amount=net_paid,
                category="Salary",
                payment_mode=PaymentMode(data.payment_mode),
                bank_account_uuid=data.bank_account_uuid,
            )
            IncomeService().create(db, income_req, actor_id=actor_id)

        remaining = self._outstanding_balance(db, employee.id)

        self.audit_service.log_action(
            db,
            action="Paid Staff Salary",
            target_table="employees",
            target_id=str(employee.id),
            actor_id=actor_id,
            new_values={
                "billing_month": data.billing_month,
                "payment_date": payout_date.isoformat(),
                "gross_pay": str(gross_pay),
                "deducted": str(deducted_amount),
                "net_paid": str(net_paid),
            },
        )

        return StaffPayrollPayResponse(
            employee_uuid=str(employee.uuid),
            full_name=employee.full_name,
            billing_month=data.billing_month,
            gross_pay=gross_pay,
            deducted_amount=deducted_amount,
            net_paid=net_paid,
            remaining_balance=remaining,
        )

    def _is_paid_for_month(self, db: Session, employee: Employee, billing_month: str) -> bool:
        from app.models.income import Income

        paid_income = db.scalar(
            select(Income.id)
            .where(
                Income.is_active.is_(True),
                Income.category == "Salary",
                Income.description.contains(f"({billing_month})"),
                Income.description.contains(employee.full_name),
            )
            .limit(1)
        )
        if paid_income is not None:
            return True

        paid_ledger = db.scalar(
            select(StaffLedgerEntry.id)
            .where(
                StaffLedgerEntry.employee_id == employee.id,
                StaffLedgerEntry.reference_type == "PAYROLL",
                StaffLedgerEntry.remarks.contains(billing_month),
            )
            .limit(1)
        )
        return paid_ledger is not None

    def pay_all_salaries(
        self,
        db: Session,
        data: StaffBatchPayrollRequest,
        actor_id: int | None = None,
    ) -> StaffBatchPayrollResponse:
        """Pay monthly salaries for all unpaid active staff (or selected UUIDs) in one batch."""
        preview = self.payroll_preview(db, data.billing_month)
        target_uuids = set(data.employee_uuids) if data.employee_uuids else None

        results: list[StaffPayrollPayResponse] = []
        skipped_count = 0
        total_net_paid = Decimal("0.00")

        for row in preview.rows:
            if target_uuids is not None and row.employee_uuid not in target_uuids:
                continue
            if row.already_paid_this_month:
                skipped_count += 1
                continue
            if row.net_payable <= Decimal("0.00") and row.outstanding_balance <= Decimal("0.00"):
                skipped_count += 1
                continue

            res = self.pay_salary(
                db,
                row.employee_uuid,
                StaffPayrollPayRequest(
                    billing_month=data.billing_month,
                    payment_date=data.payment_date,
                    payment_mode=data.payment_mode,
                    bank_account_uuid=data.bank_account_uuid,
                    deduct_outstanding=data.deduct_outstanding,
                    remarks=data.remarks,
                ),
                actor_id=actor_id,
            )
            results.append(res)
            total_net_paid += res.net_paid

        return StaffBatchPayrollResponse(
            billing_month=data.billing_month,
            paid_count=len(results),
            skipped_count=skipped_count,
            total_net_paid=total_net_paid.quantize(Decimal("0.01")),
            results=results,
        )

    def list_attendance(
        self,
        db: Session,
        billing_month: str,
    ) -> list[AttendanceRecordResponse]:
        from app.models.employee_attendance import EmployeeAttendance

        period_start, period_end = self._month_bounds(billing_month)
        rows = db.scalars(
            select(EmployeeAttendance)
            .where(
                EmployeeAttendance.attendance_date >= period_start,
                EmployeeAttendance.attendance_date <= period_end,
            )
            .order_by(EmployeeAttendance.attendance_date.desc(), EmployeeAttendance.id.asc())
        ).all()
        return [
            AttendanceRecordResponse(
                uuid=str(r.uuid),
                employee_uuid=str(r.employee.uuid),
                employee_name=r.employee.full_name,
                attendance_date=r.attendance_date,
                status=r.status,
                overtime_hours=r.overtime_hours,
                notes=r.notes,
            )
            for r in rows
            if r.employee is not None
        ]

    def upsert_attendance(
        self,
        db: Session,
        data: AttendanceRecordUpsert,
    ) -> AttendanceRecordResponse:
        from app.models.employee_attendance import EmployeeAttendance

        emp = self.get_by_uuid(db, data.employee_uuid)
        if not emp.is_active:
            raise ValueError(f"{emp.full_name} is marked as left and cannot be added to attendance.")
        existing = db.scalar(
            select(EmployeeAttendance).where(
                EmployeeAttendance.employee_id == emp.id,
                EmployeeAttendance.attendance_date == data.attendance_date,
            )
        )
        if existing is not None:
            existing.status = data.status
            existing.overtime_hours = data.overtime_hours
            existing.notes = data.notes
            rec = existing
        else:
            rec = EmployeeAttendance(
                employee_id=emp.id,
                attendance_date=data.attendance_date,
                status=data.status,
                overtime_hours=data.overtime_hours,
                notes=data.notes,
                pump_id=emp.pump_id,
            )
            db.add(rec)
        db.commit()
        db.refresh(rec)
        return AttendanceRecordResponse(
            uuid=str(rec.uuid),
            employee_uuid=str(emp.uuid),
            employee_name=emp.full_name,
            attendance_date=rec.attendance_date,
            status=rec.status,
            overtime_hours=rec.overtime_hours,
            notes=rec.notes,
        )

    def sync_attendance_from_shifts(
        self,
        db: Session,
        attendance_date: date,
    ) -> AttendanceSyncResponse:
        """Auto-mark employees who worked a shift on attendance_date as PRESENT."""
        from app.models.employee_attendance import EmployeeAttendance

        shifts = db.scalars(
            select(Shift).where(
                Shift.employee_id.is_not(None),
                func.date(Shift.start_time) == attendance_date,
            )
        ).all()
        marked = 0
        seen_emp_ids: set[int] = set()
        for sh in shifts:
            if sh.employee_id is None or sh.employee_id in seen_emp_ids:
                continue
            seen_emp_ids.add(sh.employee_id)
            exists = db.scalar(
                select(EmployeeAttendance.id).where(
                    EmployeeAttendance.employee_id == sh.employee_id,
                    EmployeeAttendance.attendance_date == attendance_date,
                )
            )
            if exists is None:
                db.add(
                    EmployeeAttendance(
                        employee_id=sh.employee_id,
                        attendance_date=attendance_date,
                        status="PRESENT",
                        overtime_hours=Decimal("0.00"),
                        shift_id=sh.id,
                        notes="Auto-marked from shift",
                        pump_id=sh.pump_id,
                    )
                )
                marked += 1
        if marked > 0:
            db.commit()
        return AttendanceSyncResponse(
            attendance_date=attendance_date,
            marked_present_count=marked,
        )

    def sync_from_users(self, db: Session) -> list[Employee]:
        """Create Employee profiles for any active OPERATOR/MANAGER users who don't have one yet."""
        from app.core.enums import UserRole
        from app.database.scoping import active_pump_id
        from app.models.user import User

        pump_id = active_pump_id.get()
        users = db.scalars(
            select(User).where(
                User.is_active.is_(True),
                User.role.in_([UserRole.OPERATOR, UserRole.MANAGER]),
            )
        ).all()

        existing_by_name = {
            e.full_name.strip().lower(): e
            for e in self.list_by_status(db, "all")
        }
        created: list[Employee] = []
        linked_existing = False
        for u in users:
            name = (u.full_name or u.username).strip()
            existing = existing_by_name.get(name.lower())
            if existing is not None:
                if existing.user_id is None:
                    existing.user_id = u.id
                    linked_existing = True
                continue
            emp = Employee(
                user_id=u.id,
                full_name=name,
                role=u.role.value if hasattr(u.role, "value") else str(u.role),
                base_salary=Decimal("0.00"),
                commission_rate_per_liter=Decimal("0.0000"),
                pump_id=pump_id,
            )
            db.add(emp)
            created.append(emp)
            existing_by_name[name.lower()] = emp

        if created or linked_existing:
            db.commit()
            for emp in created:
                db.refresh(emp)
        return created