from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base
from app.database.mixins import (
    IDMixin,
    PumpScopedMixin,
    TimestampMixin,
    UUIDMixin,
)


class EmployeeSalaryHistory(
    Base,
    IDMixin,
    UUIDMixin,
    TimestampMixin,
    PumpScopedMixin,
):
    """Append-only salary & commission history with effective start dates."""

    __tablename__ = "employee_salary_history"

    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    effective_from: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    base_salary: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00")
    )
    commission_rate_per_liter: Mapped[Decimal] = mapped_column(
        Numeric(10, 4), nullable=False, default=Decimal("0.0000")
    )
    note: Mapped[str | None] = mapped_column(String(300), nullable=True)
    created_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    employee = relationship("Employee")
    created_by_user = relationship("User", foreign_keys=[created_by_user_id])


class PayrollAdjustment(
    Base,
    IDMixin,
    UUIDMixin,
    TimestampMixin,
    PumpScopedMixin,
):
    """Append-only payroll additions (bonus) and statutory deductions per month."""

    __tablename__ = "payroll_adjustments"

    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    billing_month: Mapped[str] = mapped_column(String(7), nullable=False, index=True)
    adjustment_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)

    # ADDITION | DEDUCTION
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    # BONUS | OTHER_ADDITION | ADVANCE_RECOVERY | SHORTAGE | ABSENCE | FINE | OTHER
    reason_code: Mapped[str] = mapped_column(String(30), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    note: Mapped[str] = mapped_column(String(300), nullable=False)
    legal_flag: Mapped[str | None] = mapped_column(String(400), nullable=True)
    absence_overlap_confirmed: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    ledger_entry_id: Mapped[int | None] = mapped_column(
        ForeignKey("staff_ledger_entries.id", ondelete="SET NULL"), nullable=True
    )
    created_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    is_reversal: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    reverses_adjustment_id: Mapped[int | None] = mapped_column(
        ForeignKey("payroll_adjustments.id", ondelete="SET NULL"), nullable=True
    )
    reversal_reason: Mapped[str | None] = mapped_column(String(300), nullable=True)

    employee = relationship("Employee")
    created_by_user = relationship("User", foreign_keys=[created_by_user_id])


class PayrollSlip(
    Base,
    IDMixin,
    UUIDMixin,
    TimestampMixin,
    PumpScopedMixin,
):
    """Per-(pump, employee, month) payroll state & immutable slip snapshot."""

    __tablename__ = "payroll_slips"
    __table_args__ = (
        UniqueConstraint(
            "pump_id",
            "employee_id",
            "billing_month",
            name="uq_payroll_slip_pump_emp_month",
        ),
    )

    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    billing_month: Mapped[str] = mapped_column(String(7), nullable=False, index=True)
    # SALARY_NOT_SET | UNPAID | PART_PAID | PAID | NEEDS_REVIEW
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="UNPAID")

    base_salary_snapshot: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00")
    )
    commission_rate_snapshot: Mapped[Decimal] = mapped_column(
        Numeric(10, 4), nullable=False, default=Decimal("0.0000")
    )
    days_in_month: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    days_worked: Mapped[Decimal] = mapped_column(
        Numeric(6, 2), nullable=False, default=Decimal("0.00")
    )
    unmarked_days: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    prorated_base: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00")
    )
    commission_earned: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00")
    )
    additions: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00")
    )
    gross_payable: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00")
    )

    advance_open_at_snapshot: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00")
    )
    advance_recovered: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00")
    )
    shortage_deduction: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00")
    )
    other_deductions: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00")
    )
    deduction_cap_50: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00")
    )
    applied_deductions: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00")
    )
    carried_forward_deduction: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00")
    )

    net_payable: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00")
    )
    paid_amount: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00")
    )
    remaining_amount: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00")
    )

    due_date: Mapped[date] = mapped_column(Date, nullable=False)
    is_final_settlement: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )

    needs_review_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    legacy_income_id: Mapped[int | None] = mapped_column(
        ForeignKey("incomes.id", ondelete="SET NULL"), nullable=True
    )
    compliance_flags_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    snapshot_locked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    employee = relationship("Employee")
    payments: Mapped[list["SalaryPayment"]] = relationship(
        back_populates="payroll_slip", cascade="all, delete-orphan"
    )


class SalaryPayment(
    Base,
    IDMixin,
    UUIDMixin,
    TimestampMixin,
    PumpScopedMixin,
):
    """Append-only salary payment & reversal ledger. Never edited or deleted."""

    __tablename__ = "salary_payments"
    __table_args__ = (
        UniqueConstraint(
            "pump_id",
            "idempotency_key",
            name="uq_salary_payment_pump_idempotency",
        ),
    )

    payroll_slip_id: Mapped[int] = mapped_column(
        ForeignKey("payroll_slips.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    billing_month: Mapped[str] = mapped_column(String(7), nullable=False, index=True)

    # Positive for payment, negative for reversal
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    payment_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    payment_mode: Mapped[str] = mapped_column(String(20), nullable=False, default="CASH")
    bank_account_id: Mapped[int | None] = mapped_column(
        ForeignKey("bank_accounts.id", ondelete="SET NULL"), nullable=True
    )
    reference_number: Mapped[str | None] = mapped_column(String(100), nullable=True)
    remarks: Mapped[str | None] = mapped_column(String(300), nullable=True)

    idempotency_key: Mapped[str | None] = mapped_column(String(100), nullable=True)

    advance_recovered_in_this_payment: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00")
    )
    shortage_recovered_in_this_payment: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0.00")
    )

    income_id: Mapped[int | None] = mapped_column(
        ForeignKey("incomes.id", ondelete="SET NULL"), nullable=True
    )
    bank_transaction_id: Mapped[int | None] = mapped_column(
        ForeignKey("bank_transactions.id", ondelete="SET NULL"), nullable=True
    )
    ledger_entry_id: Mapped[int | None] = mapped_column(
        ForeignKey("staff_ledger_entries.id", ondelete="SET NULL"), nullable=True
    )
    shortage_ledger_entry_id: Mapped[int | None] = mapped_column(
        ForeignKey("staff_ledger_entries.id", ondelete="SET NULL"), nullable=True
    )
    created_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    is_reversal: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    reverses_payment_id: Mapped[int | None] = mapped_column(
        ForeignKey("salary_payments.id", ondelete="RESTRICT"), nullable=True
    )
    reversal_reason: Mapped[str | None] = mapped_column(String(300), nullable=True)

    payroll_slip: Mapped["PayrollSlip"] = relationship(back_populates="payments")
    employee = relationship("Employee")
    created_by_user = relationship("User", foreign_keys=[created_by_user_id])
