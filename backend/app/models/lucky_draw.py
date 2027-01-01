from __future__ import annotations

from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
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


class DrawCampaign(Base, IDMixin, UUIDMixin, TimestampMixin, PumpScopedMixin):
    __tablename__ = "draw_campaigns"

    name: Mapped[str] = mapped_column(String(120), nullable=False)
    slug: Mapped[str] = mapped_column(String(80), unique=True, nullable=False, index=True)
    # "active" | "frozen" | "completed"
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")

    start_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    entry_cutoff_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    draw_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    drawn_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    petrol_per_coupon: Mapped[Decimal] = mapped_column(
        Numeric(10, 2), nullable=False, default=Decimal("200.00")
    )
    diesel_per_coupon: Mapped[Decimal] = mapped_column(
        Numeric(10, 2), nullable=False, default=Decimal("1000.00")
    )
    petrol_rate_per_litre: Mapped[Decimal] = mapped_column(
        Numeric(10, 2), nullable=False, default=Decimal("100.00")
    )
    diesel_rate_per_litre: Mapped[Decimal] = mapped_column(
        Numeric(10, 2), nullable=False, default=Decimal("90.00")
    )
    daily_fill_cap_per_phone: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    next_coupon_no: Mapped[int] = mapped_column(Integer, nullable=False, default=1)

    whatsapp_channel_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    rules_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    pool_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)

    entries: Mapped[list["DrawEntry"]] = relationship(
        back_populates="campaign", cascade="all, delete-orphan"
    )
    prizes: Mapped[list["DrawPrize"]] = relationship(
        back_populates="campaign", cascade="all, delete-orphan"
    )
    winners: Mapped[list["DrawWinner"]] = relationship(
        back_populates="campaign", cascade="all, delete-orphan"
    )
    exclusions: Mapped[list["DrawExcludedPhone"]] = relationship(
        back_populates="campaign", cascade="all, delete-orphan"
    )


class DrawEntry(Base, IDMixin, UUIDMixin, TimestampMixin, PumpScopedMixin):
    __tablename__ = "draw_entries"

    campaign_id: Mapped[int] = mapped_column(
        ForeignKey("draw_campaigns.id", ondelete="CASCADE"), nullable=False, index=True
    )
    phone: Mapped[str] = mapped_column(String(15), nullable=False, index=True)
    name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    vehicle_no: Mapped[str | None] = mapped_column(String(20), nullable=True)
    # "PETROL" | "DIESEL"
    fuel_type: Mapped[str] = mapped_column(String(16), nullable=False)
    litres: Mapped[Decimal | None] = mapped_column(Numeric(10, 3), nullable=True)
    rate_per_litre: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    coupon_count: Mapped[int] = mapped_column(Integer, nullable=False)
    start_no: Mapped[int] = mapped_column(Integer, nullable=False)
    end_no: Mapped[int] = mapped_column(Integer, nullable=False)

    entered_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    entered_by_name: Mapped[str | None] = mapped_column(String(100), nullable=True)

    voided: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    void_reason: Mapped[str | None] = mapped_column(String(255), nullable=True)

    campaign: Mapped["DrawCampaign"] = relationship(back_populates="entries")


class DrawPrize(Base, IDMixin, UUIDMixin, TimestampMixin, PumpScopedMixin):
    __tablename__ = "draw_prizes"

    campaign_id: Mapped[int] = mapped_column(
        ForeignKey("draw_campaigns.id", ondelete="CASCADE"), nullable=False, index=True
    )
    rank: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    value: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    draw_order: Mapped[int] = mapped_column(Integer, nullable=False, default=1)

    campaign: Mapped["DrawCampaign"] = relationship(back_populates="prizes")


class DrawWinner(Base, IDMixin, UUIDMixin, TimestampMixin, PumpScopedMixin):
    __tablename__ = "draw_winners"
    __table_args__ = (
        UniqueConstraint("campaign_id", "phone", name="uq_draw_winner_campaign_phone"),
        UniqueConstraint("prize_id", name="uq_draw_winner_prize"),
    )

    campaign_id: Mapped[int] = mapped_column(
        ForeignKey("draw_campaigns.id", ondelete="CASCADE"), nullable=False, index=True
    )
    prize_id: Mapped[int] = mapped_column(
        ForeignKey("draw_prizes.id", ondelete="CASCADE"), nullable=False
    )
    phone: Mapped[str] = mapped_column(String(15), nullable=False, index=True)
    name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    winning_coupon_no: Mapped[int] = mapped_column(Integer, nullable=False)
    # "pending" | "verified" | "claimed"
    claim_status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    claim_notes: Mapped[str | None] = mapped_column(String(255), nullable=True)
    photo_url: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    drawn_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    claimed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    campaign: Mapped["DrawCampaign"] = relationship(back_populates="winners")
    prize: Mapped["DrawPrize"] = relationship()


class DrawExcludedPhone(Base, IDMixin, UUIDMixin, TimestampMixin, PumpScopedMixin):
    __tablename__ = "draw_excluded_phones"
    __table_args__ = (
        UniqueConstraint("campaign_id", "phone", name="uq_draw_excluded_campaign_phone"),
    )

    campaign_id: Mapped[int] = mapped_column(
        ForeignKey("draw_campaigns.id", ondelete="CASCADE"), nullable=False, index=True
    )
    phone: Mapped[str] = mapped_column(String(15), nullable=False, index=True)
    label: Mapped[str | None] = mapped_column(String(100), nullable=True)

    campaign: Mapped["DrawCampaign"] = relationship(back_populates="exclusions")
