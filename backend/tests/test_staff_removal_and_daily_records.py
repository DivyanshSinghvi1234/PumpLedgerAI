from __future__ import annotations

import io
import zipfile
from datetime import date, timedelta
from decimal import Decimal

import pytest

P = "/api/v1"


def _login(client, username: str, password: str, pump_uuid: str | None = None) -> dict:
    r = client.post(f"{P}/auth/login", json={"username": username, "password": password})
    assert r.status_code == 200, r.text
    headers = {"Authorization": f"Bearer {r.json()['access_token']}"}
    if pump_uuid:
        headers["X-Pump-UUID"] = pump_uuid
    return headers


def _admin_headers(client, pump_index: int = 0) -> tuple[dict, str]:
    tok_headers = _login(client, "admin", "admin123")
    pumps = client.get(f"{P}/pumps", headers=tok_headers).json()
    assert len(pumps) >= pump_index + 1, "Need at least 2 seeded pumps for isolation tests"
    pump_uuid = pumps[pump_index]["uuid"]
    return {**tok_headers, "X-Pump-UUID": pump_uuid}, pump_uuid


def _create_user(client, admin_headers: dict, username: str, full_name: str, role: str, pump_uuid: str) -> dict:
    r = client.post(
        f"{P}/users",
        headers=admin_headers,
        json={
            "username": username,
            "full_name": full_name,
            "password": "password123",
            "role": role,
            "pump_uuids": [pump_uuid],
        },
    )
    assert r.status_code == 201, r.text
    return r.json()


def test_hard_delete_zero_records_only_admin_with_confirmation(client):
    H, pump1 = _admin_headers(client, 0)
    mgr_user = _create_user(client, H, "mgr_del_test", "Manager Del", "MANAGER", pump1)
    mgr_H = _login(client, "mgr_del_test", "password123", pump1)

    emp = client.post(
        f"{P}/employees",
        headers=H,
        json={"full_name": "Temp Zero", "role": "OPERATOR"},
    ).json()

    # Missing typed confirmation -> 400
    assert client.delete(f"{P}/employees/{emp['uuid']}", headers=H).status_code == 400
    # Wrong confirmation -> 400
    assert (
        client.delete(
            f"{P}/employees/{emp['uuid']}",
            headers=H,
            params={"confirm_name": "Wrong"},
        ).status_code
        == 400
    )
    # Manager cannot hard-delete -> 403
    assert (
        client.delete(
            f"{P}/employees/{emp['uuid']}",
            headers=mgr_H,
            params={"confirm_name": "Temp Zero"},
        ).status_code
        == 403
    )
    # Admin with exact name and zero records -> 204
    assert (
        client.delete(
            f"{P}/employees/{emp['uuid']}",
            headers=H,
            params={"confirm_name": "Temp Zero"},
        ).status_code
        == 204
    )


def test_mark_left_open_shift_blocked_and_pending_money_requires_note(client):
    H, pump1 = _admin_headers(client, 0)
    today = date.today().isoformat()

    user = _create_user(client, H, "att_leave_1", "Suresh Left", "OPERATOR", pump1)
    emp = client.post(
        f"{P}/employees",
        headers=H,
        json={"full_name": "Suresh Left", "role": "OPERATOR", "user_uuid": user["uuid"]},
    ).json()

    # Start open shift
    sh = client.post(
        f"{P}/shifts/start",
        headers=H,
        json={"employee_uuid": emp["uuid"], "opening_cash": 1000},
    )
    assert sh.status_code == 201, sh.text

    check = client.get(f"{P}/employees/{emp['uuid']}/offboarding-check", headers=H).json()
    assert check["has_open_shift"] is True
    assert check["can_mark_left"] is False

    # Blocked while shift open -> 409
    r = client.post(
        f"{P}/employees/{emp['uuid']}/mark-left",
        headers=H,
        json={"last_working_day": today, "reason": "resigned", "note": "Leaving"},
    )
    assert r.status_code == 409, r.text

    # End shift
    assert client.post(f"{P}/shifts/end", headers=H, json={"closing_cash_reported": 1000}).status_code == 200

    # Add advance so money is pending
    adv = client.post(
        f"{P}/employees/{emp['uuid']}/ledger",
        headers=H,
        json={"entry_date": today, "entry_type": "ADVANCE", "amount": "500.00", "remarks": "Fuel advance"},
    )
    assert adv.status_code == 201, adv.text

    # Without note -> 400
    r = client.post(
        f"{P}/employees/{emp['uuid']}/mark-left",
        headers=H,
        json={"last_working_day": today, "reason": "resigned"},
    )
    assert r.status_code == 400, r.text

    # With note -> succeeds and disables login immediately
    r = client.post(
        f"{P}/employees/{emp['uuid']}/mark-left",
        headers=H,
        json={"last_working_day": today, "reason": "resigned", "note": "Will settle next week"},
    )
    assert r.status_code == 200, r.text
    assert r.json()["is_active"] is False
    assert r.json()["left_date"] == today

    # Login disabled immediately
    assert client.post(f"{P}/auth/login", json={"username": "att_leave_1", "password": "password123"}).status_code == 401

    # Gone from active pickers, present in Left filter
    assert not any(e["uuid"] == emp["uuid"] for e in client.get(f"{P}/employees", headers=H).json())
    assert any(e["uuid"] == emp["uuid"] for e in client.get(f"{P}/employees?status=left", headers=H).json())
    assert "Suresh Left" not in client.get(f"{P}/shifts/attendants", headers=H).json()

    # Hard delete blocked because records exist -> 409
    assert (
        client.delete(
            f"{P}/employees/{emp['uuid']}",
            headers=H,
            params={"confirm_name": "Suresh Left"},
        ).status_code
        == 409
    )

    # Reactivate with reason -> back to active + login re-enabled
    re_r = client.post(
        f"{P}/employees/{emp['uuid']}/reactivate",
        headers=H,
        json={"reason": "Rejoined morning shift"},
    )
    assert re_r.status_code == 200, re_r.text
    assert re_r.json()["is_active"] is True
    assert client.post(f"{P}/auth/login", json={"username": "att_leave_1", "password": "password123"}).status_code == 200


def test_left_staff_keeps_old_slips_and_daily_record_flow(client):
    H, pump1 = _admin_headers(client, 0)
    today = date.today().isoformat()

    emp = client.post(
        f"{P}/employees",
        headers=H,
        json={"full_name": "Ramesh Slip", "role": "OPERATOR"},
    ).json()

    # Create cash, UPI, card, and credit slips linked to Ramesh
    for idx, (mode, amt) in enumerate([("CASH", 2000), ("UPI", 1500), ("CARD", 500), ("CREDIT", 1000)]):
        r = client.post(
            f"{P}/vouchers",
            headers=H,
            json={
                "invoice_number": f"STF-{today}-{idx}",
                "invoice_date": today,
                "fuel_type": "DIESEL",
                "quantity_liters": amt / 100,
                "rate_per_liter": 100,
                "total_amount": amt,
                "payment_mode": mode,
                "employee_uuid": emp["uuid"],
            },
        )
        assert r.status_code == 201, r.text

    # Typed entries: expenses 200, handed over 1000, counted 600 (shortage 200)
    rec = client.put(
        f"{P}/employees/{emp['uuid']}/daily-records/{today}",
        headers=H,
        json={
            "personal_upi_amount": 300,
            "cash_expenses_paid": 200,
            "cash_expenses_reason": "Tea and rags",
            "cash_handed_over": 1000,
            "counted_cash": 600,
        },
    )
    assert rec.status_code == 200, rec.text
    d = rec.json()
    assert Decimal(str(d["cash_collected"])) == Decimal("2000.00")
    assert Decimal(str(d["upi_station"])) == Decimal("1500.00")
    assert Decimal(str(d["card_received"])) == Decimal("500.00")
    assert d["credit_slips_count"] == 1
    assert Decimal(str(d["credit_slips_amount"])) == Decimal("1000.00")
    assert Decimal(str(d["expected_cash"])) == Decimal("800.00")  # 2000 - 200 - 1000
    assert Decimal(str(d["difference"])) == Decimal("-200.00")  # 600 - 800
    assert d["shortage_deduction_posted"] is False

    # Confirm shortage was NOT auto-assigned
    ledger_before = client.get(f"{P}/employees/{emp['uuid']}/ledger", headers=H).json()
    assert Decimal(str(ledger_before["outstanding_balance"])) == Decimal("0.00")

    # Separate explicit confirmation posts to staff ledger
    ded = client.post(
        f"{P}/employees/{emp['uuid']}/daily-records/{d['record_uuid']}/confirm-shortage-deduction",
        headers=H,
        json={"confirm": True, "remarks": "Agreed shortage"},
    )
    assert ded.status_code == 200, ded.text
    assert ded.json()["shortage_deduction_posted"] is True

    ledger_after = client.get(f"{P}/employees/{emp['uuid']}/ledger", headers=H).json()
    assert Decimal(str(ledger_after["outstanding_balance"])) == Decimal("200.00")
    entry_sum = sum(Decimal(str(e["signed_amount"])) for e in ledger_after["entries"])
    assert entry_sum == Decimal(str(ledger_after["outstanding_balance"]))

    # Mark staff as left (with note because balance 200 is pending)
    ml = client.post(
        f"{P}/employees/{emp['uuid']}/mark-left",
        headers=H,
        json={"last_working_day": today, "reason": "other", "note": "Balance pending"},
    )
    assert ml.status_code == 200, ml.text

    # Old slips still show name + left_date
    vlist = client.get(f"{P}/vouchers", headers=H, params={"from_date": today, "to_date": today}).json()["items"]
    linked = [v for v in vlist if v["invoice_number"].startswith(f"STF-{today}-")]
    assert len(linked) == 4
    assert all(v["employee_name"] == "Ramesh Slip" and v["employee_left_date"] == today for v in linked)

    # Exports (CSV, PDF) and CA Pack include staff data
    month = today[:7]
    csv_r = client.get(f"{P}/employees/{emp['uuid']}/monthly-export.csv", headers=H, params={"month": month})
    assert csv_r.status_code == 200 and "Ramesh Slip" in csv_r.text

    pdf_r = client.get(f"{P}/employees/{emp['uuid']}/monthly-export.pdf", headers=H, params={"month": month})
    assert pdf_r.status_code == 200 and pdf_r.content.startswith(b"%PDF-1.4")

    ca_r = client.get(f"{P}/reports/ca-pack/download", headers=H, params={"month": month})
    assert ca_r.status_code == 200, ca_r.text
    with zipfile.ZipFile(io.BytesIO(ca_r.content)) as zf:
        assert "06_staff_monthly_summary.csv" in zf.namelist()


def test_locked_day_correction_creates_reversal(client):
    H, _ = _admin_headers(client, 0)
    target = (date.today() - timedelta(days=2)).isoformat()

    emp = client.post(
        f"{P}/employees",
        headers=H,
        json={"full_name": "Lock Staff", "role": "OPERATOR"},
    ).json()

    rec = client.put(
        f"{P}/employees/{emp['uuid']}/daily-records/{target}",
        headers=H,
        json={"cash_expenses_paid": 100, "cash_expenses_reason": "Ice", "cash_handed_over": 0, "counted_cash": 0},
    )
    assert rec.status_code == 200, rec.text
    orig_uuid = rec.json()["record_uuid"]

    # Lock the day via Day Closing
    dc = client.post(
        f"{P}/day-closings",
        headers=H,
        json={
            "closing_date": target,
            "cash_to_next_day": 0,
            "notes_500": 0,
            "notes_200": 0,
            "notes_100": 0,
            "notes_50": 0,
            "notes_20": 0,
            "notes_10": 0,
            "coins": 0,
        },
    )
    assert dc.status_code == 201, dc.text

    # Direct edit is now blocked -> 409
    blocked = client.put(
        f"{P}/employees/{emp['uuid']}/daily-records/{target}",
        headers=H,
        json={"cash_expenses_paid": 300},
    )
    assert blocked.status_code == 409, blocked.text

    # Reversing entry succeeds and keeps original visible in history
    rev = client.post(
        f"{P}/employees/{emp['uuid']}/daily-records/{orig_uuid}/reverse",
        headers=H,
        json={"reason": "Missed tea bill", "cash_expenses_paid": 250, "cash_expenses_reason": "Tea + Ice"},
    )
    assert rev.status_code == 201, rev.text
    assert rev.json()["is_reversal"] is True
    assert rev.json()["reverses_record_uuid"] == orig_uuid

    hist = client.get(
        f"{P}/employees/{emp['uuid']}/daily-records/history",
        headers=H,
        params={"month": target[:7]},
    ).json()["rows"]
    assert any(r["record_uuid"] == orig_uuid and not r["is_reversal"] for r in hist)
    assert any(r["is_reversal"] and r["reversal_reason"] == "Missed tea bill" for r in hist)


def test_attendant_rbac_and_two_pump_isolation(client):
    H1, pump1 = _admin_headers(client, 0)
    H2, pump2 = _admin_headers(client, 1)
    today = date.today().isoformat()

    u1 = _create_user(client, H1, "att_one", "Att One", "OPERATOR", pump1)
    u2 = _create_user(client, H1, "att_two", "Att Two", "OPERATOR", pump1)
    emp1 = client.post(
        f"{P}/employees",
        headers=H1,
        json={"full_name": "Att One", "role": "OPERATOR", "user_uuid": u1["uuid"]},
    ).json()
    emp2 = client.post(
        f"{P}/employees",
        headers=H1,
        json={"full_name": "Att Two", "role": "OPERATOR", "user_uuid": u2["uuid"]},
    ).json()

    att1_H = _login(client, "att_one", "password123", pump1)

    # Attendant can view own record & submit handover
    assert client.get(f"{P}/employees/{emp1['uuid']}/daily-records", headers=att1_H).status_code == 200
    assert (
        client.post(
            f"{P}/employees/{emp1['uuid']}/daily-records/{today}/handover",
            headers=att1_H,
            json={"amount": 1500},
        ).status_code
        == 200
    )

    # Attendant viewing someone else's record/history/ledger/export -> MUST BE 403
    assert client.get(f"{P}/employees/{emp2['uuid']}", headers=att1_H).status_code == 403
    assert client.get(f"{P}/employees/{emp2['uuid']}/daily-records", headers=att1_H).status_code == 403
    assert client.get(f"{P}/employees/{emp2['uuid']}/daily-records/history", headers=att1_H).status_code == 403
    assert client.get(f"{P}/employees/{emp2['uuid']}/ledger", headers=att1_H).status_code == 403
    assert client.get(f"{P}/employees/{emp2['uuid']}/monthly-export.csv", headers=att1_H).status_code == 403
    assert client.get(f"{P}/employees/{emp2['uuid']}/monthly-export.pdf", headers=att1_H).status_code == 403

    # Pump 2 cannot see Pump 1 staff
    p2_list = client.get(f"{P}/employees?status=all", headers=H2).json()
    assert not any(e["uuid"] == emp1["uuid"] for e in p2_list)
    assert client.get(f"{P}/employees/{emp1['uuid']}/daily-records", headers=H2).status_code == 404
    p2_summary = client.get(f"{P}/employees/daily-summary", headers=H2, params={"on_date": today}).json()
    assert not any(r["employee_uuid"] == emp1["uuid"] for r in p2_summary["rows"])
