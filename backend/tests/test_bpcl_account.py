"""End-to-end test for BPCL Dealer Account (OMC_WALLET) & PaymentMode.BPCL."""
from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest


def test_bpcl_full_money_loop(client, auth_headers):
    today = date.today().isoformat()

    # 1. Create HDFC bank account (₹10,00,000) and BPCL Dealer Account (₹50,000)
    r_hdfc = client.post(
        "/api/v1/bank-accounts",
        headers=auth_headers,
        json={
            "account_name": "HDFC Main",
            "bank_name": "HDFC Bank",
            "account_type": "CURRENT",
            "opening_balance": 1000000,
        },
    )
    assert r_hdfc.status_code == 201, r_hdfc.text
    hdfc_uuid = r_hdfc.json()["uuid"]

    r_bpcl = client.post(
        "/api/v1/bank-accounts",
        headers=auth_headers,
        json={
            "account_name": "BPCL Dealer Wallet",
            "bank_name": "BPCL SmartFleet",
            "account_type": "OMC_WALLET",
            "opening_balance": 50000,
        },
    )
    assert r_bpcl.status_code == 201, r_bpcl.text
    bpcl_uuid = r_bpcl.json()["uuid"]

    def bal(uuid: str) -> Decimal:
        rows = client.get("/api/v1/bank-accounts", headers=auth_headers).json()
        return Decimal(str(next(a for a in rows if a["uuid"] == uuid)["current_balance"]))

    # 2. Customer fuel sale paid via BPCL Card (no bank_account_uuid passed!)
    #    Should auto-credit BPCL Dealer Account: 50,000 + 5,000 = 55,000
    r_vch = client.post(
        "/api/v1/vouchers",
        headers=auth_headers,
        json={
            "invoice_number": "BPCL-TEST-001",
            "invoice_date": today,
            "customer_name": "BPCL Fleet Truck",
            "fuel_type": "DIESEL",
            "quantity_liters": 50,
            "rate_per_liter": 100,
            "total_amount": 5000,
            "payment_mode": "BPCL",
        },
    )
    assert r_vch.status_code == 201, r_vch.text
    assert bal(bpcl_uuid) == Decimal("55000.00")

    # 3. Transfer ₹2,00,000 from HDFC -> BPCL Dealer Account
    r_tx = client.post(
        "/api/v1/bank-accounts/transfer",
        headers=auth_headers,
        json={
            "from_bank_account_uuid": hdfc_uuid,
            "to_bank_account_uuid": bpcl_uuid,
            "amount": 200000,
            "transfer_date": today,
            "remarks": "RTGS top-up to BPCL CMS",
        },
    )
    assert r_tx.status_code in (200, 201), r_tx.text
    assert bal(hdfc_uuid) == Decimal("800000.00")
    assert bal(bpcl_uuid) == Decimal("255000.00")

    # 4. Ensure a Diesel tank exists, then place a BPCL Purchase Indent (1000L * ₹90 = ₹90,000)
    tanks = client.get("/api/v1/tanks", headers=auth_headers).json()
    diesel_tank = next((t for t in tanks if t["fuel_type"] == "DIESEL"), None)
    if not diesel_tank:
        r_tank = client.post(
            "/api/v1/tanks",
            headers=auth_headers,
            json={
                "name": "BPCL HSD Tank",
                "fuel_type": "DIESEL",
                "capacity_liters": 20000,
                "current_stock_liters": 5000,
            },
        )
        assert r_tank.status_code in (200, 201), r_tank.text
        diesel_tank = r_tank.json()

    r_ind = client.post(
        "/api/v1/purchase-indents",
        headers=auth_headers,
        json={
            "omc_company": "BPCL",
            "terminal_name": "BPCL Depot",
            "fuel_type": "DIESEL",
            "ordered_liters": 1000,
            "expected_delivery_date": today,
            "procurement_cost_per_liter": 90,
            "payment_mode": "BPCL",
        },
    )
    assert r_ind.status_code in (200, 201), r_ind.text
    ind_uuid = r_ind.json()["uuid"]
    # Deducted at indent placement: 255,000 - 90,000 = 165,000
    assert bal(bpcl_uuid) == Decimal("165000.00")

    # 5. Mark indent DELIVERED -> must NOT double-deduct!
    r_deliv = client.put(
        f"/api/v1/purchase-indents/{ind_uuid}/status",
        headers=auth_headers,
        json={
            "status": "DELIVERED",
            "actual_delivery_date": today,
            "decanted_tank_uuid": diesel_tank["uuid"],
            "invoice_number": "BPCL-INV-100",
        },
    )
    assert r_deliv.status_code == 200, r_deliv.text
    assert bal(bpcl_uuid) == Decimal("165000.00")

    # 6. Direct tanker delivery paid via BPCL (100L * ₹100 = ₹10,000) -> 155,000
    r_dt = client.post(
        "/api/v1/tanks/deliveries",
        headers=auth_headers,
        json={
            "tank_uuid": diesel_tank["uuid"],
            "delivery_date": today,
            "quantity_liters": 100,
            "procurement_rate": 100,
            "payment_mode": "BPCL",
            "supplier_name": "BPCL",
            "invoice_number": "BPCL-DIR-01",
        },
    )
    assert r_dt.status_code in (200, 201), r_dt.text
    assert bal(bpcl_uuid) == Decimal("155000.00")

    # 7. Customer payment via BPCL Card (₹2,000, no bank_account_uuid) -> 157,000
    r_cust = client.post(
        "/api/v1/customers",
        headers=auth_headers,
        json={"name": "BPCL Fleet Customer", "opening_balance": "5000.00"},
    )
    assert r_cust.status_code == 201, r_cust.text
    r_pay = client.post(
        "/api/v1/payments",
        headers=auth_headers,
        json={
            "customer_uuid": r_cust.json()["uuid"],
            "amount": 2000,
            "payment_mode": "BPCL",
            "payment_date": today,
            "reference_number": "SF-9988",
        },
    )
    assert r_pay.status_code == 201, r_pay.text
    assert bal(bpcl_uuid) == Decimal("157000.00")
