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
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base
from app.database.mixins import (
    IDMixin,
    PumpScopedMixin,
    TimestampMixin,
    UUIDMixin,
)


class StaffDailyRecord(
    Base,
    IDMixin,
    UUIDMixin,
    TimestampMixin,
    PumpScopedMixin,
):
    """Per-attendant daily/shift money record.

    Auto-calculated items (1 cash collected, 2 station UPI, 3 card, 5 credit
    slips count/amount) are always derived live from vouchers/payments/incomes
    and never overwritten by typed fields. They are only copied into snap_*
    columns when the day is locked (DayClosing.status == 'LOCKED').

    After a day is locked, existing rows are immutable; any correction is a
    new reversing row linked via ``reverses_record_id`` with ``reversal_reason``.
    """

    __tablename__ = "staff_daily_records"

    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    record_date: Mapped[date] = mapped_column(
        Date,
        nullable=False,
        index=True,
    )

    # ALL_DAY | DAY_SHIFT | NIGHT_SHIFT
    shift_label: Mapped[str] = mapped_column(
        String(20),
        default="ALL_DAY",
        nullable=False,
    )

    shift_id: Mapped[int | None] = mapped_column(
        ForeignKey("shifts.id", ondelete="SET NULL"),
        nullable=True,
    )

    # Typed fields (sale_amount optional meter/shift sale, plus 4, 6, 7, 9) — never overwrite auto numbers
    sale_amount: Mapped[Decimal | None] = mapped_column(
        Numeric(12, 2),
        nullable=True,
    )
    personal_upi_amount: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        default=Decimal("0.00"),
        nullable=False,
    )
    cash_expenses_paid: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        default=Decimal("0.00"),
        nullable=False,
    )
    cash_expenses_reason: Mapped[str | None] = mapped_column(
        String(300),
        nullable=True,
    )
    cash_handed_over: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        default=Decimal("0.00"),
        nullable=False,
    )
    handed_over_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    received_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    counted_cash: Mapped[Decimal | None] = mapped_column(
        Numeric(12, 2),
        nullable=True,
    )

    # Review, acknowledgment, and separate shortage deduction confirmation
    manager_review_note: Mapped[str | None] = mapped_column(
        String(500),
        nullable=True,
    )
    reviewed_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    staff_acknowledged_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    staff_ack_note: Mapped[str | None] = mapped_column(
        String(300),
        nullable=True,
    )
    shortage_ledger_entry_id: Mapped[int | None] = mapped_column(
        ForeignKey("staff_ledger_entries.id", ondelete="SET NULL"),
        nullable=True,
    )

    # Frozen snapshot populated on DayClosing lock
    is_locked_snapshot: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        nullable=False,
    )
    snap_cash_collected: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    snap_upi_station: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    snap_card: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    snap_credit_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    snap_credit_amount: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    snap_expected_cash: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    snap_difference: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)

    # Reversing / correction entries (locked-day corrections never mutate prior rows)
    is_reversal: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        nullable=False,
    )
    reverses_record_id: Mapped[int | None] = mapped_column(
        ForeignKey("staff_daily_records.id", ondelete="SET NULL"),
        nullable=True,
    )
    reversal_reason: Mapped[str | None] = mapped_column(
        String(300),
        nullable=True,
    )
    created_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )

    employee = relationship("Employee")
    received_by_user = relationship("User", foreign_keys=[received_by_user_id])
    reviewed_by_user = relationship("User", foreign_keys=[reviewed_by_user_id])
    created_by_user = relationship("User", foreign_keys=[created_by_user_id])
    shortage_ledger_entry = relationship("StaffLedgerEntry", foreign_keys=[shortage_ledger_entry_id])
