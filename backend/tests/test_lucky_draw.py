"""Tests for the isolated Lucky Draw module."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

P = "/api/v1/lucky-draw"


@pytest.fixture
def admin_headers(client):
    r = client.post(
        "/api/v1/auth/login", json={"username": "admin", "password": "admin123"}
    )
    assert r.status_code == 200, r.text
    token = r.json()["access_token"]
    pumps = client.get(
        "/api/v1/pumps", headers={"Authorization": f"Bearer {token}"}
    ).json()
    return {
        "Authorization": f"Bearer {token}",
        "X-Pump-UUID": pumps[0]["uuid"],
    }


@pytest.fixture
def operator_headers(client, admin_headers):
    uname = "draw_op_test"
    client.post(
        "/api/v1/users",
        headers=admin_headers,
        json={
            "username": uname,
            "full_name": "Draw Attendant",
            "password": "password123",
            "role": "OPERATOR",
        },
    )
    # Assign active pump access if endpoint exists / needed.
    pump_uuid = admin_headers["X-Pump-UUID"]
    users = client.get("/api/v1/users", headers=admin_headers).json()
    op = next((u for u in users if u["username"] == uname), None)
    if op:
        r_acc = client.put(
            f"/api/v1/pumps/users/{op['uuid']}/access",
            headers=admin_headers,
            json={"pump_uuids": [pump_uuid]},
        )
        assert r_acc.status_code == 200, r_acc.text
    r = client.post(
        "/api/v1/auth/login", json={"username": uname, "password": "password123"}
    )
    assert r.status_code == 200, r.text
    return {
        "Authorization": f"Bearer {r.json()['access_token']}",
        "X-Pump-UUID": pump_uuid,
    }


def _create_campaign(client, headers, **overrides):
    now = datetime.now(timezone.utc)
    payload = {
        "name": "Diwali Bumper Draw",
        "petrol_per_coupon": 200,
        "diesel_per_coupon": 1000,
        "petrol_rate_per_litre": 100,
        "diesel_rate_per_litre": 90,
        "daily_fill_cap_per_phone": 5,
        "draw_at": (now + timedelta(days=30)).isoformat(),
        **overrides,
    }
    r = client.post(f"{P}/campaigns", headers=headers, json=payload)
    assert r.status_code == 201, r.text
    return r.json()


def test_per_bill_coupon_math_and_litres_rate(client, admin_headers):
    camp = _create_campaign(client, admin_headers)

    # User's exact example: ₹300 today (=1) + ₹300 again (=1) => 2 coupons ONLY (not 3).
    r1 = client.post(
        f"{P}/entries",
        headers=admin_headers,
        json={
            "phone": "9829011111",
            "name": "Ramesh",
            "fuel_type": "PETROL",
            "amount": 300,
            "campaign_uuid": camp["uuid"],
        },
    )
    assert r1.status_code == 201, r1.text
    assert r1.json()["coupon_count"] == 1
    assert r1.json()["total_coupons_for_phone"] == 1

    r2 = client.post(
        f"{P}/entries",
        headers=admin_headers,
        json={
            "phone": "9829011111",
            "fuel_type": "PETROL",
            "amount": 300,
            "campaign_uuid": camp["uuid"],
        },
    )
    assert r2.status_code == 201, r2.text
    assert r2.json()["coupon_count"] == 1
    assert r2.json()["total_coupons_for_phone"] == 2

    # ₹1,100 petrol => 5 coupons
    r3 = client.post(
        f"{P}/entries",
        headers=admin_headers,
        json={
            "phone": "9829022222",
            "fuel_type": "PETROL",
            "amount": 1100,
            "campaign_uuid": camp["uuid"],
        },
    )
    assert r3.status_code == 201
    assert r3.json()["coupon_count"] == 5

    # Litres * rate diesel: 22L * 95 = ₹2,090 => 2 coupons at ₹1,000/coupon
    r4 = client.post(
        f"{P}/entries",
        headers=admin_headers,
        json={
            "phone": "9829033333",
            "fuel_type": "DIESEL",
            "litres": 22,
            "rate_per_litre": 95,
            "campaign_uuid": camp["uuid"],
        },
    )
    assert r4.status_code == 201
    assert r4.json()["amount"] == 2090.0
    assert r4.json()["coupon_count"] == 2

    # Sub-threshold ₹50 petrol rejected
    r_low = client.post(
        f"{P}/entries",
        headers=admin_headers,
        json={
            "phone": "9829044444",
            "fuel_type": "PETROL",
            "amount": 50,
            "campaign_uuid": camp["uuid"],
        },
    )
    assert r_low.status_code == 400


def test_exclusions_daily_cap_and_public_privacy(client, admin_headers):
    camp = _create_campaign(client, admin_headers, daily_fill_cap_per_phone=1)

    # Excluded staff number
    ex = client.post(
        f"{P}/campaigns/{camp['uuid']}/exclusions",
        headers=admin_headers,
        json={"phone": "9999911111", "label": "Staff Raju"},
    )
    assert ex.status_code == 201
    r_ex = client.post(
        f"{P}/entries",
        headers=admin_headers,
        json={
            "phone": "9999911111",
            "fuel_type": "PETROL",
            "amount": 500,
            "campaign_uuid": camp["uuid"],
        },
    )
    assert r_ex.status_code == 400

    # Daily cap = 1
    ok = client.post(
        f"{P}/entries",
        headers=admin_headers,
        json={
            "phone": "9829055555",
            "name": "Secret Name",
            "fuel_type": "PETROL",
            "amount": 600,
            "campaign_uuid": camp["uuid"],
        },
    )
    assert ok.status_code == 201
    blocked = client.post(
        f"{P}/entries",
        headers=admin_headers,
        json={
            "phone": "9829055555",
            "fuel_type": "PETROL",
            "amount": 600,
            "campaign_uuid": camp["uuid"],
        },
    )
    assert blocked.status_code == 400

    # Public lookup works WITHOUT auth or X-Pump-UUID and leaks NO name/amount
    pub = client.post(
        f"{P}/public/lookup",
        json={"phone": "+91 98290 55555", "slug": camp["slug"]},
    )
    assert pub.status_code == 200, pub.text
    body = pub.json()
    assert body["total_coupons"] == 3
    assert "name" not in body
    assert "Secret Name" not in str(body)
    assert len(body["entries"]) == 1
    assert body["entries"][0]["slip_no"].startswith("SLIP-")
    assert body["entries"][0]["created_at"]
    assert body["entries"][0]["fuel_type"] == "PETROL"

    # Staff autocomplete DOES show name + phone (and persists across new campaigns!)
    sug = client.get(
        f"{P}/suggest", headers=admin_headers, params={"q": "sec", "campaign_uuid": camp["uuid"]}
    )
    assert sug.status_code == 200
    assert any(it["phone"] == "9829055555" for it in sug.json())

    # Create a brand new campaign -> past customer name + phone still appear in dropdown!
    camp2 = _create_campaign(client, admin_headers, name="Next Month Draw")
    sug2 = client.get(
        f"{P}/suggest", headers=admin_headers, params={"q": "sec", "campaign_uuid": camp2["uuid"]}
    )
    assert sug2.status_code == 200
    match = next((it for it in sug2.json() if it["phone"] == "9829055555"), None)
    assert match is not None
    assert match["name"] == "Secret Name"
    assert match["total_coupons"] == 0

    # Entering that phone without typing name auto-reuses the saved name!
    reused = client.post(
        f"{P}/entries",
        headers=admin_headers,
        json={
            "phone": "9829055555",
            "fuel_type": "PETROL",
            "amount": 200,
            "campaign_uuid": camp2["uuid"],
        },
    )
    assert reused.status_code == 201
    assert reused.json()["name"] == "Secret Name"


def test_one_person_max_one_prize_and_no_reroll(client, admin_headers):
    camp = _create_campaign(client, admin_headers, daily_fill_cap_per_phone=0)

    # Person A has 100 coupons; Person B has 1 coupon; Person C has 1 coupon
    client.post(
        f"{P}/entries",
        headers=admin_headers,
        json={
            "phone": "9829066661",
            "name": "Big Buyer",
            "fuel_type": "PETROL",
            "amount": 20000,
            "campaign_uuid": camp["uuid"],
        },
    )
    client.post(
        f"{P}/entries",
        headers=admin_headers,
        json={
            "phone": "9829066662",
            "name": "Small B",
            "fuel_type": "PETROL",
            "amount": 200,
            "campaign_uuid": camp["uuid"],
        },
    )
    client.post(
        f"{P}/entries",
        headers=admin_headers,
        json={
            "phone": "9829066663",
            "name": "Small C",
            "fuel_type": "PETROL",
            "amount": 200,
            "campaign_uuid": camp["uuid"],
        },
    )

    for rank, title in ((1, "Smart TV"), (2, "Mixer"), (3, "Watch")):
        pr = client.post(
            f"{P}/campaigns/{camp['uuid']}/prizes",
            headers=admin_headers,
            json={"rank": rank, "title": title, "value": 5000},
        )
        assert pr.status_code == 201

    draw = client.post(f"{P}/campaigns/{camp['uuid']}/draw", headers=admin_headers)
    assert draw.status_code == 200, draw.text
    winners = draw.json()["winners"]
    assert len(winners) == 3
    winner_phones = [w["phone"] for w in winners]
    # Strictly unique phones: nobody wins twice even with 100 coupons!
    assert len(set(winner_phones)) == 3
    assert set(winner_phones) == {"9829066661", "9829066662", "9829066663"}

    # Cannot re-roll
    reroll = client.post(f"{P}/campaigns/{camp['uuid']}/draw", headers=admin_headers)
    assert reroll.status_code == 409

    # Public current endpoint masks phone and omits name
    pub = client.get(f"{P}/public/current", params={"slug": camp["slug"]})
    assert pub.status_code == 200
    pub_winners = pub.json()["winners"]
    assert len(pub_winners) == 3
    assert all(w["masked_phone"].startswith("******") for w in pub_winners)
    assert "Big Buyer" not in str(pub_winners)
    assert "9829066661" not in str(pub_winners)

    # Admin stats include CCTV verification fields on each winner
    stats = client.get(f"{P}/campaigns/{camp['uuid']}/stats", headers=admin_headers)
    assert stats.status_code == 200
    admin_winners = stats.json()["winners"]
    assert all(w["entered_by_name"] and w["entry_created_at"] and w["entry_slip_no"] for w in admin_winners)
    assert "today_closing_sales" in stats.json()["summary"]
    assert "today_coupon_exceeds_sales" in stats.json()["summary"]


def test_operator_cannot_access_admin_draw_controls(client, admin_headers, operator_headers):
    camp = _create_campaign(client, admin_headers)

    # Operator CAN add entry
    r_ok = client.post(
        f"{P}/entries",
        headers=operator_headers,
        json={
            "phone": "9829077777",
            "fuel_type": "PETROL",
            "amount": 400,
            "campaign_uuid": camp["uuid"],
        },
    )
    assert r_ok.status_code == 201, r_ok.text

    # Operator CANNOT view admin stats or trigger draw
    assert client.get(f"{P}/campaigns/{camp['uuid']}/stats", headers=operator_headers).status_code == 403
    assert client.post(f"{P}/campaigns/{camp['uuid']}/draw", headers=operator_headers).status_code == 403


def test_public_lookup_rate_limit_uses_forwarded_ip(client, admin_headers):
    from app.api.v1.routes import lucky_draw as ld

    ld._lookup_hits.clear()
    camp = _create_campaign(client, admin_headers)
    # Two distinct client IPs behind a shared proxy should NOT block each other.
    for _ in range(20):
        r = client.post(
            f"{P}/public/lookup",
            headers={"X-Forwarded-For": "10.0.0.1, 172.16.0.1"},
            json={"phone": "9829088888", "slug": camp["slug"]},
        )
        assert r.status_code == 200
    blocked = client.post(
        f"{P}/public/lookup",
        headers={"X-Forwarded-For": "10.0.0.1, 172.16.0.1"},
        json={"phone": "9829088888", "slug": camp["slug"]},
    )
    assert blocked.status_code == 429
    other_ip = client.post(
        f"{P}/public/lookup",
        headers={"X-Forwarded-For": "10.0.0.2, 172.16.0.1"},
        json={"phone": "9829088888", "slug": camp["slug"]},
    )
    assert other_ip.status_code == 200
    ld._lookup_hits.clear()


def test_export_all_customers_csv_exceeds_top_15(client, admin_headers):
    camp = _create_campaign(client, admin_headers, daily_fill_cap_per_phone=0)
    for i in range(18):
        phone = f"98291000{i:02d}"
        name = "=CMD()" if i == 0 else f"Customer {i}"
        r = client.post(
            f"{P}/entries",
            headers=admin_headers,
            json={
                "phone": phone,
                "name": name,
                "fuel_type": "PETROL",
                "amount": 200,
                "campaign_uuid": camp["uuid"],
            },
        )
        assert r.status_code == 201, r.text

    res = client.get(f"{P}/campaigns/{camp['uuid']}/export-customers", headers=admin_headers)
    assert res.status_code == 200
    assert "text/csv" in res.headers["content-type"]
    lines = [ln for ln in res.text.strip().splitlines() if ln]
    # 1 header + all 18 unique customers (not capped at top 15!)
    assert len(lines) == 19
    # Formula-injection neutralized
    assert "'=CMD()" in res.text
