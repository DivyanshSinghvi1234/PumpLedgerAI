from __future__ import annotations

import json
from calendar import monthrange
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import Numeric, cast, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.enums import IncomeKind, PaymentMode, UserRole
from app.core.exceptions import EmployeeNotFoundError
from app.models.bank_account import BankAccount, BankTransaction
from app.models.employee import Employee
from app.models.employee_attendance import EmployeeAttendance
from app.models.income import Income
from app.models.nozzle_reading import NozzleReading
from app.models.payroll import (
    EmployeeSalaryHistory,
    PayrollAdjustment,
    PayrollSlip,
    SalaryPayment,
)
from app.models.shift import Shift
from app.models.staff_ledger_entry import StaffLedgerEntry
from app.models.user import User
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
    SalaryPaymentItemResponse,
    TimelineEvent,
)
from app.services.audit_log_service import AuditLogService
from app.services.day_closing_service import DayClosingService
from app.services.staff_ledger_service import StaffLedgerService

TWO_PLACES = Decimal("0.01")
FOUR_PLACES = Decimal("0.0001")

# Legal guidance flags under Payment of Wages Act, 1936 / Code on Wages, 2019
LEGAL_FLAGS = {
    "SHORTAGE": (
        "Allowed only for cash/goods loss directly attributable to neglect/default "
        "after giving the employee a chance to explain."
    ),
    "FINE": (
        "Sec. 8 Fine Rules: approved notice displayed on site, opportunity to explain, "
        "max 3% of monthly wages, no installments / 90-day limit, worker-welfare fund only."
    ),
    "OTHER": (
        "Verify legality: wage law permits deductions only in specified statutory or "
        "authorised situations."
    ),
    "ABSENCE": (
        "Must not duplicate absences already deducted from base pay via attendance."
    ),
}

PAID_STATUSES = {"PRESENT", "WEEKLY_OFF", "PAID_LEAVE", "LEAVE"}


def _q2(value: Decimal | int | str | None) -> Decimal:
    return Decimal(str(value or "0")).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def _q4(value: Decimal | int | str | None) -> Decimal:
    return Decimal(str(value or "0")).quantize(FOUR_PLACES, rounding=ROUND_HALF_UP)


def default_billing_month(today: date | None = None) -> str:
    """Return last completed calendar month (e.g. 2027-01-02 -> 2026-12)."""
    ref = today or date.today()
    first_this = ref.replace(day=1)
    last_prev = first_this - timedelta(days=1)
    return last_prev.strftime("%Y-%m")


def month_bounds(billing_month: str) -> tuple[date, date]:
    y_str, m_str = billing_month.split("-")
    year, month = int(y_str), int(m_str)
    last_day = monthrange(year, month)[1]
    return date(year, month, 1), date(year, month, last_day)


def monthly_due_date(billing_month: str) -> date:
    """7th of the following month (Indian Payment of Wages rule)."""
    _, m_end = month_bounds(billing_month)
    return (m_end + timedelta(days=1)).replace(day=7)


def add_working_days(start: date, count: int) -> date:
    """Add working days skipping Sundays (state holiday list should be confirmed separately)."""
    cur = start
    added = 0
    while added < count:
        cur += timedelta(days=1)
        if cur.weekday() != 6:  # Sunday == 6
            added += 1
    return cur


class PayrollConflictError(ValueError):
    """Raised for 409 conflicts (needs review, duplicate absence, already reversed, etc.)."""


class PayrollPermissionError(PermissionError):
    """Raised for 403 role violations (manager editing salary / paying manager or self)."""


class PayrollService:
    """Atomic, server-enforced payroll engine using Decimal math and row locks."""

    def __init__(self) -> None:
        self.ledger = StaffLedgerService()
        self.audit = AuditLogService()

    # ------------------------------------------------------------------
    # Authorization helpers
    # ------------------------------------------------------------------

    @staticmethod
    def _is_admin(user: User | None) -> bool:
        if user is None:
            return False
        role = user.role.value if hasattr(user.role, "value") else str(user.role)
        return role.upper() == UserRole.ADMIN.value

    def ensure_can_edit_salary(self, actor: User | None) -> None:
        """Only Owner (ADMIN) can set or change ANY salary."""
        if actor is not None and not self._is_admin(actor):
            raise PayrollPermissionError(
                "Only the Owner (ADMIN) can set or change salaries."
            )

    def ensure_can_pay_employee(self, actor: User | None, employee: Employee) -> None:
        """Managers cannot pay or reverse a Manager's salary or their own salary."""
        if actor is None or self._is_admin(actor):
            return
        if (employee.role or "").upper() == UserRole.MANAGER.value or (
            employee.user_id is not None and employee.user_id == actor.id
        ):
            raise PayrollPermissionError(
                "Managers cannot pay or reverse a Manager's or their own salary. Owner approval required."
            )

    # ------------------------------------------------------------------
    # Lookups & calculations (pure Decimal)
    # ------------------------------------------------------------------

    def _get_employee(self, db: Session, employee_uuid: str, *, for_update: bool = False) -> Employee:
        stmt = select(Employee).where(Employee.uuid == employee_uuid)
        if for_update:
            stmt = stmt.with_for_update()
        emp = db.scalar(stmt)
        if emp is None:
            raise EmployeeNotFoundError(employee_uuid)
        return emp

    def _effective_salary(
        self, db: Session, employee: Employee, as_of: date
    ) -> tuple[Decimal, Decimal]:
        hist = db.scalar(
            select(EmployeeSalaryHistory)
            .where(
                EmployeeSalaryHistory.employee_id == employee.id,
                EmployeeSalaryHistory.effective_from <= as_of,
            )
            .order_by(
                EmployeeSalaryHistory.effective_from.desc(),
                EmployeeSalaryHistory.id.desc(),
            )
            .limit(1)
        )
        if hist is not None:
            return _q2(hist.base_salary), _q4(hist.commission_rate_per_liter)
        return _q2(employee.base_salary), _q4(employee.commission_rate_per_liter)

    def _attendance_calc(
        self, db: Session, employee: Employee, billing_month: str
    ) -> tuple[Decimal, int, Decimal, int]:
        """Return (paid_days, days_in_month, unpaid_absent_units, unmarked_days).

        Rules:
        - PRESENT, WEEKLY_OFF, PAID_LEAVE, legacy LEAVE -> 1.0 paid
        - HALF_DAY -> 0.5 paid (0.5 unpaid)
        - ABSENT, UNPAID_LEAVE -> 0.0 paid (1.0 unpaid)
        - Unmarked day inside employment window -> 1.0 paid + warning counter
        - Days before joined_date or after left_date -> 0.0 paid (not employed)
        """
        m_start, m_end = month_bounds(billing_month)
        days_in_month = (m_end - m_start).days + 1

        emp_start = max(m_start, employee.joined_date) if employee.joined_date else m_start
        emp_end = min(m_end, employee.left_date) if employee.left_date else m_end
        if emp_end < emp_start:
            return Decimal("0.00"), days_in_month, Decimal("0.00"), 0

        records = {
            r.attendance_date: r.status
            for r in db.scalars(
                select(EmployeeAttendance).where(
                    EmployeeAttendance.employee_id == employee.id,
                    EmployeeAttendance.attendance_date >= emp_start,
                    EmployeeAttendance.attendance_date <= emp_end,
                )
            ).all()
        }

        paid_days = Decimal("0.00")
        unpaid_units = Decimal("0.00")
        unmarked = 0
        cur = emp_start
        while cur <= emp_end:
            st = records.get(cur)
            if st is None:
                paid_days += Decimal("1.00")
                unmarked += 1
            elif st in PAID_STATUSES:
                paid_days += Decimal("1.00")
            elif st == "HALF_DAY":
                paid_days += Decimal("0.50")
                unpaid_units += Decimal("0.50")
            else:  # ABSENT | UNPAID_LEAVE
                unpaid_units += Decimal("1.00")
            cur += timedelta(days=1)

        return _q2(paid_days), days_in_month, _q2(unpaid_units), unmarked

    def _monthly_commission(
        self, db: Session, employee: Employee, rate: Decimal, billing_month: str
    ) -> Decimal:
        if rate <= Decimal("0"):
            return Decimal("0.00")
        m_start, m_end = month_bounds(billing_month)
        liters = db.scalar(
            select(
                func.coalesce(
                    func.sum(cast(NozzleReading.sales, Numeric(14, 3))),
                    Decimal("0.000"),
                )
            )
            .join(Shift, NozzleReading.shift_id == Shift.id)
            .where(
                Shift.employee_id == employee.id,
                NozzleReading.reading_date >= m_start,
                NozzleReading.reading_date <= m_end,
            )
        )
        return _q2(Decimal(str(liters or 0)) * rate)

    def _due_info(
        self, employee: Employee, billing_month: str, remaining: Decimal, status: str, today: date | None = None
    ) -> tuple[date, bool, bool, bool]:
        ref = today or date.today()
        m_start, m_end = month_bounds(billing_month)
        is_final = bool(employee.left_date and employee.left_date <= m_end and employee.left_date >= m_start)
        due = add_working_days(employee.left_date, 2) if is_final and employee.left_date else monthly_due_date(billing_month)
        is_settled = status == "PAID" or (status == "SALARY_NOT_SET" and remaining == Decimal("0.00"))
        is_overdue = (not is_settled) and ref > due and remaining > Decimal("0.00")
        is_due_soon = (not is_settled) and (not is_overdue) and (0 <= (due - ref).days <= 3) and remaining > Decimal("0.00")
        return due, is_due_soon, is_overdue, is_final

    def _serialize_payments(self, db: Session, slip_id: int) -> list[SalaryPaymentItemResponse]:
        payments = list(
            db.scalars(
                select(SalaryPayment)
                .where(SalaryPayment.payroll_slip_id == slip_id)
                .order_by(SalaryPayment.payment_date.desc(), SalaryPayment.id.desc())
            ).all()
        )
        by_id = {p.id: p.uuid for p in payments}
        user_ids = {p.created_by_user_id for p in payments if p.created_by_user_id}
        user_names = (
            {
                u.id: (u.full_name or u.username)
                for u in db.scalars(select(User).where(User.id.in_(user_ids))).all()
            }
            if user_ids
            else {}
        )
        return [
            SalaryPaymentItemResponse(
                uuid=p.uuid,
                amount=_q2(p.amount),
                payment_date=p.payment_date,
                payment_mode=p.payment_mode,
                reference_number=p.reference_number,
                remarks=p.remarks,
                advance_recovered_in_this_payment=_q2(p.advance_recovered_in_this_payment),
                is_reversal=p.is_reversal,
                reverses_payment_uuid=by_id.get(p.reverses_payment_id) if p.reverses_payment_id else None,
                reversal_reason=p.reversal_reason,
                created_by_name=user_names.get(p.created_by_user_id) if p.created_by_user_id else None,
                created_at=p.created_at,
            )
            for p in payments
        ]

    def _compute_row(
        self,
        db: Session,
        employee: Employee,
        billing_month: str,
        *,
        existing_slip: PayrollSlip | None = None,
        today: date | None = None,
    ) -> PayrollRowResponse:
        m_start, m_end = month_bounds(billing_month)
        payments = self._serialize_payments(db, existing_slip.id) if existing_slip else []

        # NEEDS_REVIEW legacy slip blocks payment until owner resolves
        if existing_slip and existing_slip.status == "NEEDS_REVIEW":
            base, comm_rate = self._effective_salary(db, employee, m_end)
            paid_days, dim, absent_units, unmarked = self._attendance_calc(db, employee, billing_month)
            due, due_soon, overdue, is_final = self._due_info(
                employee, billing_month, Decimal("0.00"), "NEEDS_REVIEW", today
            )
            return PayrollRowResponse(
                employee_uuid=employee.uuid,
                full_name=employee.full_name,
                role=employee.role,
                phone=employee.phone,
                is_active=employee.is_active,
                joined_date=employee.joined_date,
                left_date=employee.left_date,
                slip_uuid=existing_slip.uuid,
                status="NEEDS_REVIEW",
                base_salary=base,
                commission_rate_per_liter=comm_rate,
                days_in_month=dim,
                days_worked=paid_days,
                unmarked_days=unmarked,
                absent_days_deducted=absent_units,
                prorated_base=Decimal("0.00"),
                commission_earned=Decimal("0.00"),
                additions=Decimal("0.00"),
                gross_payable=Decimal("0.00"),
                open_advance_balance=self.ledger.get_open_advance_balance(db, employee.id),
                open_shortage_balance=self.ledger.get_open_shortage_balance(db, employee.id),
                advance_recovery=Decimal("0.00"),
                shortage_deduction=Decimal("0.00"),
                other_deductions=Decimal("0.00"),
                deduction_cap_50=Decimal("0.00"),
                applied_deductions=Decimal("0.00"),
                carried_forward_deduction=Decimal("0.00"),
                net_payable=Decimal("0.00"),
                paid_amount=Decimal("0.00"),
                remaining_amount=Decimal("0.00"),
                due_date=existing_slip.due_date or due,
                is_due_soon=False,
                is_overdue=False,
                is_final_settlement=is_final,
                needs_review_reason=existing_slip.needs_review_reason,
                compliance_flags=["Legacy payment must be confirmed before paying."],
                snapshot_locked=False,
                payments=payments,
            )

        # Locked snapshot: preserve saved figures even if salary changes later!
        if existing_slip and existing_slip.snapshot_locked_at is not None:
            paid = _q2(existing_slip.paid_amount)
            net = _q2(existing_slip.net_payable)
            remaining = max(Decimal("0.00"), net - paid)
            status = "PAID" if remaining == Decimal("0.00") and paid > Decimal("0.00") else ("PART_PAID" if paid > Decimal("0.00") else "UNPAID")
            due, due_soon, overdue, is_final = self._due_info(employee, billing_month, remaining, status, today)
            flags = json.loads(existing_slip.compliance_flags_json) if existing_slip.compliance_flags_json else []
            return PayrollRowResponse(
                employee_uuid=employee.uuid,
                full_name=employee.full_name,
                role=employee.role,
                phone=employee.phone,
                is_active=employee.is_active,
                joined_date=employee.joined_date,
                left_date=employee.left_date,
                slip_uuid=existing_slip.uuid,
                status=status,
                base_salary=_q2(existing_slip.base_salary_snapshot),
                commission_rate_per_liter=_q4(existing_slip.commission_rate_snapshot),
                days_in_month=existing_slip.days_in_month,
                days_worked=_q2(existing_slip.days_worked),
                unmarked_days=existing_slip.unmarked_days,
                absent_days_deducted=Decimal("0.00"),
                prorated_base=_q2(existing_slip.prorated_base),
                commission_earned=_q2(existing_slip.commission_earned),
                additions=_q2(existing_slip.additions),
                gross_payable=_q2(existing_slip.gross_payable),
                open_advance_balance=self.ledger.get_open_advance_balance(db, employee.id),
                open_shortage_balance=self.ledger.get_open_shortage_balance(db, employee.id),
                advance_recovery=_q2(existing_slip.advance_recovered),
                advance_already_recovered=_q2(existing_slip.advance_recovered) > Decimal("0.00"),
                shortage_deduction=_q2(existing_slip.shortage_deduction),
                other_deductions=_q2(existing_slip.other_deductions),
                deduction_cap_50=_q2(existing_slip.deduction_cap_50),
                applied_deductions=_q2(existing_slip.applied_deductions),
                carried_forward_deduction=_q2(existing_slip.carried_forward_deduction),
                net_payable=net,
                paid_amount=paid,
                remaining_amount=remaining,
                due_date=existing_slip.due_date or due,
                is_due_soon=due_soon,
                is_overdue=overdue,
                is_final_settlement=existing_slip.is_final_settlement,
                compliance_flags=flags,
                snapshot_locked=True,
                payments=payments,
            )

        # Live calculation (not yet locked by a payment)
        base, comm_rate = self._effective_salary(db, employee, m_end)
        paid_days, dim, absent_units, unmarked = self._attendance_calc(db, employee, billing_month)
        comm = self._monthly_commission(db, employee, comm_rate, billing_month)
        open_adv = self.ledger.get_open_advance_balance(db, employee.id)
        open_short = self.ledger.get_open_shortage_balance(db, employee.id)

        adjs = list(
            db.scalars(
                select(PayrollAdjustment).where(
                    PayrollAdjustment.employee_id == employee.id,
                    PayrollAdjustment.billing_month == billing_month,
                    PayrollAdjustment.is_reversal.is_(False),
                )
            ).all()
        )
        reversed_adj_ids = set(
            db.scalars(
                select(PayrollAdjustment.reverses_adjustment_id).where(
                    PayrollAdjustment.employee_id == employee.id,
                    PayrollAdjustment.billing_month == billing_month,
                    PayrollAdjustment.is_reversal.is_(True),
                    PayrollAdjustment.reverses_adjustment_id.is_not(None),
                )
            ).all()
        )
        active_adjs = [a for a in adjs if a.id not in reversed_adj_ids]

        additions = sum((_q2(a.amount) for a in active_adjs if a.kind == "ADDITION"), Decimal("0.00"))
        # Only non-ledger deductions (ABSENCE / FINE / OTHER) — SHORTAGE & ADVANCE come from ledger so never double-counted!
        other_deds_raw = sum(
            (_q2(a.amount) for a in active_adjs if a.kind == "DEDUCTION" and a.reason_code not in {"ADVANCE_RECOVERY", "SHORTAGE"}),
            Decimal("0.00"),
        )

        if base <= Decimal("0.00") and comm <= Decimal("0.00") and additions <= Decimal("0.00"):
            due, _, _, is_final = self._due_info(employee, billing_month, Decimal("0.00"), "SALARY_NOT_SET", today)
            return PayrollRowResponse(
                employee_uuid=employee.uuid,
                full_name=employee.full_name,
                role=employee.role,
                phone=employee.phone,
                is_active=employee.is_active,
                joined_date=employee.joined_date,
                left_date=employee.left_date,
                slip_uuid=existing_slip.uuid if existing_slip else None,
                status="SALARY_NOT_SET",
                base_salary=Decimal("0.00"),
                commission_rate_per_liter=comm_rate,
                days_in_month=dim,
                days_worked=paid_days,
                unmarked_days=unmarked,
                absent_days_deducted=absent_units,
                prorated_base=Decimal("0.00"),
                commission_earned=Decimal("0.00"),
                additions=Decimal("0.00"),
                gross_payable=Decimal("0.00"),
                open_advance_balance=open_adv,
                open_shortage_balance=open_short,
                advance_recovery=Decimal("0.00"),
                shortage_deduction=Decimal("0.00"),
                other_deductions=Decimal("0.00"),
                deduction_cap_50=Decimal("0.00"),
                applied_deductions=Decimal("0.00"),
                carried_forward_deduction=Decimal("0.00"),
                net_payable=Decimal("0.00"),
                paid_amount=Decimal("0.00"),
                remaining_amount=Decimal("0.00"),
                due_date=due,
                is_final_settlement=is_final,
                compliance_flags=["Salary not set — set monthly salary before paying."],
                snapshot_locked=False,
                payments=payments,
            )

        prorated_base = _q2((base * paid_days) / Decimal(dim))
        gross = _q2(prorated_base + comm + additions)

        # 50% statutory deduction cap
        cap_50 = _q2(gross * Decimal("0.50"))
        total_raw_ded = _q2(open_adv + open_short + other_deds_raw)
        applied_ded = min(total_raw_ded, cap_50)
        carried_forward = max(Decimal("0.00"), _q2(total_raw_ded - applied_ded))

        rem_cap = applied_ded
        adv_rec = min(open_adv, rem_cap)
        rem_cap = _q2(rem_cap - adv_rec)
        short_rec = min(open_short, rem_cap)
        rem_cap = _q2(rem_cap - short_rec)
        other_rec = min(other_deds_raw, rem_cap)

        net = max(Decimal("0.00"), _q2(gross - applied_ded))
        paid = _q2(existing_slip.paid_amount) if existing_slip else Decimal("0.00")
        remaining = max(Decimal("0.00"), _q2(net - paid))

        status = "PAID" if remaining == Decimal("0.00") and paid > Decimal("0.00") else ("PART_PAID" if paid > Decimal("0.00") else "UNPAID")
        due, due_soon, overdue, is_final = self._due_info(employee, billing_month, remaining, status, today)

        flags: list[str] = []
        if unmarked > 0:
            flags.append(f"{unmarked} unmarked day(s) counted as paid — verify attendance before paying.")
        if carried_forward > Decimal("0.00"):
            flags.append(f"50% deduction cap applied: ₹{carried_forward} carried forward.")
        if is_final:
            flags.append("Final settlement due within 2 working days of leaving date.")
        if overdue:
            flags.append(f"Payment overdue (due {due.isoformat()}).")
        flags.append("PF / ESI / tax not auto-calculated (check if station crosses 20+ EPF / 10+ ESI headcount).")

        return PayrollRowResponse(
            employee_uuid=employee.uuid,
            full_name=employee.full_name,
            role=employee.role,
            phone=employee.phone,
            is_active=employee.is_active,
            joined_date=employee.joined_date,
            left_date=employee.left_date,
            slip_uuid=existing_slip.uuid if existing_slip else None,
            status=status,
            base_salary=base,
            commission_rate_per_liter=comm_rate,
            days_in_month=dim,
            days_worked=paid_days,
            unmarked_days=unmarked,
            absent_days_deducted=absent_units,
            prorated_base=prorated_base,
            commission_earned=comm,
            additions=additions,
            gross_payable=gross,
            open_advance_balance=open_adv,
            open_shortage_balance=open_short,
            advance_recovery=adv_rec,
            advance_already_recovered=False,
            shortage_deduction=short_rec,
            other_deductions=other_rec,
            deduction_cap_50=cap_50,
            applied_deductions=applied_ded,
            carried_forward_deduction=carried_forward,
            net_payable=net,
            paid_amount=paid,
            remaining_amount=remaining,
            due_date=due,
            is_due_soon=due_soon,
            is_overdue=overdue,
            is_final_settlement=is_final,
            compliance_flags=flags,
            snapshot_locked=False,
            payments=payments,
        )

    def get_month_payroll(
        self, db: Session, billing_month: str | None = None, today: date | None = None
    ) -> PayrollMonthResponse:
        bm = billing_month or default_billing_month(today)
        m_start, m_end = month_bounds(bm)
        # Include active staff AND anyone who left during/after this month (for final settlement!)
        employees = list(
            db.scalars(
                select(Employee)
                .where(
                    (Employee.is_active.is_(True))
                    | ((Employee.left_date.is_not(None)) & (Employee.left_date >= m_start))
                )
                .order_by(Employee.is_active.desc(), Employee.full_name.asc())
            ).all()
        )
        slips_by_emp = {
            s.employee_id: s
            for s in db.scalars(
                select(PayrollSlip).where(PayrollSlip.billing_month == bm)
            ).all()
        }
        rows = [
            self._compute_row(db, emp, bm, existing_slip=slips_by_emp.get(emp.id), today=today)
            for emp in employees
            if not (emp.joined_date and emp.joined_date > m_end)
        ]
        due = monthly_due_date(bm)
        ref = today or date.today()
        total_payable = sum((r.net_payable for r in rows), Decimal("0.00"))
        total_paid = sum((r.paid_amount for r in rows), Decimal("0.00"))
        total_rem = sum((r.remaining_amount for r in rows if r.status != "NEEDS_REVIEW"), Decimal("0.00"))
        unmarked_staff = sum(1 for r in rows if r.status != "PAID" and r.unmarked_days > 0)
        unmarked_days = sum(r.unmarked_days for r in rows if r.status != "PAID")
        needs_review = sum(1 for r in rows if r.status == "NEEDS_REVIEW")
        is_overdue = total_rem > Decimal("0.00") and ref > due
        is_due_soon = total_rem > Decimal("0.00") and (not is_overdue) and (0 <= (due - ref).days <= 3)

        return PayrollMonthResponse(
            billing_month=bm,
            due_date=due,
            is_due_soon=is_due_soon,
            is_overdue=is_overdue,
            total_payable=_q2(total_payable),
            total_paid=_q2(total_paid),
            total_remaining=_q2(total_rem),
            unmarked_staff_count=unmarked_staff,
            total_unmarked_days=unmarked_days,
            needs_review_count=needs_review,
            rows=rows,
        )

    # ------------------------------------------------------------------
    # Atomic pay & reverse (single transaction, row locks, idempotency)
    # ------------------------------------------------------------------

    def _get_or_create_locked_slip(
        self, db: Session, employee: Employee, billing_month: str
    ) -> PayrollSlip:
        slip = db.scalar(
            select(PayrollSlip)
            .where(
                PayrollSlip.employee_id == employee.id,
                PayrollSlip.billing_month == billing_month,
            )
            .with_for_update()
        )
        if slip is not None:
            return slip
        due, _, _, is_final = self._due_info(employee, billing_month, Decimal("0.00"), "UNPAID")
        _, dim = None, (month_bounds(billing_month)[1].day)
        slip = PayrollSlip(
            pump_id=employee.pump_id,
            employee_id=employee.id,
            billing_month=billing_month,
            status="UNPAID",
            due_date=due,
            is_final_settlement=is_final,
            days_in_month=dim,
        )
        db.add(slip)
        db.flush()
        return slip

    def _result_from_payment(self, emp: Employee, slip: PayrollSlip, pay: SalaryPayment, *, replayed: bool) -> SafePayrollPayResult:
        return SafePayrollPayResult(
            employee_uuid=emp.uuid,
            full_name=emp.full_name,
            billing_month=slip.billing_month,
            ok=True,
            replayed=replayed,
            payment_uuid=pay.uuid,
            slip_uuid=slip.uuid,
            amount_paid=_q2(pay.amount),
            advance_recovered=_q2(pay.advance_recovered_in_this_payment),
            shortage_recovered=_q2(pay.shortage_recovered_in_this_payment),
            net_payable=_q2(slip.net_payable),
            paid_amount=_q2(slip.paid_amount),
            remaining_amount=_q2(slip.remaining_amount),
            status=slip.status,
        )

    def pay_salary_atomic(
        self,
        db: Session,
        employee_uuid: str,
        data: SafePayrollPayRequest,
        *,
        actor: User | None = None,
    ) -> SafePayrollPayResult:
        """Pay full or part salary atomically in ONE database transaction.

        - Row-locks Employee, PayrollSlip, and BankAccount (FOR UPDATE on Postgres).
        - Enforces idempotency_key uniqueness per pump (safe on double click / 2 devices).
        - Blocks overpayment, NEEDS_REVIEW, SALARY_NOT_SET, and Manager self-pay.
        - Recovers open advance/shortage ONLY ONCE on the first payment for the month.
        - Updates staff_ledger_entries, incomes, bank_accounts, bank_transactions,
          payroll_slips, salary_payments, and audit_logs together or rolls back ALL.
        """
        payout_date = data.payment_date or date.today()
        amount = _q2(data.amount)
        idem_key = (data.idempotency_key or "").strip() or None
        actor_id = actor.id if actor else None

        try:
            emp = self._get_employee(db, employee_uuid, for_update=True)
            self.ensure_can_pay_employee(actor, emp)

            # Idempotency fast check inside transaction lock
            if idem_key:
                existing_pay = db.scalar(
                    select(SalaryPayment).where(
                        SalaryPayment.pump_id == emp.pump_id,
                        SalaryPayment.idempotency_key == idem_key,
                    )
                )
                if existing_pay is not None:
                    slip = db.get(PayrollSlip, existing_pay.payroll_slip_id)
                    return self._result_from_payment(emp, slip, existing_pay, replayed=True)

            # Check locked day BEFORE mutating anything
            DayClosingService.ensure_day_open(db, payout_date)

            slip = self._get_or_create_locked_slip(db, emp, data.billing_month)
            if slip.status == "NEEDS_REVIEW":
                raise PayrollConflictError(
                    f"{emp.full_name}'s {data.billing_month} payroll is marked 'Needs review'. "
                    "Resolve the legacy payment before paying."
                )

            # Compute current figures (respecting locked snapshot if already part-paid!)
            row = self._compute_row(db, emp, data.billing_month, existing_slip=slip)
            if row.status == "SALARY_NOT_SET":
                raise ValueError(f"Salary is not set for {emp.full_name}. Set salary first.")
            if row.remaining_amount <= Decimal("0.00"):
                raise PayrollConflictError(
                    f"{emp.full_name} is already fully paid for {data.billing_month}."
                )
            if amount > row.remaining_amount:
                raise ValueError(
                    f"Payment ₹{amount} exceeds remaining payable ₹{row.remaining_amount} "
                    f"for {emp.full_name}. Record any extra amount separately as an advance."
                )

            # Lock bank account if non-CASH
            ba: BankAccount | None = None
            if data.payment_mode != "CASH" and data.bank_account_uuid:
                ba = db.scalar(
                    select(BankAccount)
                    .where(BankAccount.uuid == str(data.bank_account_uuid))
                    .with_for_update()
                )
                if ba is None:
                    raise ValueError("Selected bank account not found.")

            adv_rec_now = Decimal("0.00")
            short_rec_now = Decimal("0.00")
            adv_ledger_id: int | None = None
            short_ledger_id: int | None = None

            # Lock slip snapshot & post advance/shortage recovery ONLY ONCE (first payment!)
            if slip.snapshot_locked_at is None:
                slip.base_salary_snapshot = row.base_salary
                slip.commission_rate_snapshot = row.commission_rate_per_liter
                slip.days_in_month = row.days_in_month
                slip.days_worked = row.days_worked
                slip.unmarked_days = row.unmarked_days
                slip.prorated_base = row.prorated_base
                slip.commission_earned = row.commission_earned
                slip.additions = row.additions
                slip.gross_payable = row.gross_payable
                slip.advance_open_at_snapshot = row.open_advance_balance
                slip.advance_recovered = row.advance_recovery
                slip.shortage_deduction = row.shortage_deduction
                slip.other_deductions = row.other_deductions
                slip.deduction_cap_50 = row.deduction_cap_50
                slip.applied_deductions = row.applied_deductions
                slip.carried_forward_deduction = row.carried_forward_deduction
                slip.net_payable = row.net_payable
                slip.due_date = row.due_date
                slip.is_final_settlement = row.is_final_settlement
                slip.compliance_flags_json = json.dumps(row.compliance_flags)
                slip.snapshot_locked_at = datetime.now(timezone.utc)

                if row.advance_recovery > Decimal("0.00"):
                    adv_rec_now = row.advance_recovery
                    le = self.ledger.post(
                        db,
                        emp,
                        "SALARY_PAYMENT",
                        adv_rec_now,
                        entry_date=payout_date,
                        remarks=f"Advance recovered in {data.billing_month} payroll",
                        reference_type="PAYROLL",
                        reference_id=slip.id,
                        payment_mode="PAYROLL",
                        reference_number=data.reference_number,
                        actor_id=actor_id,
                        commit=False,
                    )
                    adv_ledger_id = le.id

                if row.shortage_deduction > Decimal("0.00"):
                    short_rec_now = row.shortage_deduction
                    sle = self.ledger.post(
                        db,
                        emp,
                        "SHORTAGE_RECOVERY",
                        short_rec_now,
                        entry_date=payout_date,
                        remarks=f"Shift shortage recovered in {data.billing_month} payroll",
                        reference_type="PAYROLL",
                        reference_id=slip.id,
                        payment_mode="PAYROLL",
                        reference_number=data.reference_number,
                        actor_id=actor_id,
                        commit=False,
                    )
                    short_ledger_id = sle.id

            # Update bank balance & bank_transactions atomically
            bank_txn_id: int | None = None
            if ba is not None:
                ba.current_balance = _q2(ba.current_balance - amount)
                btxn = BankTransaction(
                    bank_account_id=ba.id,
                    transaction_type="EXPENSE",
                    amount=amount,
                    transaction_date=payout_date,
                    reference_number=data.reference_number,
                    remarks=f"Salary ({data.billing_month}) — {emp.full_name}",
                    pump_id=ba.pump_id,
                )
                db.add(btxn)
                db.flush()
                bank_txn_id = btxn.id

            # Record Income expense line atomically (no premature commit!)
            desc = f"Salary payout ({data.billing_month}) — {emp.full_name}"
            if data.remarks:
                desc = f"{desc} · {data.remarks.strip()}"
            income = Income(
                kind=IncomeKind.EXPENSE,
                income_date=payout_date,
                description=desc[:300],
                amount=amount,
                category="Salary",
                payment_mode=PaymentMode(data.payment_mode),
                bank_account_id=ba.id if ba else None,
                employee_id=emp.id,
                pump_id=emp.pump_id,
            )
            db.add(income)
            db.flush()

            pay = SalaryPayment(
                pump_id=emp.pump_id,
                payroll_slip_id=slip.id,
                employee_id=emp.id,
                billing_month=data.billing_month,
                amount=amount,
                payment_date=payout_date,
                payment_mode=data.payment_mode,
                bank_account_id=ba.id if ba else None,
                reference_number=(data.reference_number or "").strip() or None,
                remarks=(data.remarks or "").strip() or None,
                idempotency_key=idem_key,
                advance_recovered_in_this_payment=adv_rec_now,
                shortage_recovered_in_this_payment=short_rec_now,
                income_id=income.id,
                bank_transaction_id=bank_txn_id,
                ledger_entry_id=adv_ledger_id,
                shortage_ledger_entry_id=short_ledger_id,
                created_by_user_id=actor_id,
            )
            db.add(pay)
            db.flush()

            # Update slip totals & status
            slip.paid_amount = _q2(slip.paid_amount + amount)
            slip.remaining_amount = max(Decimal("0.00"), _q2(slip.net_payable - slip.paid_amount))
            slip.status = "PAID" if slip.remaining_amount == Decimal("0.00") else "PART_PAID"

            self.audit.log_action(
                db,
                action="Paid Staff Salary",
                target_table="salary_payments",
                target_id=str(pay.id),
                actor_id=actor_id,
                new_values={
                    "employee_uuid": emp.uuid,
                    "billing_month": data.billing_month,
                    "amount": str(amount),
                    "payment_mode": data.payment_mode,
                    "reference_number": pay.reference_number,
                    "advance_recovered": str(adv_rec_now),
                    "shortage_recovered": str(short_rec_now),
                    "slip_status": slip.status,
                    "remaining_amount": str(slip.remaining_amount),
                },
                commit=False,
            )
            db.commit()
            db.refresh(pay)
            db.refresh(slip)
            return self._result_from_payment(emp, slip, pay, replayed=False)

        except IntegrityError:
            db.rollback()
            if idem_key:
                existing_pay = db.scalar(
                    select(SalaryPayment).where(SalaryPayment.idempotency_key == idem_key)
                )
                if existing_pay is not None:
                    emp = db.get(Employee, existing_pay.employee_id)
                    slip = db.get(PayrollSlip, existing_pay.payroll_slip_id)
                    return self._result_from_payment(emp, slip, existing_pay, replayed=True)
            raise
        except Exception:
            db.rollback()
            raise

    def pay_batch_atomic(
        self,
        db: Session,
        data: BatchSafePayRequest,
        *,
        actor: User | None = None,
    ) -> BatchSafePayResponse:
        """Pay each selected employee in their own atomic transaction so one failure never corrupts others."""
        results: list[SafePayrollPayResult] = []
        ok_count = 0
        fail_count = 0
        total_paid = Decimal("0.00")

        for item in data.items:
            try:
                res = self.pay_salary_atomic(
                    db,
                    item.employee_uuid,
                    SafePayrollPayRequest(
                        billing_month=data.billing_month,
                        amount=item.amount,
                        payment_date=data.payment_date,
                        payment_mode=data.payment_mode,
                        bank_account_uuid=data.bank_account_uuid,
                        reference_number=data.reference_number,
                        remarks=data.remarks,
                        idempotency_key=item.idempotency_key,
                    ),
                    actor=actor,
                )
                results.append(res)
                ok_count += 1
                total_paid = _q2(total_paid + res.amount_paid)
            except Exception as exc:
                emp = db.scalar(select(Employee).where(Employee.uuid == item.employee_uuid))
                results.append(
                    SafePayrollPayResult(
                        employee_uuid=item.employee_uuid,
                        full_name=emp.full_name if emp else item.employee_uuid,
                        billing_month=data.billing_month,
                        ok=False,
                        error=str(exc),
                    )
                )
                fail_count += 1

        return BatchSafePayResponse(
            billing_month=data.billing_month,
            success_count=ok_count,
            failed_count=fail_count,
            total_paid=total_paid,
            results=results,
        )

    def reverse_payment_atomic(
        self,
        db: Session,
        payment_uuid: str,
        data: ReversePaymentRequest,
        *,
        actor: User | None = None,
    ) -> SafePayrollPayResult:
        """Reverse a salary payment without ever editing or deleting the original row."""
        rev_date = data.reversal_date or date.today()
        reason = data.reason.strip()
        actor_id = actor.id if actor else None

        try:
            orig = db.scalar(
                select(SalaryPayment)
                .where(SalaryPayment.uuid == payment_uuid)
                .with_for_update()
            )
            if orig is None:
                raise ValueError("Salary payment not found.")
            if orig.is_reversal:
                raise PayrollConflictError("Cannot reverse a reversal entry.")

            already_rev = db.scalar(
                select(SalaryPayment.id).where(
                    SalaryPayment.reverses_payment_id == orig.id,
                    SalaryPayment.is_reversal.is_(True),
                )
            )
            if already_rev is not None:
                raise PayrollConflictError("This payment has already been reversed.")

            emp = db.scalar(
                select(Employee).where(Employee.id == orig.employee_id).with_for_update()
            )
            self.ensure_can_pay_employee(actor, emp)
            DayClosingService.ensure_day_open(db, rev_date)

            slip = db.scalar(
                select(PayrollSlip).where(PayrollSlip.id == orig.payroll_slip_id).with_for_update()
            )

            # Refund bank account if original used bank/UPI
            bank_txn_id: int | None = None
            if orig.bank_account_id:
                ba = db.scalar(
                    select(BankAccount)
                    .where(BankAccount.id == orig.bank_account_id)
                    .with_for_update()
                )
                if ba is not None:
                    ba.current_balance = _q2(ba.current_balance + orig.amount)
                    btxn = BankTransaction(
                        bank_account_id=ba.id,
                        transaction_type="INCOME",
                        amount=orig.amount,
                        transaction_date=rev_date,
                        reference_number=orig.reference_number,
                        remarks=f"Salary reversal ({orig.billing_month}) — {emp.full_name}: {reason}",
                        pump_id=ba.pump_id,
                    )
                    db.add(btxn)
                    db.flush()
                    bank_txn_id = btxn.id

            # Offsetting Income refund line (original Income stays untouched!)
            inc_rev = Income(
                kind=IncomeKind.INCOME,
                income_date=rev_date,
                description=f"Salary reversal ({orig.billing_month}) — {emp.full_name}: {reason}"[:300],
                amount=orig.amount,
                category="Salary Reversal",
                payment_mode=PaymentMode(orig.payment_mode),
                bank_account_id=orig.bank_account_id,
                employee_id=emp.id,
                pump_id=emp.pump_id,
            )
            db.add(inc_rev)
            db.flush()

            # Restore advance / shortage ledger entries if this payment recovered them
            adv_rev_id: int | None = None
            if orig.ledger_entry_id and _q2(orig.advance_recovered_in_this_payment) > Decimal("0.00"):
                le = self.ledger.post(
                    db,
                    emp,
                    "SALARY_PAYMENT",
                    _q2(orig.advance_recovered_in_this_payment),
                    entry_date=rev_date,
                    remarks=f"Reversal of advance recovery ({orig.billing_month}): {reason}",
                    reference_type="PAYROLL_REVERSAL",
                    reference_id=orig.id,
                    payment_mode="PAYROLL",
                    is_reversal=True,
                    reverses_entry_id=orig.ledger_entry_id,
                    reversal_reason=reason,
                    actor_id=actor_id,
                    commit=False,
                )
                adv_rev_id = le.id

            short_rev_id: int | None = None
            if orig.shortage_ledger_entry_id and _q2(orig.shortage_recovered_in_this_payment) > Decimal("0.00"):
                sle = self.ledger.post(
                    db,
                    emp,
                    "SHORTAGE_RECOVERY",
                    _q2(orig.shortage_recovered_in_this_payment),
                    entry_date=rev_date,
                    remarks=f"Reversal of shortage recovery ({orig.billing_month}): {reason}",
                    reference_type="PAYROLL_REVERSAL",
                    reference_id=orig.id,
                    payment_mode="PAYROLL",
                    is_reversal=True,
                    reverses_entry_id=orig.shortage_ledger_entry_id,
                    reversal_reason=reason,
                    actor_id=actor_id,
                    commit=False,
                )
                short_rev_id = sle.id

            rev_pay = SalaryPayment(
                pump_id=emp.pump_id,
                payroll_slip_id=slip.id,
                employee_id=emp.id,
                billing_month=orig.billing_month,
                amount=_q2(-orig.amount),
                payment_date=rev_date,
                payment_mode=orig.payment_mode,
                bank_account_id=orig.bank_account_id,
                reference_number=orig.reference_number,
                remarks=f"Reversal: {reason}",
                advance_recovered_in_this_payment=_q2(-orig.advance_recovered_in_this_payment),
                shortage_recovered_in_this_payment=_q2(-orig.shortage_recovered_in_this_payment),
                income_id=inc_rev.id,
                bank_transaction_id=bank_txn_id,
                ledger_entry_id=adv_rev_id,
                shortage_ledger_entry_id=short_rev_id,
                created_by_user_id=actor_id,
                is_reversal=True,
                reverses_payment_id=orig.id,
                reversal_reason=reason,
            )
            db.add(rev_pay)
            db.flush()

            slip.paid_amount = max(Decimal("0.00"), _q2(slip.paid_amount - orig.amount))
            slip.remaining_amount = max(Decimal("0.00"), _q2(slip.net_payable - slip.paid_amount))
            if slip.paid_amount == Decimal("0.00"):
                slip.status = "UNPAID"
                # Reopen calculation snapshot when zero net payments remain
                slip.snapshot_locked_at = None
                slip.advance_recovered = Decimal("0.00")
                slip.shortage_deduction = Decimal("0.00")
            else:
                slip.status = "PART_PAID"

            self.audit.log_action(
                db,
                action="Reversed Salary Payment",
                target_table="salary_payments",
                target_id=str(rev_pay.id),
                actor_id=actor_id,
                old_values={"original_payment_uuid": orig.uuid, "amount": str(orig.amount)},
                new_values={"reversal_reason": reason, "slip_status": slip.status, "remaining_amount": str(slip.remaining_amount)},
                commit=False,
            )
            db.commit()
            db.refresh(rev_pay)
            db.refresh(slip)
            return self._result_from_payment(emp, slip, rev_pay, replayed=False)
        except Exception:
            db.rollback()
            raise

    # ------------------------------------------------------------------
    # Salary history & bulk Set Salaries (OWNER only)
    # ------------------------------------------------------------------

    def add_salary_history(
        self,
        db: Session,
        employee_uuid: str,
        data: SalaryHistoryCreate,
        *,
        actor: User | None = None,
    ) -> SalaryHistoryResponse:
        self.ensure_can_edit_salary(actor)
        actor_id = actor.id if actor else None
        emp = self._get_employee(db, employee_uuid, for_update=True)
        old = {"base_salary": str(emp.base_salary), "commission_rate_per_liter": str(emp.commission_rate_per_liter)}

        hist = EmployeeSalaryHistory(
            pump_id=emp.pump_id,
            employee_id=emp.id,
            effective_from=data.effective_from,
            base_salary=_q2(data.base_salary),
            commission_rate_per_liter=_q4(data.commission_rate_per_liter),
            note=(data.note or "").strip() or None,
            created_by_user_id=actor_id,
        )
        db.add(hist)
        # Keep Employee convenience columns synced to the latest effective rate
        if data.effective_from <= date.today():
            emp.base_salary = _q2(data.base_salary)
            emp.commission_rate_per_liter = _q4(data.commission_rate_per_liter)
        db.flush()

        self.audit.log_action(
            db,
            action="Updated Employee Salary (History)",
            target_table="employee_salary_history",
            target_id=str(hist.id),
            actor_id=actor_id,
            old_values=old,
            new_values={
                "employee_uuid": emp.uuid,
                "effective_from": data.effective_from.isoformat(),
                "base_salary": str(hist.base_salary),
                "commission_rate_per_liter": str(hist.commission_rate_per_liter),
                "note": hist.note,
            },
            commit=False,
        )
        db.commit()
        db.refresh(hist)
        return SalaryHistoryResponse(
            uuid=hist.uuid,
            effective_from=hist.effective_from,
            base_salary=_q2(hist.base_salary),
            commission_rate_per_liter=_q4(hist.commission_rate_per_liter),
            note=hist.note,
            created_by_name=(actor.full_name or actor.username) if actor else None,
            created_at=hist.created_at,
        )

    def bulk_set_salaries(
        self,
        db: Session,
        data: BulkSalaryRequest,
        *,
        actor: User | None = None,
    ) -> list[SalaryHistoryResponse]:
        self.ensure_can_edit_salary(actor)
        results: list[SalaryHistoryResponse] = []
        for item in data.items:
            results.append(
                self.add_salary_history(
                    db,
                    item.employee_uuid,
                    SalaryHistoryCreate(
                        effective_from=item.effective_from,
                        base_salary=item.base_salary,
                        commission_rate_per_liter=item.commission_rate_per_liter,
                        note=item.note or "Bulk salary setup",
                    ),
                    actor=actor,
                )
            )
        return results

    # ------------------------------------------------------------------
    # Additions (bonus) & statutory deductions (with 3% fine & absence guards)
    # ------------------------------------------------------------------

    def add_adjustment(
        self,
        db: Session,
        employee_uuid: str,
        data: PayrollAdjustmentCreate,
        *,
        actor: User | None = None,
    ) -> PayrollAdjustmentResponse:
        actor_id = actor.id if actor else None
        emp = self._get_employee(db, employee_uuid, for_update=True)
        amt = _q2(data.amount)

        # Compute current preview for legal checks
        existing_slip = db.scalar(
            select(PayrollSlip).where(
                PayrollSlip.employee_id == emp.id,
                PayrollSlip.billing_month == data.billing_month,
            )
        )
        if existing_slip and existing_slip.snapshot_locked_at is not None:
            raise PayrollConflictError(
                f"{data.billing_month} payroll is already locked by a payment. Add adjustments to the next month instead."
            )
        row = self._compute_row(db, emp, data.billing_month, existing_slip=existing_slip)

        legal_flag: str | None = None
        ledger_entry_id: int | None = None

        if data.kind == "DEDUCTION":
            legal_flag = LEGAL_FLAGS.get(data.reason_code)
            if data.reason_code == "FINE" and row.gross_payable > Decimal("0.00"):
                fine_cap = _q2(row.gross_payable * Decimal("0.03"))
                if amt > fine_cap:
                    raise ValueError(
                        f"Fine ₹{amt} exceeds the statutory 3% cap (₹{fine_cap}) on ₹{row.gross_payable} gross wages."
                    )
            if data.reason_code == "ABSENCE" and row.absent_days_deducted > Decimal("0.00") and not data.confirm_absence_not_counted:
                raise PayrollConflictError(
                    f"{row.absent_days_deducted} day(s) are already deducted via attendance this month. "
                    "Confirm this deduction is for a different unrecorded absence."
                )
            if data.reason_code == "SHORTAGE":
                le = self.ledger.post(
                    db,
                    emp,
                    "SHORTAGE",
                    amt,
                    entry_date=data.adjustment_date,
                    remarks=data.note.strip(),
                    reference_type="PAYROLL_ADJUSTMENT",
                    actor_id=actor_id,
                    commit=False,
                )
                ledger_entry_id = le.id
            elif data.reason_code == "ADVANCE_RECOVERY":
                raise ValueError(
                    "Advance recovery is calculated automatically from the open advance balance. "
                    "To record a cash repayment outside payroll, post a Repayment in the ledger."
                )

        adj = PayrollAdjustment(
            pump_id=emp.pump_id,
            employee_id=emp.id,
            billing_month=data.billing_month,
            adjustment_date=data.adjustment_date,
            kind=data.kind,
            reason_code=data.reason_code,
            amount=amt,
            note=data.note.strip(),
            legal_flag=legal_flag,
            absence_overlap_confirmed=data.confirm_absence_not_counted,
            ledger_entry_id=ledger_entry_id,
            created_by_user_id=actor_id,
        )
        db.add(adj)
        db.flush()

        self.audit.log_action(
            db,
            action=f"Payroll {data.kind}: {data.reason_code}",
            target_table="payroll_adjustments",
            target_id=str(adj.id),
            actor_id=actor_id,
            new_values={
                "employee_uuid": emp.uuid,
                "billing_month": data.billing_month,
                "amount": str(amt),
                "note": adj.note,
                "legal_flag": legal_flag,
            },
            commit=False,
        )
        db.commit()
        db.refresh(adj)
        return PayrollAdjustmentResponse(
            uuid=adj.uuid,
            billing_month=adj.billing_month,
            adjustment_date=adj.adjustment_date,
            kind=adj.kind,
            reason_code=adj.reason_code,
            amount=_q2(adj.amount),
            note=adj.note,
            legal_flag=adj.legal_flag,
            created_by_name=(actor.full_name or actor.username) if actor else None,
            is_reversal=adj.is_reversal,
            created_at=adj.created_at,
        )

    # ------------------------------------------------------------------
    # Resolve legacy NEEDS_REVIEW (OWNER only)
    # ------------------------------------------------------------------

    def resolve_needs_review(
        self,
        db: Session,
        employee_uuid: str,
        billing_month: str,
        data: ResolveNeedsReviewRequest,
        *,
        actor: User | None = None,
    ) -> PayrollRowResponse:
        self.ensure_can_edit_salary(actor)
        emp = self._get_employee(db, employee_uuid, for_update=True)
        slip = db.scalar(
            select(PayrollSlip)
            .where(
                PayrollSlip.employee_id == emp.id,
                PayrollSlip.billing_month == billing_month,
            )
            .with_for_update()
        )
        if slip is None or slip.status != "NEEDS_REVIEW":
            raise PayrollConflictError("This payroll row is not in 'Needs review' state.")

        if data.action == "mark_paid":
            leg_amt = Decimal("0.00")
            if slip.legacy_income_id:
                inc = db.get(Income, slip.legacy_income_id)
                if inc:
                    leg_amt = _q2(inc.amount)
            slip.status = "PAID"
            slip.net_payable = leg_amt
            slip.paid_amount = leg_amt
            slip.remaining_amount = Decimal("0.00")
            slip.snapshot_locked_at = datetime.now(timezone.utc)
            slip.needs_review_reason = None
        else:
            slip.status = "UNPAID"
            slip.legacy_income_id = None
            slip.needs_review_reason = None

        self.audit.log_action(
            db,
            action="Resolved Legacy Payroll Review",
            target_table="payroll_slips",
            target_id=str(slip.id),
            actor_id=actor.id if actor else None,
            new_values={"action": data.action, "billing_month": billing_month, "note": data.note},
            commit=False,
        )
        db.commit()
        db.refresh(slip)
        return self._compute_row(db, emp, billing_month, existing_slip=slip)

    # ------------------------------------------------------------------
    # Unified chronological profile timeline
    # ------------------------------------------------------------------

    def get_employee_timeline(self, db: Session, employee_uuid: str) -> list[TimelineEvent]:
        emp = self._get_employee(db, employee_uuid)
        user_ids: set[int] = set()

        hists = list(
            db.scalars(
                select(EmployeeSalaryHistory).where(EmployeeSalaryHistory.employee_id == emp.id)
            ).all()
        )
        adjs = list(
            db.scalars(
                select(PayrollAdjustment).where(PayrollAdjustment.employee_id == emp.id)
            ).all()
        )
        ledgers = list(
            db.scalars(
                select(StaffLedgerEntry).where(StaffLedgerEntry.employee_id == emp.id)
            ).all()
        )
        pays = list(
            db.scalars(
                select(SalaryPayment).where(SalaryPayment.employee_id == emp.id)
            ).all()
        )
        slips = list(
            db.scalars(
                select(PayrollSlip).where(PayrollSlip.employee_id == emp.id)
            ).all()
        )
        atts = list(
            db.scalars(
                select(EmployeeAttendance).where(EmployeeAttendance.employee_id == emp.id)
            ).all()
        )

        for seq in (hists, adjs, ledgers, pays):
            for obj in seq:
                if getattr(obj, "created_by_user_id", None):
                    user_ids.add(obj.created_by_user_id)
        names = (
            {u.id: (u.full_name or u.username) for u in db.scalars(select(User).where(User.id.in_(user_ids))).all()}
            if user_ids
            else {}
        )

        events: list[TimelineEvent] = []
        for h in hists:
            events.append(
                TimelineEvent(
                    event_date=h.effective_from,
                    category="salary",
                    title=f"Salary set: ₹{_q2(h.base_salary)}/mo",
                    detail=h.note or f"Comm ₹{_q4(h.commission_rate_per_liter)}/L",
                    amount=_q2(h.base_salary),
                    entered_by=names.get(h.created_by_user_id),
                )
            )
        for a in adjs:
            events.append(
                TimelineEvent(
                    event_date=a.adjustment_date,
                    category="deduction" if a.kind == "DEDUCTION" else "payment",
                    title=f"{'Deduction' if a.kind == 'DEDUCTION' else 'Addition'}: {a.reason_code}",
                    detail=a.note,
                    amount=_q2(a.amount),
                    signed_impact=_q2(-a.amount) if a.kind == "DEDUCTION" else _q2(a.amount),
                    entered_by=names.get(a.created_by_user_id),
                    legal_flag=a.legal_flag,
                )
            )
        for le in ledgers:
            events.append(
                TimelineEvent(
                    event_date=le.entry_date,
                    category="reversal" if le.is_reversal else ("advance" if le.entry_type in {"ADVANCE", "LOAN", "REPAYMENT"} else "deduction"),
                    title=le.entry_type + (" (Reversal)" if le.is_reversal else ""),
                    detail=le.remarks or le.payment_mode or "",
                    amount=_q2(le.amount),
                    signed_impact=_q2(le.signed_amount),
                    entered_by=names.get(le.created_by_user_id),
                )
            )
        for p in pays:
            events.append(
                TimelineEvent(
                    event_date=p.payment_date,
                    category="reversal" if p.is_reversal else "payment",
                    title=f"Salary {'reversed' if p.is_reversal else 'paid'} ({p.billing_month})",
                    detail=f"{p.payment_mode}{' · ' + p.reference_number if p.reference_number else ''}{' · ' + (p.reversal_reason or p.remarks or '') if (p.reversal_reason or p.remarks) else ''}",
                    amount=_q2(abs(p.amount)),
                    signed_impact=_q2(p.amount),
                    entered_by=names.get(p.created_by_user_id),
                    payment_uuid=None if p.is_reversal else p.uuid,
                )
            )
        for s in slips:
            if s.snapshot_locked_at is not None:
                events.append(
                    TimelineEvent(
                        event_date=s.snapshot_locked_at.date(),
                        category="slip",
                        title=f"Salary slip saved ({s.billing_month})",
                        detail=f"Net ₹{_q2(s.net_payable)} · Paid ₹{_q2(s.paid_amount)} · {s.status}",
                        amount=_q2(s.net_payable),
                        slip_uuid=s.uuid,
                    )
                )
        # Group attendance by month for clean scanning
        att_by_month: dict[str, dict[str, int]] = {}
        for att in atts:
            bm = att.attendance_date.strftime("%Y-%m")
            att_by_month.setdefault(bm, {})
            att_by_month[bm][att.status] = att_by_month[bm].get(att.status, 0) + 1
        for bm, counts in att_by_month.items():
            _, m_end = month_bounds(bm)
            summary = " · ".join(f"{v} {k}" for k, v in sorted(counts.items()))
            events.append(
                TimelineEvent(
                    event_date=m_end,
                    category="attendance",
                    title=f"Attendance ({bm})",
                    detail=summary,
                )
            )

        events.sort(key=lambda e: e.event_date, reverse=True)
        return events

    def get_salary_history(self, db: Session, employee_uuid: str) -> list[SalaryHistoryResponse]:
        emp = self._get_employee(db, employee_uuid)
        rows = list(
            db.scalars(
                select(EmployeeSalaryHistory)
                .where(EmployeeSalaryHistory.employee_id == emp.id)
                .order_by(EmployeeSalaryHistory.effective_from.desc(), EmployeeSalaryHistory.id.desc())
            ).all()
        )
        uids = {r.created_by_user_id for r in rows if r.created_by_user_id}
        names = (
            {u.id: (u.full_name or u.username) for u in db.scalars(select(User).where(User.id.in_(uids))).all()}
            if uids
            else {}
        )
        return [
            SalaryHistoryResponse(
                uuid=r.uuid,
                effective_from=r.effective_from,
                base_salary=_q2(r.base_salary),
                commission_rate_per_liter=_q4(r.commission_rate_per_liter),
                note=r.note,
                created_by_name=names.get(r.created_by_user_id),
                created_at=r.created_at,
            )
            for r in rows
        ]
