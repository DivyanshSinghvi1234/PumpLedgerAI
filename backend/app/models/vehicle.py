from __future__ import annotations

from sqlalchemy import ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base
from app.database.mixins import (
    ActiveMixin,
    IDMixin,
    TimestampMixin,
    UUIDMixin,
    PumpScopedMixin,
)


class Vehicle(
    Base,
    IDMixin,
    UUIDMixin,
    TimestampMixin,
    ActiveMixin,
    PumpScopedMixin,
):
    __tablename__ = "vehicles"
    __table_args__ = (
        UniqueConstraint("pump_id", "vehicle_number", name="uq_vehicle_pump_number"),
    )

    customer_id: Mapped[int] = mapped_column(
        ForeignKey("customers.id"),
        nullable=False,
        index=True,
    )

    vehicle_number: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        index=True,
    )

    # Canonical form of ``vehicle_number`` (uppercased, no spaces/hyphens/dots)
    # used to match plates typed inconsistently. See
    # ``app.common.normalization.normalize_vehicle_number``.
    normalized_number: Mapped[str | None] = mapped_column(
        String(20),
        nullable=True,
        index=True,
    )

    vehicle_type: Mapped[str | None] = mapped_column(
        String(50),
        nullable=True,
    )

    customer = relationship(
        "Customer",
        back_populates="vehicles",
    )

    vouchers = relationship(
        "Voucher",
        back_populates="vehicle",
        passive_deletes=True,
    )

