"""scope customer, vehicle, and voucher unique constraints by pump_id

Revision ID: m8n9o0p1q2r3
Revises: l7m8n9o0p1q2
Create Date: 2027-01-02 12:12:00.000000
"""
from typing import Sequence, Union

from alembic import op
from sqlalchemy import text


revision: str = "m8n9o0p1q2r3"
down_revision: Union[str, Sequence[str], None] = "l7m8n9o0p1q2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


_SPECS = [
    ("customers", {"customer_code"}, "uq_customer_pump_code", ("pump_id", "customer_code"), "ix_customers_customer_code"),
    ("customers", {"mobile"}, "uq_customer_pump_mobile", ("pump_id", "mobile"), "ix_customers_mobile"),
    ("customers", {"gst_number"}, "uq_customer_pump_gst", ("pump_id", "gst_number"), "ix_customers_gst_number"),
    ("vehicles", {"vehicle_number"}, "uq_vehicle_pump_number", ("pump_id", "vehicle_number"), "ix_vehicles_vehicle_number"),
    ("vouchers", {"invoice_number", "invoice_date"}, "uq_voucher_pump_invoice_date", ("pump_id", "invoice_number", "invoice_date"), None),
]


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        for table, old_cols, new_name, new_cols, non_unique_idx in _SPECS:
            # Drop any global UNIQUE constraint matching exactly old_cols
            cons = bind.execute(
                text("""
                    SELECT c.conname, array_agg(a.attname ORDER BY a.attname) AS cols
                    FROM pg_constraint c
                    JOIN pg_class t ON t.oid = c.conrelid
                    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
                    WHERE t.relname = :tbl AND c.contype = 'u'
                    GROUP BY c.conname
                """),
                {"tbl": table},
            ).fetchall()
            for cname, cols in cons:
                if set(cols) == old_cols:
                    bind.execute(text(f'ALTER TABLE {table} DROP CONSTRAINT IF EXISTS "{cname}"'))

            # Drop any standalone UNIQUE index matching exactly old_cols
            idxs = bind.execute(
                text("""
                    SELECT i.relname, array_agg(a.attname ORDER BY a.attname) AS cols
                    FROM pg_index ix
                    JOIN pg_class t ON t.oid = ix.indrelid
                    JOIN pg_class i ON i.oid = ix.indexrelid
                    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(ix.indkey)
                    WHERE t.relname = :tbl AND ix.indisunique AND NOT ix.indisprimary
                    GROUP BY i.relname
                """),
                {"tbl": table},
            ).fetchall()
            for idxname, cols in idxs:
                if set(cols) == old_cols:
                    bind.execute(text(f'DROP INDEX IF EXISTS "{idxname}"'))

            if non_unique_idx:
                col_expr = ", ".join(old_cols)
                bind.execute(text(f'CREATE INDEX IF NOT EXISTS "{non_unique_idx}" ON {table} ({col_expr})'))

            exists = bind.execute(
                text("""
                    SELECT 1 FROM pg_constraint c
                    JOIN pg_class t ON t.oid = c.conrelid
                    WHERE t.relname = :tbl AND c.conname = :cname
                """),
                {"tbl": table, "cname": new_name},
            ).scalar()
            if not exists:
                cols_sql = ", ".join(new_cols)
                bind.execute(text(f'ALTER TABLE {table} ADD CONSTRAINT "{new_name}" UNIQUE ({cols_sql})'))
    else:
        # SQLite fallback using batch mode
        with op.batch_alter_table("customers") as batch:
            batch.drop_index("ix_customers_customer_code")
            batch.drop_index("ix_customers_mobile")
            batch.drop_index("ix_customers_gst_number")
            batch.create_index("ix_customers_customer_code", ["customer_code"], unique=False)
            batch.create_index("ix_customers_mobile", ["mobile"], unique=False)
            batch.create_index("ix_customers_gst_number", ["gst_number"], unique=False)
            batch.create_unique_constraint("uq_customer_pump_code", ["pump_id", "customer_code"])
            batch.create_unique_constraint("uq_customer_pump_mobile", ["pump_id", "mobile"])
            batch.create_unique_constraint("uq_customer_pump_gst", ["pump_id", "gst_number"])
        with op.batch_alter_table("vehicles") as batch:
            batch.drop_index("ix_vehicles_vehicle_number")
            batch.create_index("ix_vehicles_vehicle_number", ["vehicle_number"], unique=False)
            batch.create_unique_constraint("uq_vehicle_pump_number", ["pump_id", "vehicle_number"])
        with op.batch_alter_table("vouchers") as batch:
            batch.drop_constraint("uq_invoice_number_date", type_="unique")
            batch.create_unique_constraint("uq_voucher_pump_invoice_date", ["pump_id", "invoice_number", "invoice_date"])


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        for table, _, new_name, _, _ in _SPECS:
            bind.execute(text(f'ALTER TABLE {table} DROP CONSTRAINT IF EXISTS "{new_name}"'))
        bind.execute(text('ALTER TABLE vouchers ADD CONSTRAINT "uq_invoice_number_date" UNIQUE (invoice_number, invoice_date)'))
    else:
        with op.batch_alter_table("vouchers") as batch:
            batch.drop_constraint("uq_voucher_pump_invoice_date", type_="unique")
            batch.create_unique_constraint("uq_invoice_number_date", ["invoice_number", "invoice_date"])
        with op.batch_alter_table("vehicles") as batch:
            batch.drop_constraint("uq_vehicle_pump_number", type_="unique")
        with op.batch_alter_table("customers") as batch:
            batch.drop_constraint("uq_customer_pump_code", type_="unique")
            batch.drop_constraint("uq_customer_pump_mobile", type_="unique")
            batch.drop_constraint("uq_customer_pump_gst", type_="unique")
