from __future__ import annotations

from datetime import date
from decimal import Decimal
from sqlalchemy import Boolean, Date, ForeignKey, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base
from app.database.mixins import (
    IDMixin,
    PumpScopedMixin,
    TimestampMixin,
    UUIDMixin,
)


class StaffLedgerEntry(
    Base,
    IDMixin,
    UUIDMixin,
    TimestampMixin,
    PumpScopedMixin,
):
    """Tracks staff advances, loans, shift shortages, commissions, and salary settlements."""

    __tablename__ = "staff_ledger_entries"

    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    entry_date: Mapped[date] = mapped_column(
        Date,
        default=date.today,
        nullable=False,
        index=True,
    )

    # ADVANCE | LOAN | SHORTAGE | COMMISSION | SALARY_PAYMENT | REPAYMENT
    entry_type: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        index=True,
    )

    amount: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
    )

    # Positive = employee owes pump (ADVANCE, LOAN, SHORTAGE)
    # Negative = deducted/repaid/settled (REPAYMENT, SALARY_SETTLEMENT)
    signed_amount: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
    )

    remarks: Mapped[str | None] = mapped_column(
        String(300),
        nullable=True,
    )

    reference_type: Mapped[str | None] = mapped_column(
        String(50),
        nullable=True,
    )

    reference_id: Mapped[int | None] = mapped_column(
        nullable=True,
    )

    payment_mode: Mapped[str | None] = mapped_column(
        String(20),
        nullable=True,
    )

    reference_number: Mapped[str | None] = mapped_column(
        String(100),
        nullable=True,
    )

    created_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )

    is_reversal: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        nullable=False,
    )

    reverses_entry_id: Mapped[int | None] = mapped_column(
        ForeignKey("staff_ledger_entries.id", ondelete="SET NULL"),
        nullable=True,
    )

    reversal_reason: Mapped[str | None] = mapped_column(
        String(300),
        nullable=True,
    )

    employee = relationship("Employee")
    created_by_user = relationship("User", foreign_keys=[created_by_user_id])
