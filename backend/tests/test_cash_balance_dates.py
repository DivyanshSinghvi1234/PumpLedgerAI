"""Tests for date-scoped cash balance edits & carry-forward consistency."""
from __future__ import annotations

from decimal import Decimal


def test_cash_balance_edit_previous_dates_and_negative_raw_recovery(client, auth_headers):
    # Create a bank account
    r_ba = client.post(
        "/api/v1/bank-accounts",
        headers=auth_headers,
        json={
            "account_name": "Main Bank",
            "bank_name": "SBI",
            "account_type": "CURRENT",
            "opening_balance": 100000,
        },
    )
    assert r_ba.status_code == 201, r_ba.text
    bank_uuid = r_ba.json()["uuid"]

    # Record a bank deposit of ₹50,000 on 2026-12-28 with NO cash sales -> raw cash is -₹50,000
    r_dep = client.post(
        "/api/v1/bank-accounts/deposit-cash",
        headers=auth_headers,
        json={
            "bank_account_uuid": bank_uuid,
            "amount": 50000,
            "deposit_date": "2026-12-28",
            "remarks": "Bank drop before opening cash entered",
        },
    )
    assert r_dep.status_code in (200, 201), r_dep.text

    # Clamped summary displays ₹0
    s_before = client.get("/api/v1/bank-accounts/summary", headers=auth_headers, params={"as_of": "2026-12-28"}).json()
    assert Decimal(str(s_before["total_cash_available"])) == Decimal("0.00")

    # Adjust cash on 2026-12-28 to ₹10,000 -> must NOT snap back to ₹0!
    r_adj1 = client.post(
        "/api/v1/bank-accounts/adjust-cash",
        headers=auth_headers,
        json={"target_amount": 10000, "adjustment_date": "2026-12-28", "reason": "Opening fix"},
    )
    assert r_adj1.status_code == 200, r_adj1.text
    assert Decimal(str(r_adj1.json()["total_cash_available"])) == Decimal("10000.00")

    # Add a ₹5,000 cash sale on 2026-12-29
    r_vch = client.post(
        "/api/v1/vouchers",
        headers=auth_headers,
        json={
            "invoice_number": "CASH-DAY-29",
            "invoice_date": "2026-12-29",
            "customer_name": "Walk-in Cash",
            "fuel_type": "PETROL",
            "quantity_liters": 50,
            "rate_per_liter": 100,
            "total_amount": 5000,
            "payment_mode": "CASH",
        },
    )
    assert r_vch.status_code == 201, r_vch.text

    # Verify carry-forward: 28th = 10,000; 29th = 15,000; 30th = 15,000
    def cash_on(d: str) -> Decimal:
        r = client.get("/api/v1/bank-accounts/summary", headers=auth_headers, params={"as_of": d})
        assert r.status_code == 200, r.text
        return Decimal(str(r.json()["total_cash_available"]))

    assert cash_on("2026-12-28") == Decimal("10000.00")
    assert cash_on("2026-12-29") == Decimal("15000.00")
    assert cash_on("2026-12-30") == Decimal("15000.00")

    # Edit cash on PREVIOUS date 2026-12-28 from 10,000 -> 12,000 (+2,000)
    r_adj2 = client.post(
        "/api/v1/bank-accounts/adjust-cash",
        headers=auth_headers,
        json={"target_amount": 12000, "adjustment_date": "2026-12-28", "reason": "Recount 28th"},
    )
    assert r_adj2.status_code == 200, r_adj2.text
    assert cash_on("2026-12-28") == Decimal("12000.00")
    # Later days automatically carry forward +2,000!
    assert cash_on("2026-12-29") == Decimal("17000.00")
    assert cash_on("2026-12-30") == Decimal("17000.00")
    # Earlier date before 28th unaffected (0)
    assert cash_on("2026-12-27") == Decimal("0.00")

    # Editing cash down on 2026-12-29 (17,000 -> 14,000) updates 29th & 30th without altering 28th
    r_adj3 = client.post(
        "/api/v1/bank-accounts/adjust-cash",
        headers=auth_headers,
        json={"target_amount": 14000, "adjustment_date": "2026-12-29", "reason": "Shortage"},
    )
    assert r_adj3.status_code == 200, r_adj3.text
    assert cash_on("2026-12-28") == Decimal("12000.00")
    assert cash_on("2026-12-29") == Decimal("14000.00")
    assert cash_on("2026-12-30") == Decimal("14000.00")

    # Invalid negative target rejected cleanly (400)
    assert (
        client.post(
            "/api/v1/bank-accounts/adjust-cash",
            headers=auth_headers,
            json={"target_amount": -100, "adjustment_date": "2026-12-29"},
        ).status_code
        == 400
    )


def test_cash_deposit_edit_move_date_switch_bank_and_delete(client, auth_headers):
    def create_bank(name: str, opening: float) -> str:
        r = client.post(
            "/api/v1/bank-accounts",
            headers=auth_headers,
            json={
                "account_name": name,
                "bank_name": "SBI",
                "account_type": "CURRENT",
                "opening_balance": opening,
            },
        )
        assert r.status_code == 201, r.text
        return r.json()["uuid"]

    def bank_balance(uuid: str) -> Decimal:
        r = client.get("/api/v1/bank-accounts", headers=auth_headers)
        assert r.status_code == 200, r.text
        for a in r.json():
            if a["uuid"] == uuid:
                return Decimal(str(a["current_balance"]))
        raise AssertionError(f"Bank {uuid} not found")

    def cash_on(d: str) -> Decimal:
        r = client.get("/api/v1/bank-accounts/summary", headers=auth_headers, params={"as_of": d})
        assert r.status_code == 200, r.text
        return Decimal(str(r.json()["total_cash_available"]))

    bank_a = create_bank("Bank A", 10000)
    bank_b = create_bank("Bank B", 20000)

    # Snapshot starting cash (test fixture shares DB across tests in module)
    base_28 = cash_on("2026-12-28")
    base_29 = cash_on("2026-12-29")
    base_30 = cash_on("2026-12-30")

    # Cash sale of ₹10,000 on 2026-12-28
    r_sale = client.post(
        "/api/v1/vouchers",
        headers=auth_headers,
        json={
            "invoice_number": "DEP-TEST-SALE",
            "invoice_date": "2026-12-28",
            "customer_name": "Cash Customer",
            "fuel_type": "PETROL",
            "quantity_liters": 100,
            "rate_per_liter": 100,
            "total_amount": 10000,
            "payment_mode": "CASH",
        },
    )
    assert r_sale.status_code == 201, r_sale.text

    # Deposit ₹3,000 into Bank A on 2026-12-29
    r_dep = client.post(
        "/api/v1/bank-accounts/deposit-cash",
        headers=auth_headers,
        json={
            "bank_account_uuid": bank_a,
            "amount": 3000,
            "deposit_date": "2026-12-29",
            "reference_number": "SLIP-1",
            "remarks": "Initial drop",
        },
    )
    assert r_dep.status_code in (200, 201), r_dep.text
    txn_uuid = r_dep.json()["transaction_uuid"]

    assert bank_balance(bank_a) == Decimal("13000.00")
    assert bank_balance(bank_b) == Decimal("20000.00")
    assert cash_on("2026-12-28") == base_28 + Decimal("10000.00")
    assert cash_on("2026-12-29") == base_29 + Decimal("7000.00")
    assert cash_on("2026-12-30") == base_30 + Decimal("7000.00")

    # Edit deposit: amount 3,000 -> 4,500, move to Bank B, move date BACK to 2026-12-28
    r_patch = client.patch(
        f"/api/v1/bank-accounts/transactions/{txn_uuid}",
        headers=auth_headers,
        json={
            "bank_account_uuid": bank_b,
            "amount": 4500,
            "deposit_date": "2026-12-28",
            "reference_number": "SLIP-1-FIX",
            "remarks": "Moved to Bank B & 28th",
        },
    )
    assert r_patch.status_code == 200, r_patch.text
    assert r_patch.json()["deposit_date"] == "2026-12-28"
    assert Decimal(str(r_patch.json()["amount"])) == Decimal("4500.00")

    # Old bank restored, new bank credited, cash reflects 28th onward
    assert bank_balance(bank_a) == Decimal("10000.00")
    assert bank_balance(bank_b) == Decimal("24500.00")
    assert cash_on("2026-12-28") == base_28 + Decimal("5500.00")
    assert cash_on("2026-12-29") == base_29 + Decimal("5500.00")
    assert cash_on("2026-12-30") == base_30 + Decimal("5500.00")

    # Invalid edits rejected cleanly
    assert (
        client.patch(
            f"/api/v1/bank-accounts/transactions/{txn_uuid}",
            headers=auth_headers,
            json={"amount": 0},
        ).status_code
        == 400
    )
    assert (
        client.patch(
            f"/api/v1/bank-accounts/transactions/{txn_uuid}",
            headers=auth_headers,
            json={"deposit_date": "28-12-2026"},
        ).status_code
        == 400
    )
    assert (
        client.patch(
            "/api/v1/bank-accounts/transactions/non-existent-uuid",
            headers=auth_headers,
            json={"amount": 100},
        ).status_code
        == 404
    )

    # Non-DEPOSIT transaction cannot be edited via this endpoint
    r_wd = client.post(
        "/api/v1/bank-accounts/withdraw-cash",
        headers=auth_headers,
        json={
            "bank_account_uuid": bank_a,
            "amount": 500,
            "withdrawal_date": "2026-12-29",
            "remarks": "Petty cash",
        },
    )
    assert r_wd.status_code in (200, 201), r_wd.text
    wd_uuid = r_wd.json()["transaction_uuid"]
    assert (
        client.patch(
            f"/api/v1/bank-accounts/transactions/{wd_uuid}",
            headers=auth_headers,
            json={"amount": 600},
        ).status_code
        == 400
    )

    # Delete deposit reverses Bank B and restores cash across all dates
    r_del = client.delete(f"/api/v1/bank-accounts/transactions/{txn_uuid}", headers=auth_headers)
    assert r_del.status_code == 204, r_del.text
    assert bank_balance(bank_b) == Decimal("20000.00")
    assert cash_on("2026-12-28") == base_28 + Decimal("10000.00")
    # 29th & 30th also include the ₹500 cash withdrawal above
    assert cash_on("2026-12-29") == base_29 + Decimal("10500.00")
    assert cash_on("2026-12-30") == base_30 + Decimal("10500.00")


def test_cash_adjustment_replaces_instead_of_stacking_and_does_not_pollute_pnl(client, auth_headers):
    target_date = "2026-12-25"

    def cash_on(d: str) -> Decimal:
        r = client.get("/api/v1/bank-accounts/summary", headers=auth_headers, params={"as_of": d})
        assert r.status_code == 200, r.text
        return Decimal(str(r.json()["total_cash_available"]))

    def active_adjs(d: str) -> list[dict]:
        r = client.get(
            "/api/v1/income",
            headers=auth_headers,
            params={"income_date": d, "page_size": 100},
        )
        assert r.status_code == 200, r.text
        return [
            row for row in r.json()["items"]
            if (row.get("category") or "").lower() == "cash adjustment"
        ]

    # Seed baseline cash sale on 2026-12-25
    r_sale = client.post(
        "/api/v1/vouchers",
        headers=auth_headers,
        json={
            "invoice_number": "ADJ-ISO-SALE",
            "invoice_date": target_date,
            "customer_name": "Cash Buyer",
            "fuel_type": "PETROL",
            "quantity_liters": 100,
            "rate_per_liter": 100,
            "total_amount": 10000,
            "payment_mode": "CASH",
        },
    )
    assert r_sale.status_code == 201, r_sale.text
    base_cash = cash_on(target_date)
    pnl_before = client.get(
        "/api/v1/reports/pnl",
        headers=auth_headers,
        params={"from_date": target_date, "to_date": target_date},
    ).json()
    summary_before = client.get(
        "/api/v1/income/summary",
        headers=auth_headers,
        params={"on_date": target_date},
    ).json()
    snap_before = client.get(
        "/api/v1/pipeline/snapshot",
        headers=auth_headers,
        params={"target_date": target_date},
    ).json()

    # Edit repeatedly: +5000 -> +12000 -> back to base
    for target in (base_cash + Decimal("5000"), base_cash + Decimal("12000")):
        r = client.post(
            "/api/v1/bank-accounts/adjust-cash",
            headers=auth_headers,
            json={"target_amount": float(target), "adjustment_date": target_date, "reason": "Edit"},
        )
        assert r.status_code == 200, r.text
        assert cash_on(target_date) == target
        assert len(active_adjs(target_date)) == 1

    # Operational P&L, income summary, and expected drawer cash must NOT include Cash Adjustment rows
    pnl_after = client.get(
        "/api/v1/reports/pnl",
        headers=auth_headers,
        params={"from_date": target_date, "to_date": target_date},
    ).json()
    summary_after = client.get(
        "/api/v1/income/summary",
        headers=auth_headers,
        params={"on_date": target_date},
    ).json()
    snap_after = client.get(
        "/api/v1/pipeline/snapshot",
        headers=auth_headers,
        params={"target_date": target_date},
    ).json()
    assert Decimal(str(pnl_after["other_income"])) == Decimal(str(pnl_before["other_income"]))
    assert Decimal(str(pnl_after["total_expenses"])) == Decimal(str(pnl_before["total_expenses"]))
    assert Decimal(str(summary_after["total_incomes"])) == Decimal(str(summary_before["total_incomes"]))
    assert Decimal(str(summary_after["total_expenses"])) == Decimal(str(summary_before["total_expenses"]))
    assert Decimal(str(snap_after["cash_proof"]["expected_drawer_cash"])) == Decimal(
        str(snap_before["cash_proof"]["expected_drawer_cash"])
    )

    # Restoring back to base_cash leaves ZERO active Cash Adjustment rows
    r_back = client.post(
        "/api/v1/bank-accounts/adjust-cash",
        headers=auth_headers,
        json={"target_amount": float(base_cash), "adjustment_date": target_date},
    )
    assert r_back.status_code == 200, r_back.text
    assert cash_on(target_date) == base_cash
    assert len(active_adjs(target_date)) == 0
