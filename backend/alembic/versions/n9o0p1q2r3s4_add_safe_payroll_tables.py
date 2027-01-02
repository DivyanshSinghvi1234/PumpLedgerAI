"""add safe payroll tables, salary history, adjustments, payments, and ledger metadata

Revision ID: n9o0p1q2r3s4
Revises: m8n9o0p1q2r3
Create Date: 2027-01-02 18:00:00.000000
"""
from __future__ import annotations

import calendar
import re
import uuid
from datetime import date, timedelta
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy import inspect, text


revision: str = "n9o0p1q2r3s4"
down_revision: Union[str, Sequence[str], None] = "m8n9o0p1q2r3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_MONTH_RE = re.compile(r"\((\d{4}-\d{2})\)")


def _has_column(insp, table: str, column: str) -> bool:
    return any(c["name"] == column for c in insp.get_columns(table))


def _due_date_for_month(billing_month: str) -> date:
    y_str, m_str = billing_month.split("-")
    y, m = int(y_str), int(m_str)
    if m == 12:
        return date(y + 1, 1, 7)
    return date(y, m + 1, 7)


def _month_end(billing_month: str) -> date:
    y_str, m_str = billing_month.split("-")
    y, m = int(y_str), int(m_str)
    return date(y, m, calendar.monthrange(y, m)[1])


def upgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)
    tables = set(insp.get_table_names())

    # 1. employees.joined_date
    if "employees" in tables and not _has_column(insp, "employees", "joined_date"):
        op.add_column("employees", sa.Column("joined_date", sa.Date(), nullable=True))

    # 2. staff_ledger_entries extra metadata (batch mode keeps SQLite + Postgres compatible)
    if "staff_ledger_entries" in tables:
        missing_cols = [
            col
            for col_name, col in [
                ("payment_mode", sa.Column("payment_mode", sa.String(20), nullable=True)),
                ("reference_number", sa.Column("reference_number", sa.String(100), nullable=True)),
                ("created_by_user_id", sa.Column("created_by_user_id", sa.Integer(), nullable=True)),
                ("is_reversal", sa.Column("is_reversal", sa.Boolean(), nullable=False, server_default=sa.false())),
                ("reverses_entry_id", sa.Column("reverses_entry_id", sa.Integer(), nullable=True)),
                ("reversal_reason", sa.Column("reversal_reason", sa.String(300), nullable=True)),
            ]
            if not _has_column(insp, "staff_ledger_entries", col_name)
        ]
        if missing_cols:
            with op.batch_alter_table("staff_ledger_entries") as batch:
                for col in missing_cols:
                    batch.add_column(col)

    # 3. employee_salary_history
    if "employee_salary_history" not in tables:
        op.create_table(
            "employee_salary_history",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("uuid", sa.String(36), nullable=False, unique=True),
            sa.Column("pump_id", sa.Integer(), sa.ForeignKey("pumps.id", ondelete="CASCADE"), nullable=False),
            sa.Column("employee_id", sa.Integer(), sa.ForeignKey("employees.id", ondelete="CASCADE"), nullable=False),
            sa.Column("effective_from", sa.Date(), nullable=False),
            sa.Column("base_salary", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("commission_rate_per_liter", sa.Numeric(10, 4), nullable=False, server_default="0.0000"),
            sa.Column("note", sa.String(300), nullable=True),
            sa.Column("created_by_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        )
        op.create_index("ix_emp_salary_hist_emp", "employee_salary_history", ["employee_id"])
        op.create_index("ix_emp_salary_hist_eff", "employee_salary_history", ["effective_from"])
        op.create_index("ix_emp_salary_hist_pump", "employee_salary_history", ["pump_id"])

    # 4. payroll_adjustments
    if "payroll_adjustments" not in tables:
        op.create_table(
            "payroll_adjustments",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("uuid", sa.String(36), nullable=False, unique=True),
            sa.Column("pump_id", sa.Integer(), sa.ForeignKey("pumps.id", ondelete="CASCADE"), nullable=False),
            sa.Column("employee_id", sa.Integer(), sa.ForeignKey("employees.id", ondelete="CASCADE"), nullable=False),
            sa.Column("billing_month", sa.String(7), nullable=False),
            sa.Column("adjustment_date", sa.Date(), nullable=False),
            sa.Column("kind", sa.String(16), nullable=False),
            sa.Column("reason_code", sa.String(30), nullable=False),
            sa.Column("amount", sa.Numeric(12, 2), nullable=False),
            sa.Column("note", sa.String(300), nullable=False),
            sa.Column("legal_flag", sa.String(400), nullable=True),
            sa.Column("absence_overlap_confirmed", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("ledger_entry_id", sa.Integer(), sa.ForeignKey("staff_ledger_entries.id", ondelete="SET NULL"), nullable=True),
            sa.Column("created_by_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
            sa.Column("is_reversal", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("reverses_adjustment_id", sa.Integer(), sa.ForeignKey("payroll_adjustments.id", ondelete="SET NULL"), nullable=True),
            sa.Column("reversal_reason", sa.String(300), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        )
        op.create_index("ix_payroll_adj_emp_month", "payroll_adjustments", ["employee_id", "billing_month"])
        op.create_index("ix_payroll_adj_pump", "payroll_adjustments", ["pump_id"])

    # 5. payroll_slips
    if "payroll_slips" not in tables:
        op.create_table(
            "payroll_slips",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("uuid", sa.String(36), nullable=False, unique=True),
            sa.Column("pump_id", sa.Integer(), sa.ForeignKey("pumps.id", ondelete="CASCADE"), nullable=False),
            sa.Column("employee_id", sa.Integer(), sa.ForeignKey("employees.id", ondelete="CASCADE"), nullable=False),
            sa.Column("billing_month", sa.String(7), nullable=False),
            sa.Column("status", sa.String(20), nullable=False, server_default="UNPAID"),
            sa.Column("base_salary_snapshot", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("commission_rate_snapshot", sa.Numeric(10, 4), nullable=False, server_default="0.0000"),
            sa.Column("days_in_month", sa.Integer(), nullable=False, server_default="30"),
            sa.Column("days_worked", sa.Numeric(6, 2), nullable=False, server_default="0.00"),
            sa.Column("unmarked_days", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("prorated_base", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("commission_earned", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("additions", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("gross_payable", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("advance_open_at_snapshot", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("advance_recovered", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("shortage_deduction", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("other_deductions", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("deduction_cap_50", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("applied_deductions", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("carried_forward_deduction", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("net_payable", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("paid_amount", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("remaining_amount", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("due_date", sa.Date(), nullable=False),
            sa.Column("is_final_settlement", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("needs_review_reason", sa.Text(), nullable=True),
            sa.Column("legacy_income_id", sa.Integer(), sa.ForeignKey("incomes.id", ondelete="SET NULL"), nullable=True),
            sa.Column("compliance_flags_json", sa.Text(), nullable=True),
            sa.Column("snapshot_locked_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.UniqueConstraint("pump_id", "employee_id", "billing_month", name="uq_payroll_slip_pump_emp_month"),
        )
        op.create_index("ix_payroll_slips_emp_month", "payroll_slips", ["employee_id", "billing_month"])
        op.create_index("ix_payroll_slips_pump", "payroll_slips", ["pump_id"])

    # 6. salary_payments
    if "salary_payments" not in tables:
        op.create_table(
            "salary_payments",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("uuid", sa.String(36), nullable=False, unique=True),
            sa.Column("pump_id", sa.Integer(), sa.ForeignKey("pumps.id", ondelete="CASCADE"), nullable=False),
            sa.Column("payroll_slip_id", sa.Integer(), sa.ForeignKey("payroll_slips.id", ondelete="RESTRICT"), nullable=False),
            sa.Column("employee_id", sa.Integer(), sa.ForeignKey("employees.id", ondelete="RESTRICT"), nullable=False),
            sa.Column("billing_month", sa.String(7), nullable=False),
            sa.Column("amount", sa.Numeric(12, 2), nullable=False),
            sa.Column("payment_date", sa.Date(), nullable=False),
            sa.Column("payment_mode", sa.String(20), nullable=False, server_default="CASH"),
            sa.Column("bank_account_id", sa.Integer(), sa.ForeignKey("bank_accounts.id", ondelete="SET NULL"), nullable=True),
            sa.Column("reference_number", sa.String(100), nullable=True),
            sa.Column("remarks", sa.String(300), nullable=True),
            sa.Column("idempotency_key", sa.String(100), nullable=True),
            sa.Column("advance_recovered_in_this_payment", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("shortage_recovered_in_this_payment", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("income_id", sa.Integer(), sa.ForeignKey("incomes.id", ondelete="SET NULL"), nullable=True),
            sa.Column("bank_transaction_id", sa.Integer(), sa.ForeignKey("bank_transactions.id", ondelete="SET NULL"), nullable=True),
            sa.Column("ledger_entry_id", sa.Integer(), sa.ForeignKey("staff_ledger_entries.id", ondelete="SET NULL"), nullable=True),
            sa.Column("shortage_ledger_entry_id", sa.Integer(), sa.ForeignKey("staff_ledger_entries.id", ondelete="SET NULL"), nullable=True),
            sa.Column("created_by_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
            sa.Column("is_reversal", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("reverses_payment_id", sa.Integer(), sa.ForeignKey("salary_payments.id", ondelete="RESTRICT"), nullable=True),
            sa.Column("reversal_reason", sa.String(300), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.UniqueConstraint("pump_id", "idempotency_key", name="uq_salary_payment_pump_idempotency"),
        )
        op.create_index("ix_salary_payments_emp", "salary_payments", ["employee_id"])
        op.create_index("ix_salary_payments_slip", "salary_payments", ["payroll_slip_id"])
        op.create_index("ix_salary_payments_pump", "salary_payments", ["pump_id"])

    # 7. Map existing LEAVE attendance rows -> PAID_LEAVE (preserves current 1.0 paid day behavior)
    if "employee_attendance" in tables:
        bind.execute(text("UPDATE employee_attendance SET status = 'PAID_LEAVE' WHERE status = 'LEAVE'"))

    # 8. Seed employee_salary_history for existing staff with salary or commission set
    if "employees" in tables:
        emps = bind.execute(
            text("SELECT id, pump_id, base_salary, commission_rate_per_liter, joined_date, created_at FROM employees")
        ).fetchall()
        for emp_id, pump_id, base_sal, comm_rate, joined_date, created_at in emps:
            if (base_sal or 0) > 0 or (comm_rate or 0) > 0:
                exists = bind.execute(
                    text("SELECT 1 FROM employee_salary_history WHERE employee_id = :eid LIMIT 1"),
                    {"eid": emp_id},
                ).scalar()
                if not exists:
                    eff = joined_date
                    if eff is None and created_at is not None:
                        eff = created_at.date() if hasattr(created_at, "date") else date.fromisoformat(str(created_at)[:10])
                    if eff is None:
                        eff = date.today()
                    bind.execute(
                        text(
                            "INSERT INTO employee_salary_history "
                            "(uuid, pump_id, employee_id, effective_from, base_salary, commission_rate_per_liter, note) "
                            "VALUES (:u, :pid, :eid, :eff, :base, :comm, :note)"
                        ),
                        {
                            "u": str(uuid.uuid4()),
                            "pid": pump_id,
                            "eid": emp_id,
                            "eff": eff,
                            "base": base_sal or 0,
                            "comm": comm_rate or 0,
                            "note": "Migrated initial salary",
                        },
                    )

    # 9. Flag legacy Salary income rows as NEEDS_REVIEW (never silently mark UNPAID or guess PAID!)
    if "incomes" in tables and "employees" in tables:
        legacy_rows = bind.execute(
            text(
                "SELECT id, pump_id, income_date, amount, description, employee_id "
                "FROM incomes WHERE is_active = :active AND lower(coalesce(category, '')) = 'salary'"
            ),
            {"active": True},
        ).fetchall()
        all_emps = bind.execute(text("SELECT id, pump_id, full_name FROM employees")).fetchall()
        emps_by_pump: dict[int, list[tuple[int, str]]] = {}
        for eid, pid, fname in all_emps:
            emps_by_pump.setdefault(pid, []).append((eid, fname or ""))

        for inc_id, pid, inc_date, inc_amt, desc, emp_id in legacy_rows:
            desc_str = desc or ""
            m = _MONTH_RE.search(desc_str)
            billing_month = m.group(1) if m else (str(inc_date)[:7] if inc_date else date.today().strftime("%Y-%m"))
            matches: list[tuple[int, str]] = []
            if emp_id:
                matches = [(eid, fn) for eid, fn in emps_by_pump.get(pid, []) if eid == emp_id]
            else:
                desc_low = desc_str.lower()
                for eid, fn in emps_by_pump.get(pid, []):
                    fn_clean = fn.strip().lower()
                    if fn_clean and fn_clean in desc_low:
                        matches.append((eid, fn))
            for eid, fn in matches:
                exists = bind.execute(
                    text(
                        "SELECT 1 FROM payroll_slips "
                        "WHERE pump_id = :pid AND employee_id = :eid AND billing_month = :bm LIMIT 1"
                    ),
                    {"pid": pid, "eid": eid, "bm": billing_month},
                ).scalar()
                if exists:
                    continue
                reason = (
                    f'Legacy Salary expense #{inc_id} ({inc_date}, ₹{inc_amt}) matches "{desc_str}". '
                    f"Please confirm which month and employee it belongs to before paying."
                )
                bind.execute(
                    text(
                        "INSERT INTO payroll_slips "
                        "(uuid, pump_id, employee_id, billing_month, status, "
                        "base_salary_snapshot, commission_rate_snapshot, days_in_month, "
                        "days_worked, unmarked_days, prorated_base, commission_earned, "
                        "additions, gross_payable, advance_open_at_snapshot, advance_recovered, "
                        "shortage_deduction, other_deductions, deduction_cap_50, applied_deductions, "
                        "carried_forward_deduction, net_payable, paid_amount, remaining_amount, "
                        "due_date, is_final_settlement, needs_review_reason, legacy_income_id) "
                        "VALUES (:u, :pid, :eid, :bm, 'NEEDS_REVIEW', "
                        "0, 0, :dim, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, "
                        ":due, :is_final, :reason, :inc_id)"
                    ),
                    {
                        "u": str(uuid.uuid4()),
                        "pid": pid,
                        "eid": eid,
                        "bm": billing_month,
                        "due": _due_date_for_month(billing_month),
                        "dim": _month_end(billing_month).day,
                        "is_final": False,
                        "reason": reason,
                        "inc_id": inc_id,
                    },
                )


def downgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)
    tables = set(insp.get_table_names())
    for tbl in ["salary_payments", "payroll_slips", "payroll_adjustments", "employee_salary_history"]:
        if tbl in tables:
            op.drop_table(tbl)
    if "employee_attendance" in tables:
        bind.execute(text("UPDATE employee_attendance SET status = 'LEAVE' WHERE status = 'PAID_LEAVE'"))
