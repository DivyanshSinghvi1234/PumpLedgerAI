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
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base
from app.database.mixins import (
    ActiveMixin,
    IDMixin,
    PumpScopedMixin,
    TimestampMixin,
    UUIDMixin,
)


class MorningDensityLog(
    Base,
    IDMixin,
    UUIDMixin,
    TimestampMixin,
    ActiveMixin,
    PumpScopedMixin,
):
    """MDG 2024 daily morning density, temperature, product dip, and water dip record."""

    __tablename__ = "morning_density_logs"

    __table_args__ = (
        UniqueConstraint("pump_id", "tank_id", "check_date", name="uq_morning_density_pump_tank_date"),
    )

    check_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    tank_id: Mapped[int] = mapped_column(
        ForeignKey("fuel_tanks.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    recorded_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    recorded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    density_at_15c: Mapped[Decimal] = mapped_column(Numeric(7, 2), nullable=False)
    observed_density: Mapped[Decimal | None] = mapped_column(Numeric(7, 2), nullable=True)
    temperature_c: Mapped[Decimal | None] = mapped_column(Numeric(5, 2), nullable=True)
    product_dip_cm: Mapped[Decimal | None] = mapped_column(Numeric(7, 2), nullable=True)
    product_dip_liters: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    water_dip_mm: Mapped[Decimal] = mapped_column(Numeric(6, 2), default=Decimal("0.00"), nullable=False)
    is_before_10am: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    remarks: Mapped[str | None] = mapped_column(Text, nullable=True)


class NozzleDeliveryCheck(
    Base,
    IDMixin,
    UUIDMixin,
    TimestampMixin,
    ActiveMixin,
    PumpScopedMixin,
):
    """MDG 2024 daily 5-litre measure delivery check and W&M seal check per nozzle."""

    __tablename__ = "nozzle_delivery_checks"

    __table_args__ = (
        UniqueConstraint("pump_id", "nozzle_id", "check_date", name="uq_nozzle_check_pump_nozzle_date"),
    )

    check_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    nozzle_id: Mapped[int] = mapped_column(
        ForeignKey("nozzles.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    recorded_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    measure_ml_diff: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    wm_seal_status: Mapped[str] = mapped_column(String(20), nullable=False, default="INTACT")
    action_required: Mapped[str] = mapped_column(String(30), nullable=False, default="OK")
    remarks: Mapped[str | None] = mapped_column(Text, nullable=True)
