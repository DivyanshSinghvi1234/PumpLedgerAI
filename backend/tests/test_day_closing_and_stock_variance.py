from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

P = "/api/v1"


def test_day_closing_wizard_and_lock_and_stock_variance(client, auth_headers, customer):
    """End-to-end test for Day Closing auto-computation, day locking,
    automatic stock variance computation after nozzle readings, and 3-day critical alert."""
    today = date.today()
    day_1 = today - timedelta(days=2)
    day_2 = today - timedelta(days=1)

    # 1. Create active fuel rate for PETROL (100.00)
    ps_resp = client.post(
        f"{P}/price-schedules",
        headers=auth_headers,
        json={
            "fuel_type": "PETROL",
            "rate": "100.00",
            "effective_from": (datetime.now(timezone.utc) - timedelta(days=5)).isoformat(),
        },
    )
    assert ps_resp.status_code in (200, 201), ps_resp.text

    # 2. Create Fuel Tank + Dispenser + Nozzle
    tank_resp = client.post(
        f"{P}/tanks",
        headers=auth_headers,
        json={
            "name": "Closing Test Petrol Tank",
            "fuel_type": "PETROL",
            "capacity_liters": 12000.0,
            "current_stock_liters": 5000.0,
        },
    )
    assert tank_resp.status_code == 201, tank_resp.text
    tank = tank_resp.json()

    disp_resp = client.post(
        f"{P}/nozzles/dispensers",
        headers=auth_headers,
        json={"name": "Dispenser DC-1", "status": "ACTIVE"},
    )
    assert disp_resp.status_code == 201, disp_resp.text
    dispenser = disp_resp.json()

    nozzle_resp = client.post(
        f"{P}/nozzles/dispensers/{dispenser['uuid']}/nozzles",
        headers=auth_headers,
        json={
            "name": "Nozzle DC-P1",
            "fuel_type": "PETROL",
            "tank_uuid": tank["uuid"],
            "last_reading": 1000.0,
        },
    )
    assert nozzle_resp.status_code == 201, nozzle_resp.text
    nozzle = nozzle_resp.json()

    # 3. Record nozzle readings for day_1, day_2, and today (100L each day)
    # Also simulate 3 consecutive CRITICAL physical dips (>1% loss on 5000L => >50L off)
    for idx, d in enumerate([day_1, day_2, today], start=1):
        opening = 1000.0 + (idx - 1) * 100.0
        closing = opening + 100.0
        r_resp = client.post(
            f"{P}/nozzles/readings/bulk",
            headers=auth_headers,
            json={
                "reading_date": d.isoformat(),
                "readings": [
                    {
                        "nozzle_uuid": nozzle["uuid"],
                        "opening_reading": opening,
                        "closing_reading": closing,
                        "testing_liters": 0.0,
                        "return_testing_to_storage": True,
                    }
                ],
            },
        )
        assert r_resp.status_code == 201, r_resp.text

        # Record physical dip that shows 80L unexplained loss each day
        daily_resp = client.get(
            f"{P}/stock-variances/daily",
            headers=auth_headers,
            params={"variance_date": d.isoformat()},
        )
        assert daily_resp.status_code == 200, daily_resp.text
        tank_row = next(item for item in daily_resp.json()["items"] if item["tank_uuid"] == tank["uuid"])
        dip_val = round(tank_row["book_stock"] - 80.0, 2)

        dip_resp = client.post(
            f"{P}/stock-variances/dips",
            headers=auth_headers,
            json={
                "variance_date": d.isoformat(),
                "dips": [{"tank_uuid": tank["uuid"], "physical_dip": dip_val}],
            },
        )
        assert dip_resp.status_code == 200, dip_resp.text
        updated_row = next(item for item in dip_resp.json()["items"] if item["tank_uuid"] == tank["uuid"])
        assert updated_row["status"] == "CRITICAL"
        assert updated_row["variance_liters"] == -80.0

    # Verify 3-day consecutive critical trend alert fires
    alerts_resp = client.get(
        f"{P}/stock-variances/alerts",
        headers=auth_headers,
        params={"as_of_date": today.isoformat()},
    )
    assert alerts_resp.status_code == 200, alerts_resp.text
    alerts = alerts_resp.json()
    assert any(a["tank_uuid"] == tank["uuid"] and a["consecutive_critical_days"] >= 3 for a in alerts)

    # 4. Create vouchers for today: 70L CASH (₹7000) + 20L UPI (₹2000) + 10L CREDIT (₹1000) = ₹10000
    for inv, mode, qty, cust in [
        ("DC-CASH-1", "CASH", "70.0", None),
        ("DC-UPI-1", "UPI", "20.0", None),
        ("DC-CRED-1", "CREDIT", "10.0", customer["uuid"]),
    ]:
        v_resp = client.post(
            f"{P}/vouchers",
            headers=auth_headers,
            json={
                "invoice_number": inv,
                "invoice_date": today.isoformat(),
                "customer_uuid": cust,
                "fuel_type": "PETROL",
                "quantity_liters": qty,
                "rate_per_liter": "100.00",
                "total_amount": str(float(qty) * 100.0),
                "payment_mode": mode,
            },
        )
        assert v_resp.status_code == 201, v_resp.text

    # 5. Record a cash expense of ₹500 for today
    exp_resp = client.post(
        f"{P}/income",
        headers=auth_headers,
        json={
            "kind": "EXPENSE",
            "income_date": today.isoformat(),
            "description": "Generator Diesel & Tea",
            "amount": "500.00",
            "category": "Misc",
            "payment_mode": "CASH",
        },
    )
    assert exp_resp.status_code == 201, exp_resp.text

    # 6. Fetch Day Closing Draft
    draft_resp = client.get(
        f"{P}/day-closings/draft",
        headers=auth_headers,
        params={"date": today.isoformat()},
    )
    assert draft_resp.status_code == 200, draft_resp.text
    draft = draft_resp.json()
    assert Decimal(str(draft["gross_meter_sales"])) >= Decimal("10000.00")
    assert Decimal(str(draft["cash_sales"])) >= Decimal("7000.00")
    assert Decimal(str(draft["upi_sales"])) >= Decimal("2000.00")
    assert Decimal(str(draft["credit_sales"])) >= Decimal("1000.00")
    assert Decimal(str(draft["cash_expenses"])) >= Decimal("500.00")
    assert any(w["type"] == "STOCK_LOSS_TREND" for w in draft["warnings"])

    # 7. Save & Close Day: physical cash counted = expected - 100 (₹100 shortage)
    expected_cash = (
        Decimal(str(draft["opening_float"]))
        + Decimal(str(draft["cash_sales"]))
        - Decimal(str(draft["cash_expenses"]))
        - Decimal("1000.00")
    )
    counted = expected_cash - Decimal("100.00")

    close_resp = client.post(
        f"{P}/day-closings",
        headers=auth_headers,
        json={
            "closing_date": today.isoformat(),
            "physical_cash_counted": str(counted),
            "cash_to_next_day": "1000.00",
            "notes": "Night closing verified",
        },
    )
    assert close_resp.status_code == 201, close_resp.text
    closed = close_resp.json()
    assert closed["status"] == "LOCKED"
    assert Decimal(str(closed["variance"])) == Decimal("-100.00")

    # 8. Verify locked day blocks new vouchers on closed date (409)
    blocked_resp = client.post(
        f"{P}/vouchers",
        headers=auth_headers,
        json={
            "invoice_number": "DC-BLOCKED-1",
            "invoice_date": today.isoformat(),
            "fuel_type": "PETROL",
            "quantity_liters": "10.0",
            "rate_per_liter": "100.00",
            "total_amount": "1000.00",
            "payment_mode": "CASH",
        },
    )
    assert blocked_resp.status_code == 409, blocked_resp.text

    # 9. Reopen day closing and verify voucher creation succeeds again
    reopen_resp = client.post(
        f"{P}/day-closings/{closed['uuid']}/reopen",
        headers=auth_headers,
    )
    assert reopen_resp.status_code == 200, reopen_resp.text
    assert reopen_resp.json()["status"] == "DRAFT"

    unblocked_resp = client.post(
        f"{P}/vouchers",
        headers=auth_headers,
        json={
            "invoice_number": "DC-UNBLOCKED-1",
            "invoice_date": today.isoformat(),
            "fuel_type": "PETROL",
            "quantity_liters": "10.0",
            "rate_per_liter": "100.00",
            "total_amount": "1000.00",
            "payment_mode": "CASH",
        },
    )
    assert unblocked_resp.status_code == 201, unblocked_resp.text


def test_closing_rate_change_testing_rollover_upi_dues_and_admin_reopen(
    client, auth_headers, db_session, customer
):
    """Covers mid-day 6 AM rate change, testing litres, meter rollover, UPI dues collection
    expected-cash separation, and Admin-only day reopen with bank reversal + reason."""
    from app.core.enums import UserRole
    from app.core.security import hash_password
    from app.models.pump import Pump
    from app.models.user import User
    from app.models.user_pump_access import UserPumpAccess

    target = date.today() - timedelta(days=60)
    day_before = target - timedelta(days=1)

    # 1. Seed bank account & rate change at 06:00 IST (00:30 UTC on target)
    ba = client.post(
        f"{P}/bank-accounts",
        headers=auth_headers,
        json={
            "account_name": "SBI Closing Test",
            "bank_name": "SBI",
            "account_type": "CURRENT",
            "opening_balance": "10000.00",
        },
    ).json()

    client.post(
        f"{P}/price-schedules",
        headers=auth_headers,
        json={
            "fuel_type": "DIESEL",
            "rate": "90.00",
            "effective_from": datetime(
                day_before.year, day_before.month, day_before.day, 0, 0, tzinfo=timezone.utc
            ).isoformat(),
        },
    )
    client.post(
        f"{P}/price-schedules",
        headers=auth_headers,
        json={
            "fuel_type": "DIESEL",
            "rate": "95.00",
            "effective_from": datetime(
                target.year, target.month, target.day, 0, 30, tzinfo=timezone.utc
            ).isoformat(),
        },
    )

    tank = client.post(
        f"{P}/tanks",
        headers=auth_headers,
        json={
            "name": "Phase3 Diesel Tank",
            "fuel_type": "DIESEL",
            "capacity_liters": 20000.0,
            "current_stock_liters": 10000.0,
        },
    ).json()
    disp = client.post(
        f"{P}/nozzles/dispensers",
        headers=auth_headers,
        json={"name": "Dispenser P3", "status": "ACTIVE"},
    ).json()
    # Two nozzles: N1 tests 6 AM mid-day rate change + testing liters; N2 tests meter rollover (meter_capacity=1000)
    n1 = client.post(
        f"{P}/nozzles/dispensers/{disp['uuid']}/nozzles",
        headers=auth_headers,
        json={
            "name": "N-Rate6AM",
            "fuel_type": "DIESEL",
            "tank_uuid": tank["uuid"],
            "last_reading": 1000.0,
        },
    ).json()
    n2 = client.post(
        f"{P}/nozzles/dispensers/{disp['uuid']}/nozzles",
        headers=auth_headers,
        json={
            "name": "N-Rollover",
            "fuel_type": "DIESEL",
            "tank_uuid": tank["uuid"],
            "last_reading": 990.0,
            "meter_capacity": 1000.0,
        },
    ).json()

    # Post bulk readings:
    # N1: open 1000, interim 6am = 1040 (40L @ ₹90 = ₹3600), close 1105 with 5L testing (60L net @ ₹95 = ₹5700) => ₹9300, 100L net
    # N2: open 990, close 10 with rollover (20L gross, 0 testing @ ₹95 = ₹1900), 20L net
    # Total meter sales = ₹11,200, tank deducted by 120L -> 9880L
    bulk_resp = client.post(
        f"{P}/nozzles/readings/bulk",
        headers=auth_headers,
        json={
            "reading_date": target.isoformat(),
            "readings": [
                {
                    "nozzle_uuid": n1["uuid"],
                    "opening_reading": 1000.0,
                    "interim_6am_reading": 1040.0,
                    "closing_reading": 1105.0,
                    "testing_liters": 5.0,
                    "return_testing_to_storage": True,
                },
                {
                    "nozzle_uuid": n2["uuid"],
                    "opening_reading": 990.0,
                    "closing_reading": 10.0,
                    "testing_liters": 0.0,
                    "is_rollover": True,
                    "return_testing_to_storage": True,
                },
            ],
        },
    )
    assert bulk_resp.status_code == 201, bulk_resp.text

    tanks_after = client.get(f"{P}/tanks", headers=auth_headers).json()
    p3_tank = next(t for t in tanks_after if t["uuid"] == tank["uuid"])
    assert p3_tank["current_stock_liters"] == 9880.0

    # 2. Seed UPI dues collection on target date (recovering customer's opening balance, NOT fuel sale)
    pay_resp = client.post(
        f"{P}/payments",
        headers=auth_headers,
        json={
            "customer_uuid": customer["uuid"],
            "amount": "500.00",
            "payment_mode": "UPI",
            "payment_date": target.isoformat(),
            "bank_account_uuid": ba["uuid"],
        },
    )
    assert pay_resp.status_code == 201, pay_resp.text

    # 3. Record today's vouchers: ₹1,900 UPI fuel + ₹1,000 CASH fuel; remaining ₹8,300 is unbilled cash fuel
    for inv, mode, qty, rate, amt in [
        (f"P3-UPI-{target.strftime('%Y%m%d')}", "UPI", "20.0", "95.00", "1900.00"),
        (f"P3-CASH-{target.strftime('%Y%m%d')}", "CASH", "10.0", "100.00", "1000.00"),
    ]:
        vr = client.post(
            f"{P}/vouchers",
            headers=auth_headers,
            json={
                "invoice_number": inv,
                "invoice_date": target.isoformat(),
                "fuel_type": "DIESEL",
                "quantity_liters": qty,
                "rate_per_liter": rate,
                "total_amount": amt,
                "payment_mode": mode,
                **({"bank_account_uuid": ba["uuid"]} if mode == "UPI" else {}),
            },
        )
        assert vr.status_code == 201, vr.text

    snap = client.get(
        f"{P}/pipeline/snapshot?target_date={target.isoformat()}",
        headers=auth_headers,
    ).json()
    assert Decimal(str(snap["meters"]["gross_meter_sales"])) == Decimal("11200.00")
    assert Decimal(str(snap["digital_collections"]["credit_payments_digital"])) == Decimal("500.00")
    assert Decimal(str(snap["vouchers"]["unbilled_cash_fuel"])) == Decimal("8300.00")
    # UPI dues ₹500 must NOT inflate or reduce drawer cash; drawer cash = opening_float(0) + cash(1000) + unbilled(8300) = 9300
    assert Decimal(str(snap["cash_proof"]["expected_drawer_cash"])) == Decimal("9300.00")

    # 4. Close day with auto_balance_cash=True and verify bank synced + balance
    bal_before_close = Decimal(
        str(
            next(
                a["current_balance"]
                for a in client.get(f"{P}/bank-accounts", headers=auth_headers).json()
                if a["uuid"] == ba["uuid"]
            )
        )
    )
    close_resp = client.post(
        f"{P}/day-closings",
        headers=auth_headers,
        json={
            "closing_date": target.isoformat(),
            "notes_500": 18,
            "notes_100": 3,
            "cash_to_next_day": "0.00",
            "auto_balance_cash": True,
            "settlement_bank_account_uuid": ba["uuid"],
            "cash_deposited_to_bank": "5000.00",
        },
    )
    assert close_resp.status_code == 201, close_resp.text
    closed = close_resp.json()
    assert Decimal(str(closed["expected_cash"])) == Decimal("9300.00")

    # 5. Manager cannot reopen (403); Admin reopens with reason and bank balance reverses cleanly
    mgr = db_session.query(User).filter(User.username == "p3_mgr").first()
    if not mgr:
        mgr = User(
            username="p3_mgr",
            full_name="Phase3 Manager",
            password_hash=hash_password("mgr12345"),
            role=UserRole.MANAGER,
            is_active=True,
        )
        db_session.add(mgr)
        db_session.commit()
        db_session.refresh(mgr)
        pump = db_session.query(Pump).first()
        db_session.add(UserPumpAccess(user_id=mgr.id, pump_id=pump.id))
        db_session.commit()
    mgr_token = client.post(
        f"{P}/auth/login", json={"username": "p3_mgr", "password": "mgr12345"}
    ).json()["access_token"]
    mgr_headers = {**auth_headers, "Authorization": f"Bearer {mgr_token}"}

    denied = client.post(f"{P}/day-closings/{closed['uuid']}/reopen", headers=mgr_headers)
    assert denied.status_code == 403

    reopened = client.post(
        f"{P}/day-closings/{closed['uuid']}/reopen",
        headers=auth_headers,
        params={"reason": "Late tanker invoice update"},
    )
    assert reopened.status_code == 200
    assert reopened.json()["status"] == "DRAFT"

    bal_after_reopen = Decimal(
        str(
            next(
                a["current_balance"]
                for a in client.get(f"{P}/bank-accounts", headers=auth_headers).json()
                if a["uuid"] == ba["uuid"]
            )
        )
    )
    assert bal_after_reopen == bal_before_close

    # 6. Re-closing after reopen with auto_balance_cash=True MUST NOT hit unique constraint (500)
    reclose_resp = client.post(
        f"{P}/day-closings",
        headers=auth_headers,
        json={
            "closing_date": target.isoformat(),
            "notes_500": 18,
            "notes_100": 3,
            "cash_to_next_day": "0.00",
            "auto_balance_cash": True,
            "settlement_bank_account_uuid": ba["uuid"],
        },
    )
    assert reclose_resp.status_code == 201, reclose_resp.text
    assert Decimal(str(reclose_resp.json()["expected_cash"])) == Decimal("9300.00")

    # 7. A second pump locking the EXACT SAME date with auto_balance_cash=True MUST NOT collide
    pumps = client.get(f"{P}/pumps", headers=auth_headers).json()
    if len(pumps) >= 2:
        h2 = {**auth_headers, "X-Pump-UUID": pumps[1]["uuid"]}
        tank2 = client.post(
            f"{P}/tanks",
            headers=h2,
            json={"name": "P2 Tank", "fuel_type": "DIESEL", "capacity_liters": 20000, "current_stock_liters": 5000},
        ).json()
        disp2 = client.post(f"{P}/nozzles/dispensers", headers=h2, json={"name": "P2 Disp"}).json()
        noz2 = client.post(
            f"{P}/nozzles/dispensers/{disp2['uuid']}/nozzles",
            headers=h2,
            json={"name": "P2 N1", "fuel_type": "DIESEL", "tank_uuid": tank2["uuid"], "last_reading": 100},
        ).json()
        assert client.post(
            f"{P}/nozzles/readings/bulk",
            headers=h2,
            json={
                "reading_date": target.isoformat(),
                "readings": [{"nozzle_uuid": noz2["uuid"], "opening_reading": 100, "closing_reading": 150}],
            },
        ).status_code == 201
        close_p2 = client.post(
            f"{P}/day-closings",
            headers=h2,
            json={"closing_date": target.isoformat(), "physical_cash_counted": 0, "auto_balance_cash": True},
        )
        assert close_p2.status_code == 201, close_p2.text

        # 8. Option 1: Edit Cash Balance on an unlocked day BEFORE locking -> Lock Day posts
        #    CASH-SUM unbilled fuel sales, yet closing Cash Available MUST stay at exact target!
        d_opt1 = (target + timedelta(days=1)).isoformat()
        assert client.post(
            f"{P}/nozzles/readings/bulk",
            headers=h2,
            json={
                "reading_date": d_opt1,
                "readings": [{"nozzle_uuid": noz2["uuid"], "opening_reading": 150, "closing_reading": 250}],
            },
        ).status_code == 201
        r_set = client.post(
            f"{P}/bank-accounts/adjust-cash",
            headers=h2,
            json={"target_amount": 509210, "adjustment_date": d_opt1, "reason": "Real counted cash"},
        )
        assert r_set.status_code == 200, r_set.text
        assert Decimal(str(r_set.json()["total_cash_available"])) == Decimal("509210.00")

        r_lock_opt1 = client.post(
            f"{P}/day-closings",
            headers=h2,
            json={"closing_date": d_opt1, "physical_cash_counted": 509210, "auto_balance_cash": True},
        )
        assert r_lock_opt1.status_code == 201, r_lock_opt1.text
        s_after_lock = client.get(
            f"{P}/bank-accounts/summary", headers=h2, params={"as_of": d_opt1}
        ).json()
        assert Decimal(str(s_after_lock["total_cash_available"])) == Decimal("509210.00")
