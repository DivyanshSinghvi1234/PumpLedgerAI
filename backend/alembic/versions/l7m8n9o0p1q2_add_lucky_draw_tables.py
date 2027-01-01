"""add lucky draw tables

Revision ID: l7m8n9o0p1q2
Revises: k6l7m8n9o0p1
Create Date: 2026-12-24 19:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "l7m8n9o0p1q2"
down_revision: Union[str, Sequence[str], None] = "k6l7m8n9o0p1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "draw_campaigns",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("uuid", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("pump_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("slug", sa.String(length=80), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="active"),
        sa.Column("start_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("entry_cutoff_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("draw_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("drawn_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("petrol_per_coupon", sa.Numeric(10, 2), nullable=False, server_default="200.00"),
        sa.Column("diesel_per_coupon", sa.Numeric(10, 2), nullable=False, server_default="1000.00"),
        sa.Column("petrol_rate_per_litre", sa.Numeric(10, 2), nullable=False, server_default="100.00"),
        sa.Column("diesel_rate_per_litre", sa.Numeric(10, 2), nullable=False, server_default="90.00"),
        sa.Column("daily_fill_cap_per_phone", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("next_coupon_no", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("whatsapp_channel_url", sa.String(length=500), nullable=True),
        sa.Column("rules_text", sa.Text(), nullable=True),
        sa.Column("pool_hash", sa.String(length=64), nullable=True),
        sa.ForeignKeyConstraint(["pump_id"], ["pumps.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("uuid"),
        sa.UniqueConstraint("slug"),
    )
    op.create_index("ix_draw_campaigns_pump_id", "draw_campaigns", ["pump_id"])
    op.create_index("ix_draw_campaigns_slug", "draw_campaigns", ["slug"])

    op.create_table(
        "draw_entries",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("uuid", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("pump_id", sa.Integer(), nullable=False),
        sa.Column("campaign_id", sa.Integer(), nullable=False),
        sa.Column("phone", sa.String(length=15), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=True),
        sa.Column("vehicle_no", sa.String(length=20), nullable=True),
        sa.Column("fuel_type", sa.String(length=16), nullable=False),
        sa.Column("litres", sa.Numeric(10, 3), nullable=True),
        sa.Column("rate_per_litre", sa.Numeric(10, 2), nullable=True),
        sa.Column("amount", sa.Numeric(12, 2), nullable=False),
        sa.Column("coupon_count", sa.Integer(), nullable=False),
        sa.Column("start_no", sa.Integer(), nullable=False),
        sa.Column("end_no", sa.Integer(), nullable=False),
        sa.Column("entered_by_user_id", sa.Integer(), nullable=True),
        sa.Column("entered_by_name", sa.String(length=100), nullable=True),
        sa.Column("voided", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("void_reason", sa.String(length=255), nullable=True),
        sa.ForeignKeyConstraint(["pump_id"], ["pumps.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["campaign_id"], ["draw_campaigns.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["entered_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("uuid"),
    )
    op.create_index("ix_draw_entries_pump_id", "draw_entries", ["pump_id"])
    op.create_index("ix_draw_entries_campaign_id", "draw_entries", ["campaign_id"])
    op.create_index("ix_draw_entries_phone", "draw_entries", ["phone"])

    op.create_table(
        "draw_prizes",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("uuid", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("pump_id", sa.Integer(), nullable=False),
        sa.Column("campaign_id", sa.Integer(), nullable=False),
        sa.Column("rank", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column("value", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
        sa.Column("draw_order", sa.Integer(), nullable=False, server_default="1"),
        sa.ForeignKeyConstraint(["pump_id"], ["pumps.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["campaign_id"], ["draw_campaigns.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("uuid"),
    )
    op.create_index("ix_draw_prizes_pump_id", "draw_prizes", ["pump_id"])
    op.create_index("ix_draw_prizes_campaign_id", "draw_prizes", ["campaign_id"])

    op.create_table(
        "draw_winners",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("uuid", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("pump_id", sa.Integer(), nullable=False),
        sa.Column("campaign_id", sa.Integer(), nullable=False),
        sa.Column("prize_id", sa.Integer(), nullable=False),
        sa.Column("phone", sa.String(length=15), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=True),
        sa.Column("winning_coupon_no", sa.Integer(), nullable=False),
        sa.Column("claim_status", sa.String(length=20), nullable=False, server_default="pending"),
        sa.Column("claim_notes", sa.String(length=255), nullable=True),
        sa.Column("photo_url", sa.String(length=1000), nullable=True),
        sa.Column("drawn_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("claimed_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["pump_id"], ["pumps.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["campaign_id"], ["draw_campaigns.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["prize_id"], ["draw_prizes.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("uuid"),
        sa.UniqueConstraint("campaign_id", "phone", name="uq_draw_winner_campaign_phone"),
        sa.UniqueConstraint("prize_id", name="uq_draw_winner_prize"),
    )
    op.create_index("ix_draw_winners_pump_id", "draw_winners", ["pump_id"])
    op.create_index("ix_draw_winners_campaign_id", "draw_winners", ["campaign_id"])
    op.create_index("ix_draw_winners_phone", "draw_winners", ["phone"])

    op.create_table(
        "draw_excluded_phones",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("uuid", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("pump_id", sa.Integer(), nullable=False),
        sa.Column("campaign_id", sa.Integer(), nullable=False),
        sa.Column("phone", sa.String(length=15), nullable=False),
        sa.Column("label", sa.String(length=100), nullable=True),
        sa.ForeignKeyConstraint(["pump_id"], ["pumps.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["campaign_id"], ["draw_campaigns.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("uuid"),
        sa.UniqueConstraint("campaign_id", "phone", name="uq_draw_excluded_campaign_phone"),
    )
    op.create_index("ix_draw_excluded_phones_pump_id", "draw_excluded_phones", ["pump_id"])
    op.create_index("ix_draw_excluded_phones_campaign_id", "draw_excluded_phones", ["campaign_id"])
    op.create_index("ix_draw_excluded_phones_phone", "draw_excluded_phones", ["phone"])


def downgrade() -> None:
    op.drop_table("draw_excluded_phones")
    op.drop_table("draw_winners")
    op.drop_table("draw_prizes")
    op.drop_table("draw_entries")
    op.drop_table("draw_campaigns")
