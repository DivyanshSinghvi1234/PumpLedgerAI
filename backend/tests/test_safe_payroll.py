"""Tests for safe atomic payroll: idempotency, part/full pay, reversal, 50% cap,
mid-month joiner/leaver, ₹0 salary, role checks, NEEDS_REVIEW, cross-pump scoping,
attendance rules, and opt-in PostgreSQL concurrency race test."""

from __future__ import annotations

import os
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from decimal import Decimal

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from app.core.enums import UserRole
from app.database.base import Base
from app.database.scoping import active_pump_id
from app.models.bank_account import BankAccount, BankTransaction
from app.models.day_closing import DayClosing
from app.models.employee import Employee
from app.models.employee_attendance import EmployeeAttendance
from app.models.income import Income
from app.models.payroll import EmployeeSalaryHistory, PayrollSlip, SalaryPayment
from app.models.pump import Pump
from app.models.staff_ledger_entry import StaffLedgerEntry
from app.models.user import User
from app.schemas.employee import EmployeeUpdate
from app.schemas.payroll import (
    BulkSalaryItem,
    BulkSalaryRequest,
    PayrollAdjustmentCreate,
    ResolveNeedsReviewRequest,
    ReversePaymentRequest,
    SafePayrollPayRequest,
    SalaryHistoryCreate,
)
from app.services.employee_service import EmployeeService
from app.services.payroll_service import (
    PayrollConflictError,
    PayrollPermissionError,
    PayrollService,
    add_working_days,
    default_billing_month,
)
from app.services.staff_ledger_service import StaffLedgerService


def _mk_pump(db, name=None, code=None):
    import uuid
    tag = uuid.uuid4().hex[:6].upper()
    p = Pump(name=name or f"Test Pump {tag}", code=code or f"TP-{tag}", address="NH-48")
    db.add(p)
    db.flush()
    return p


def _mk_user(db, username=None, role=UserRole.ADMIN, full_name="Owner User"):
    import uuid
    u = User(
        username=username or f"usr_{uuid.uuid4().hex[:6]}",
        full_name=full_name,
        password_hash="x",
        role=role,
        is_active=True,
    )
    db.add(u)
    db.flush()
    return u


def _mk_emp(
    db,
    pump_id: int,
    name="Ramesh",
    role="OPERATOR",
    salary=Decimal("10000.00"),
    joined_date=date(2026, 1, 1),
    left_date=None,
    user_id=None,
):
    e = Employee(
        pump_id=pump_id,
        full_name=name,
        role=role,
        base_salary=salary,
        commission_rate_per_liter=Decimal("0.0000"),
        joined_date=joined_date,
        left_date=left_date,
        is_active=left_date is None,
        user_id=user_id,
    )
    db.add(e)
    db.flush()
    if salary > 0:
        db.add(
            EmployeeSalaryHistory(
                pump_id=pump_id,
                employee_id=e.id,
                effective_from=joined_date or date(2026, 1, 1),
                base_salary=salary,
                commission_rate_per_liter=Decimal("0.0000"),
                note="Initial",
            )
        )
    db.commit()
    db.refresh(e)
    return e


def _mk_bank(db, pump_id: int, balance=Decimal("50000.00")):
    ba = BankAccount(
        pump_id=pump_id,
        account_name="SBI Current",
        bank_name="SBI",
        opening_balance=balance,
        current_balance=balance,
    )
    db.add(ba)
    db.commit()
    db.refresh(ba)
    return ba


def test_default_billing_month_is_last_completed():
    assert default_billing_month(date(2027, 1, 2)) == "2026-12"
    assert default_billing_month(date(2026, 3, 15)) == "2026-02"


def test_double_click_idempotency_and_bank_update(db_session):
    pump = _mk_pump(db_session)
    owner = _mk_user(db_session)
    token = active_pump_id.set(pump.id)
    try:
        emp = _mk_emp(db_session, pump.id, name="Ramesh", salary=Decimal("10000.00"))
        ba = _mk_bank(db_session, pump.id, Decimal("50000.00"))
        svc = PayrollService()

        req = SafePayrollPayRequest(
            billing_month="2026-12",
            amount=Decimal("10000.00"),
            payment_date=date(2027, 1, 2),
            payment_mode="BANK",
            bank_account_uuid=ba.uuid,
            reference_number="UTR-1",
            idempotency_key="idem-ramesh-2026-12-1",
        )
        r1 = svc.pay_salary_atomic(db_session, emp.uuid, req, actor=owner)
        r2 = svc.pay_salary_atomic(db_session, emp.uuid, req, actor=owner)

        assert r1.ok and not r1.replayed
        assert r2.ok and r2.replayed
        assert r1.payment_uuid == r2.payment_uuid

        db_session.refresh(ba)
        assert ba.current_balance == Decimal("40000.00")
        assert db_session.query(SalaryPayment).filter(SalaryPayment.employee_id == emp.id).count() == 1
        assert db_session.query(Income).filter(Income.category == "Salary", Income.employee_id == emp.id).count() == 1
        assert db_session.query(BankTransaction).filter(BankTransaction.bank_account_id == ba.id).count() == 1
    finally:
        active_pump_id.reset(token)


def test_part_then_full_payment_recovers_advance_only_once(db_session):
    pump = _mk_pump(db_session)
    owner = _mk_user(db_session)
    token = active_pump_id.set(pump.id)
    try:
        emp = _mk_emp(db_session, pump.id, name="Mahesh", salary=Decimal("12000.00"))
        ledger = StaffLedgerService()
        # Give ₹4,000 advance, repay ₹2,000 cash -> ₹2,000 still open!
        ledger.post(db_session, emp, "ADVANCE", Decimal("4000.00"), entry_date=date(2026, 12, 2))
        ledger.post(db_session, emp, "REPAYMENT", Decimal("2000.00"), entry_date=date(2026, 12, 10))
        assert ledger.get_open_advance_balance(db_session, emp.id) == Decimal("2000.00")

        svc = PayrollService()
        # Net payable should be 12000 - 2000 = 10000
        p1 = svc.pay_salary_atomic(
            db_session,
            emp.uuid,
            SafePayrollPayRequest(
                billing_month="2026-12",
                amount=Decimal("4000.00"),
                payment_date=date(2027, 1, 2),
                idempotency_key="p1",
            ),
            actor=owner,
        )
        assert p1.status == "PART_PAID"
        assert p1.advance_recovered == Decimal("2000.00")
        assert p1.net_payable == Decimal("10000.00")
        assert p1.remaining_amount == Decimal("6000.00")
        assert ledger.get_open_advance_balance(db_session, emp.id) == Decimal("0.00")

        # 2nd part payment -> advance MUST NOT be recovered again!
        p2 = svc.pay_salary_atomic(
            db_session,
            emp.uuid,
            SafePayrollPayRequest(
                billing_month="2026-12",
                amount=Decimal("6000.00"),
                payment_date=date(2027, 1, 3),
                idempotency_key="p2",
            ),
            actor=owner,
        )
        assert p2.status == "PAID"
        assert p2.advance_recovered == Decimal("0.00")
        assert p2.remaining_amount == Decimal("0.00")

        # Overpayment blocked
        with pytest.raises(PayrollConflictError):
            svc.pay_salary_atomic(
                db_session,
                emp.uuid,
                SafePayrollPayRequest(
                    billing_month="2026-12",
                    amount=Decimal("100.00"),
                    payment_date=date(2027, 1, 4),
                    idempotency_key="p3",
                ),
                actor=owner,
            )
    finally:
        active_pump_id.reset(token)


def test_overpayment_rejected(db_session):
    pump = _mk_pump(db_session)
    owner = _mk_user(db_session)
    token = active_pump_id.set(pump.id)
    try:
        emp = _mk_emp(db_session, pump.id, name="Suresh", salary=Decimal("10000.00"))
        svc = PayrollService()
        with pytest.raises(ValueError, match="exceeds remaining payable"):
            svc.pay_salary_atomic(
                db_session,
                emp.uuid,
                SafePayrollPayRequest(
                    billing_month="2026-12",
                    amount=Decimal("10500.00"),
                    payment_date=date(2027, 1, 2),
                ),
                actor=owner,
            )
    finally:
        active_pump_id.reset(token)


def test_atomic_rollback_on_locked_day(db_session):
    pump = _mk_pump(db_session)
    owner = _mk_user(db_session)
    token = active_pump_id.set(pump.id)
    try:
        emp = _mk_emp(db_session, pump.id, name="Atom", salary=Decimal("10000.00"))
        StaffLedgerService().post(db_session, emp, "ADVANCE", Decimal("2000.00"), entry_date=date(2026, 12, 5))
        db_session.add(
            DayClosing(
                pump_id=pump.id,
                closing_date=date(2026, 12, 31),
                status="LOCKED",
            )
        )
        db_session.commit()

        svc = PayrollService()
        with pytest.raises(Exception):
            svc.pay_salary_atomic(
                db_session,
                emp.uuid,
                SafePayrollPayRequest(
                    billing_month="2026-12",
                    amount=Decimal("8000.00"),
                    payment_date=date(2026, 12, 31),
                ),
                actor=owner,
            )
        # Advance MUST still be open (no partial commit!)
        assert StaffLedgerService().get_open_advance_balance(db_session, emp.id) == Decimal("2000.00")
        assert db_session.query(SalaryPayment).filter(SalaryPayment.employee_id == emp.id).count() == 0
        assert db_session.query(Income).filter(Income.category == "Salary", Income.employee_id == emp.id).count() == 0
    finally:
        active_pump_id.reset(token)


def test_reversal_restores_bank_and_advance_and_preserves_original(db_session):
    pump = _mk_pump(db_session)
    owner = _mk_user(db_session)
    token = active_pump_id.set(pump.id)
    try:
        emp = _mk_emp(db_session, pump.id, name="Rev", salary=Decimal("10000.00"))
        ba = _mk_bank(db_session, pump.id, Decimal("50000.00"))
        ledger = StaffLedgerService()
        ledger.post(db_session, emp, "ADVANCE", Decimal("2000.00"), entry_date=date(2026, 12, 3))

        svc = PayrollService()
        paid = svc.pay_salary_atomic(
            db_session,
            emp.uuid,
            SafePayrollPayRequest(
                billing_month="2026-12",
                amount=Decimal("8000.00"),
                payment_date=date(2027, 1, 2),
                payment_mode="BANK",
                bank_account_uuid=ba.uuid,
            ),
            actor=owner,
        )
        db_session.refresh(ba)
        assert ba.current_balance == Decimal("42000.00")
        assert ledger.get_open_advance_balance(db_session, emp.id) == Decimal("0.00")

        rev = svc.reverse_payment_atomic(
            db_session,
            paid.payment_uuid,
            ReversePaymentRequest(reason="Wrong bank account", reversal_date=date(2027, 1, 2)),
            actor=owner,
        )
        assert rev.status == "UNPAID"
        db_session.refresh(ba)
        assert ba.current_balance == Decimal("50000.00")
        assert ledger.get_open_advance_balance(db_session, emp.id) == Decimal("2000.00")
        # Both original and reversal rows exist (never deleted!)
        assert db_session.query(SalaryPayment).filter(SalaryPayment.employee_id == emp.id).count() == 2

        with pytest.raises(PayrollConflictError):
            svc.reverse_payment_atomic(
                db_session,
                paid.payment_uuid,
                ReversePaymentRequest(reason="Duplicate reversal"),
                actor=owner,
            )
    finally:
        active_pump_id.reset(token)


def test_zero_salary_not_set_and_immutable_slip(db_session):
    pump = _mk_pump(db_session)
    owner = _mk_user(db_session)
    token = active_pump_id.set(pump.id)
    try:
        zero_emp = _mk_emp(db_session, pump.id, name="Newbie", salary=Decimal("0.00"))
        emp = _mk_emp(db_session, pump.id, name="Senior", salary=Decimal("10000.00"))
        svc = PayrollService()

        sheet = svc.get_month_payroll(db_session, "2026-12")
        z_row = next(r for r in sheet.rows if r.employee_uuid == zero_emp.uuid)
        assert z_row.status == "SALARY_NOT_SET"
        assert z_row.status != "PAID"

        with pytest.raises(ValueError, match="not set"):
            svc.pay_salary_atomic(
                db_session,
                zero_emp.uuid,
                SafePayrollPayRequest(billing_month="2026-12", amount=Decimal("100.00")),
                actor=owner,
            )

        # Pay Senior for Dec 2026, then change salary from Jan 2027 -> Dec slip stays ₹10,000!
        svc.pay_salary_atomic(
            db_session,
            emp.uuid,
            SafePayrollPayRequest(billing_month="2026-12", amount=Decimal("10000.00"), payment_date=date(2027, 1, 2)),
            actor=owner,
        )
        svc.add_salary_history(
            db_session,
            emp.uuid,
            SalaryHistoryCreate(effective_from=date(2026, 12, 1), base_salary=Decimal("15000.00"), note="Retro hike"),
            actor=owner,
        )
        dec_after = svc.get_month_payroll(db_session, "2026-12")
        s_row = next(r for r in dec_after.rows if r.employee_uuid == emp.uuid)
        assert s_row.base_salary == Decimal("10000.00")
        assert s_row.net_payable == Decimal("10000.00")
        assert s_row.snapshot_locked is True
    finally:
        active_pump_id.reset(token)


def test_mid_month_joiner_leaver_and_attendance_rules(db_session):
    pump = _mk_pump(db_session)
    token = active_pump_id.set(pump.id)
    try:
        joiner = _mk_emp(
            db_session, pump.id, name="Joiner", salary=Decimal("31000.00"), joined_date=date(2026, 12, 17)
        )
        leaver = _mk_emp(
            db_session,
            pump.id,
            name="Leaver",
            salary=Decimal("31000.00"),
            joined_date=date(2026, 1, 1),
            left_date=date(2026, 12, 12),  # Saturday -> 2 working days skips Sunday -> Tue 15 Dec
        )
        # Mark 1 HALF_DAY and 1 UNPAID_LEAVE and 1 PAID_LEAVE and 1 WEEKLY_OFF for Joiner
        for d, st in [
            (date(2026, 12, 17), "PRESENT"),
            (date(2026, 12, 18), "HALF_DAY"),
            (date(2026, 12, 19), "UNPAID_LEAVE"),
            (date(2026, 12, 20), "WEEKLY_OFF"),
            (date(2026, 12, 21), "PAID_LEAVE"),
        ]:
            db_session.add(EmployeeAttendance(pump_id=pump.id, employee_id=joiner.id, attendance_date=d, status=st))
        db_session.commit()

        sheet = PayrollService().get_month_payroll(db_session, "2026-12", today=date(2027, 1, 2))
        j_row = next(r for r in sheet.rows if r.employee_uuid == joiner.uuid)
        # 15 employed days (17..31). Unpaid = 0.5 (half) + 1.0 (unpaid leave) = 1.5 -> paid = 13.5 days.
        # Unmarked = 15 - 5 = 10 days (counted as paid with warning!)
        assert j_row.days_worked == Decimal("13.50")
        assert j_row.prorated_base == Decimal("13500.00")
        assert j_row.unmarked_days == 10

        l_row = next(r for r in sheet.rows if r.employee_uuid == leaver.uuid)
        assert l_row.days_worked == Decimal("12.00")
        assert l_row.prorated_base == Decimal("12000.00")
        assert l_row.is_final_settlement is True
        assert l_row.due_date == add_working_days(date(2026, 12, 12), 2)
        assert l_row.due_date == date(2026, 12, 15)
    finally:
        active_pump_id.reset(token)


def test_deductions_50_percent_cap_fine_3_percent_and_absence_guard(db_session):
    pump = _mk_pump(db_session)
    owner = _mk_user(db_session)
    token = active_pump_id.set(pump.id)
    try:
        emp = _mk_emp(db_session, pump.id, name="CapTest", salary=Decimal("10000.00"))
        StaffLedgerService().post(db_session, emp, "ADVANCE", Decimal("5000.00"), entry_date=date(2026, 12, 1))
        StaffLedgerService().post(db_session, emp, "SHORTAGE", Decimal("1800.00"), entry_date=date(2026, 12, 10))
        db_session.add(
            EmployeeAttendance(pump_id=pump.id, employee_id=emp.id, attendance_date=date(2026, 12, 5), status="PRESENT")
        )
        db_session.add(
            EmployeeAttendance(pump_id=pump.id, employee_id=emp.id, attendance_date=date(2026, 12, 6), status="ABSENT")
        )
        db_session.commit()

        svc = PayrollService()
        sheet = svc.get_month_payroll(db_session, "2026-12")
        row = next(r for r in sheet.rows if r.employee_uuid == emp.uuid)
        # 30 / 31 days paid -> gross ~ 9677.42 -> 50% cap ~ 4838.71
        assert row.applied_deductions == row.deduction_cap_50
        assert row.carried_forward_deduction > Decimal("0.00")

        # Fine > 3% cap blocked
        with pytest.raises(ValueError, match="3% cap"):
            svc.add_adjustment(
                db_session,
                emp.uuid,
                PayrollAdjustmentCreate(
                    billing_month="2026-12",
                    adjustment_date=date(2026, 12, 20),
                    kind="DEDUCTION",
                    reason_code="FINE",
                    amount=Decimal("500.00"),
                    note="Too large fine",
                ),
                actor=owner,
            )

        # Absence deduction double-count guard
        with pytest.raises(PayrollConflictError, match="already deducted via attendance"):
            svc.add_adjustment(
                db_session,
                emp.uuid,
                PayrollAdjustmentCreate(
                    billing_month="2026-12",
                    adjustment_date=date(2026, 12, 20),
                    kind="DEDUCTION",
                    reason_code="ABSENCE",
                    amount=Decimal("300.00"),
                    note="Missed shift",
                ),
                actor=owner,
            )
    finally:
        active_pump_id.reset(token)


def test_manager_permissions_and_needs_review_block_and_cross_pump(db_session):
    pump_a = _mk_pump(db_session, "Pump A", "PA")
    pump_b = _mk_pump(db_session, "Pump B", "PB")
    owner = _mk_user(db_session, "owner_a", UserRole.ADMIN, "Owner A")
    mgr_user = _mk_user(db_session, "mgr_a", UserRole.MANAGER, "Manager A")

    tok_a = active_pump_id.set(pump_a.id)
    try:
        mgr_emp = _mk_emp(db_session, pump_a.id, name="Manager A", role="MANAGER", salary=Decimal("18000.00"), user_id=mgr_user.id)
        op_emp = _mk_emp(db_session, pump_a.id, name="Op A", role="OPERATOR", salary=Decimal("10000.00"))
        svc = PayrollService()

        # Manager CANNOT change ANY salary (even operator's)
        with pytest.raises(PayrollPermissionError):
            svc.bulk_set_salaries(
                db_session,
                BulkSalaryRequest(
                    items=[BulkSalaryItem(employee_uuid=op_emp.uuid, base_salary=Decimal("12000.00"), effective_from=date(2027, 1, 1))]
                ),
                actor=mgr_user,
            )
        with pytest.raises(PayrollPermissionError):
            EmployeeService().update(db_session, op_emp.uuid, EmployeeUpdate(base_salary=Decimal("12000.00")), actor=mgr_user)

        # Manager CANNOT pay own / Manager salary
        with pytest.raises(PayrollPermissionError):
            svc.pay_salary_atomic(
                db_session,
                mgr_emp.uuid,
                SafePayrollPayRequest(billing_month="2026-12", amount=Decimal("18000.00"), payment_date=date(2027, 1, 2)),
                actor=mgr_user,
            )

        # NEEDS_REVIEW blocks payment until Owner resolves
        slip = PayrollSlip(
            pump_id=pump_a.id,
            employee_id=op_emp.id,
            billing_month="2026-12",
            status="NEEDS_REVIEW",
            due_date=date(2027, 1, 7),
            days_in_month=31,
            needs_review_reason="Ambiguous legacy salary row",
        )
        db_session.add(slip)
        db_session.commit()

        with pytest.raises(PayrollConflictError, match="Needs review"):
            svc.pay_salary_atomic(
                db_session,
                op_emp.uuid,
                SafePayrollPayRequest(billing_month="2026-12", amount=Decimal("10000.00"), payment_date=date(2027, 1, 2)),
                actor=owner,
            )
        resolved = svc.resolve_needs_review(
            db_session, op_emp.uuid, "2026-12", ResolveNeedsReviewRequest(action="unlink"), actor=owner
        )
        assert resolved.status == "UNPAID"
    finally:
        active_pump_id.reset(tok_a)

    # Cross-pump isolation: Pump B cannot see or pay Pump A's employee
    tok_b = active_pump_id.set(pump_b.id)
    try:
        sheet_b = PayrollService().get_month_payroll(db_session, "2026-12")
        assert all(r.employee_uuid != op_emp.uuid for r in sheet_b.rows)
        with pytest.raises(Exception):
            PayrollService().pay_salary_atomic(
                db_session,
                op_emp.uuid,
                SafePayrollPayRequest(billing_month="2026-12", amount=Decimal("1000.00"), payment_date=date(2027, 1, 2)),
                actor=owner,
            )
    finally:
        active_pump_id.reset(tok_b)


@pytest.mark.skipif(
    not os.getenv("TEST_POSTGRES_URL"),
    reason="PostgreSQL concurrency test requires empty throwaway TEST_POSTGRES_URL",
)
def test_postgres_two_devices_paying_at_once():
    """Run two simultaneous sessions paying full salary with different keys — exactly 1 must succeed."""
    pg_url = os.environ["TEST_POSTGRES_URL"]
    engine = create_engine(pg_url, pool_size=4)
    Base.metadata.create_all(engine)
    SessionLocal = sessionmaker(bind=engine)

    with SessionLocal() as setup:
        pump = _mk_pump(setup, "PG Race Pump", "PGR")
        owner = _mk_user(setup, "pg_owner", UserRole.ADMIN, "PG Owner")
        tok = active_pump_id.set(pump.id)
        try:
            emp = _mk_emp(setup, pump.id, name="RaceOp", salary=Decimal("10000.00"))
            emp_uuid = emp.uuid
            pump_id = pump.id
            owner_id = owner.id
        finally:
            active_pump_id.reset(tok)

    def attempt(key: str) -> str:
        with SessionLocal() as s:
            t = active_pump_id.set(pump_id)
            try:
                actor = s.get(User, owner_id)
                PayrollService().pay_salary_atomic(
                    s,
                    emp_uuid,
                    SafePayrollPayRequest(
                        billing_month="2026-12",
                        amount=Decimal("10000.00"),
                        payment_date=date(2027, 1, 2),
                        idempotency_key=key,
                    ),
                    actor=actor,
                )
                return "PAID"
            except Exception as exc:
                return f"BLOCKED:{exc.__class__.__name__}"
            finally:
                active_pump_id.reset(t)

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(attempt, ["device-1", "device-2"]))

    assert results.count("PAID") == 1, f"Expected exactly 1 payout, got {results}"
    with SessionLocal() as check:
        assert check.query(SalaryPayment).count() == 1
