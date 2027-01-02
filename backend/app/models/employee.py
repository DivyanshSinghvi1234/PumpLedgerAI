from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from sqlalchemy import JSON, Boolean, Date, DateTime, ForeignKey, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base
from app.database.mixins import (
    IDMixin,
    TimestampMixin,
    UUIDMixin,
    PumpScopedMixin,
)


class Employee(
    Base,
    IDMixin,
    UUIDMixin,
    TimestampMixin,
    PumpScopedMixin,
):
    __tablename__ = "employees"

    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    full_name: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
    )

    phone: Mapped[str | None] = mapped_column(
        String(20),
        nullable=True,
    )

    email: Mapped[str | None] = mapped_column(
        String(100),
        nullable=True,
    )

    role: Mapped[str] = mapped_column(
        String(50),
        nullable=False,
        default="OPERATOR",
    )

    base_salary: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        default=Decimal("0.00"),
        nullable=False,
    )

    commission_rate_per_liter: Mapped[Decimal] = mapped_column(
        Numeric(10, 4),
        default=Decimal("0.0000"),
        nullable=False,
    )

    is_active: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        nullable=False,
    )

    joined_date: Mapped[date | None] = mapped_column(
        Date,
        nullable=True,
    )

    left_date: Mapped[date | None] = mapped_column(
        Date,
        nullable=True,
    )

    # resigned | terminated | other
    left_reason: Mapped[str | None] = mapped_column(
        String(20),
        nullable=True,
    )

    left_note: Mapped[str | None] = mapped_column(
        String(500),
        nullable=True,
    )

    reactivated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    reactivated_reason: Mapped[str | None] = mapped_column(
        String(300),
        nullable=True,
    )

    upi_account_id: Mapped[int | None] = mapped_column(
        ForeignKey("upi_accounts.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    assigned_nozzle_uuids: Mapped[list[str] | None] = mapped_column(
        JSON,
        nullable=True,
    )

    user = relationship("User")
    upi_account = relationship("UpiAccount")
