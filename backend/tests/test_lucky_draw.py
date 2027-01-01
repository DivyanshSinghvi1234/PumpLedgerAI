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
    assert draw.json()["status"] == "review"
    winners = draw.json()["winners"]
    assert len(winners) == 3
    winner_phones = [w["phone"] for w in winners]
    # Strictly unique phones: nobody wins twice even with 100 coupons!
    assert len(set(winner_phones)) == 3
    assert set(winner_phones) == {"9829066661", "9829066662", "9829066663"}

    # While in private review, public endpoints MUST NOT leak winners!
    pub_review = client.get(f"{P}/public/current", params={"slug": camp["slug"]})
    assert pub_review.status_code == 200
    assert pub_review.json()["campaign"]["status"] == "review"
    assert pub_review.json()["winners"] == []
    lookup_review = client.post(
        f"{P}/public/lookup",
        json={"phone": winner_phones[0], "slug": camp["slug"]},
    )
    assert lookup_review.status_code == 200
    assert lookup_review.json()["won_prize"] is None

    # Cannot re-run full /draw during review
    reroll_all = client.post(f"{P}/campaigns/{camp['uuid']}/draw", headers=admin_headers)
    assert reroll_all.status_code == 409

    # Finalize publishes winners publicly and locks forever
    fin = client.post(f"{P}/campaigns/{camp['uuid']}/finalize", headers=admin_headers)
    assert fin.status_code == 200, fin.text
    assert fin.json()["status"] == "completed"

    # Cannot re-roll or re-finalize after completion
    assert client.post(
        f"{P}/winners/{winners[0]['uuid']}/reroll",
        headers=admin_headers,
        json={"reason": "Too late"},
    ).status_code == 409
    assert client.post(f"{P}/campaigns/{camp['uuid']}/draw", headers=admin_headers).status_code == 409
    assert client.post(f"{P}/campaigns/{camp['uuid']}/finalize", headers=admin_headers).status_code == 409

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


def test_reroll_single_winner_disqualifies_old_phone(client, admin_headers):
    camp = _create_campaign(client, admin_headers, daily_fill_cap_per_phone=0)
    for phone in ("9829090001", "9829090002", "9829090003"):
        r = client.post(
            f"{P}/entries",
            headers=admin_headers,
            json={
                "phone": phone,
                "fuel_type": "PETROL",
                "amount": 200,
                "campaign_uuid": camp["uuid"],
            },
        )
        assert r.status_code == 201
    pr = client.post(
        f"{P}/campaigns/{camp['uuid']}/prizes",
        headers=admin_headers,
        json={"rank": 1, "title": "Cash Prize", "value": 2000},
    )
    assert pr.status_code == 201

    draw = client.post(f"{P}/campaigns/{camp['uuid']}/draw", headers=admin_headers)
    assert draw.status_code == 200
    first_winner = draw.json()["winners"][0]
    old_phone = first_winner["phone"]

    # Re-roll #1 with mismatch reason
    rr = client.post(
        f"{P}/winners/{first_winner['uuid']}/reroll",
        headers=admin_headers,
        json={"reason": "Staff relative on CCTV"},
    )
    assert rr.status_code == 200, rr.text
    assert rr.json()["disqualified_phone"] == old_phone
    assert rr.json()["phone"] != old_phone

    # Disqualified phone is now in exclusions
    stats = client.get(f"{P}/campaigns/{camp['uuid']}/stats", headers=admin_headers).json()
    excl_phones = {x["phone"] for x in stats["exclusions"]}
    assert old_phone in excl_phones

    # Still hidden publicly until finalize
    pub_before = client.get(f"{P}/public/current", params={"slug": camp["slug"]}).json()
    assert pub_before["winners"] == []

    # Finalize exposes the replacement winner publicly
    fin = client.post(f"{P}/campaigns/{camp['uuid']}/finalize", headers=admin_headers)
    assert fin.status_code == 200
    pub_after = client.get(f"{P}/public/current", params={"slug": camp["slug"]}).json()
    assert len(pub_after["winners"]) == 1
    assert pub_after["winners"][0]["winning_coupon"] == rr.json()["winning_coupon"]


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


def test_public_history_winner_photo_and_delete_campaign(client, admin_headers, operator_headers):
    from pathlib import Path

    # Minimal valid 1x1 PNG bytes
    valid_png = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
        b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0"
        b"\x00\x00\x03\x01\x01\x00\xc9\xfe\x92\xef\x00\x00\x00\x00IEND\xaeB`\x82"
    )

    old_camp = _create_campaign(client, admin_headers, name="Old Completed Draw")
    client.post(
        f"{P}/campaigns/{old_camp['uuid']}/prizes",
        headers=admin_headers,
        json={"rank": 1, "title": "Gold Coin", "value": 2000},
    )
    client.post(
        f"{P}/entries",
        headers=admin_headers,
        json={
            "phone": "9829099901",
            "name": "Winner One",
            "fuel_type": "PETROL",
            "amount": 200,
            "campaign_uuid": old_camp["uuid"],
        },
    )
    draw_res = client.post(f"{P}/campaigns/{old_camp['uuid']}/draw", headers=admin_headers)
    assert draw_res.status_code == 200, draw_res.text
    winner_uuid = draw_res.json()["winners"][0]["uuid"]

    # Operator cannot upload winner photo or delete campaign
    assert (
        client.post(
            f"{P}/winners/{winner_uuid}/photo",
            headers=operator_headers,
            files={"file": ("w.png", valid_png, "image/png")},
        ).status_code
        == 403
    )
    assert client.delete(f"{P}/campaigns/{old_camp['uuid']}", headers=operator_headers).status_code == 403

    # Fake image content rejected
    bad_up = client.post(
        f"{P}/winners/{winner_uuid}/photo",
        headers=admin_headers,
        files={"file": ("fake.png", b"not-a-real-image", "image/png")},
    )
    assert bad_up.status_code == 400

    # Valid PNG uploaded
    up = client.post(
        f"{P}/winners/{winner_uuid}/photo",
        headers=admin_headers,
        files={"file": ("winner1.png", valid_png, "image/png")},
    )
    assert up.status_code == 200, up.text
    stored_photo = up.json()["photo_url"]
    assert stored_photo

    # Finalize old draw
    fin = client.post(f"{P}/campaigns/{old_camp['uuid']}/finalize", headers=admin_headers)
    assert fin.status_code == 200, fin.text

    # Create a brand-new active campaign — public current switches to the new one...
    new_camp = _create_campaign(client, admin_headers, name="New Active Draw")
    cur = client.get(f"{P}/public/current").json()
    assert cur["campaign"]["slug"] == new_camp["slug"]

    # ...yet previous draw + masked winner + photo remain visible in /public/history!
    hist = client.get(f"{P}/public/history", params={"slug": new_camp["slug"]})
    assert hist.status_code == 200, hist.text
    draws = hist.json()["draws"]
    old_row = next((d for d in draws if d["slug"] == old_camp["slug"]), None)
    assert old_row is not None
    assert len(old_row["winners"]) == 1
    assert old_row["winners"][0]["masked_phone"] == "******9901"
    assert "name" not in old_row["winners"][0]
    assert old_row["winners"][0]["photo_url"] == stored_photo

    # Delete winner photo works
    del_photo = client.delete(f"{P}/winners/{winner_uuid}/photo", headers=admin_headers)
    assert del_photo.status_code == 204
    cur_old = client.get(f"{P}/public/current", params={"slug": old_camp["slug"]}).json()
    assert cur_old["winners"][0]["photo_url"] is None
    if stored_photo and not stored_photo.startswith("http"):
        assert not Path(stored_photo).exists()

    # Re-upload then delete whole campaign (must cascade & remove local photo)
    up2 = client.post(
        f"{P}/winners/{winner_uuid}/photo",
        headers=admin_headers,
        files={"file": ("winner1b.png", valid_png, "image/png")},
    )
    assert up2.status_code == 200
    stored_photo2 = up2.json()["photo_url"]

    del_camp = client.delete(f"{P}/campaigns/{old_camp['uuid']}", headers=admin_headers)
    assert del_camp.status_code == 204
    assert client.get(f"{P}/campaigns/{old_camp['uuid']}/stats", headers=admin_headers).status_code == 404
    if stored_photo2 and not stored_photo2.startswith("http"):
        assert not Path(stored_photo2).exists()

    hist_after = client.get(f"{P}/public/history", params={"slug": new_camp["slug"]}).json()["draws"]
    assert all(d["slug"] != old_camp["slug"] for d in hist_after)


def test_prize_presets_and_bulk_apply(client, admin_headers, operator_headers):
    preset_payload = {
        "name": "Diwali ₹3,500",
        "prizes": [
            {"rank": 1, "title": "1st Prize", "value": 2000},
            {"rank": 2, "title": "2nd Prize", "value": 1000},
            {"rank": 3, "title": "3rd Prize", "value": 500},
        ],
    }
    # Operator blocked
    assert client.post(f"{P}/prize-presets", headers=operator_headers, json=preset_payload).status_code == 403
    assert client.get(f"{P}/prize-presets", headers=operator_headers).status_code == 403

    created = client.post(f"{P}/prize-presets", headers=admin_headers, json=preset_payload)
    assert created.status_code == 201, created.text
    preset = created.json()
    assert preset["total_winners"] == 3
    assert preset["total_value"] == 3500.0

    listed = client.get(f"{P}/prize-presets", headers=admin_headers)
    assert listed.status_code == 200
    assert any(p["id"] == preset["id"] for p in listed.json())

    camp = _create_campaign(client, admin_headers, name="Preset Target Draw")
    # Apply preset
    ap = client.post(
        f"{P}/campaigns/{camp['uuid']}/apply-prizes",
        headers=admin_headers,
        json={"prizes": preset["prizes"], "replace": True},
    )
    assert ap.status_code == 201, ap.text
    assert ap.json()["added"] == 3

    # Append 2 more via bulk range
    ap2 = client.post(
        f"{P}/campaigns/{camp['uuid']}/apply-prizes",
        headers=admin_headers,
        json={
            "prizes": [
                {"rank": 4, "title": "Cash Prize #4", "value": 100},
                {"rank": 5, "title": "Cash Prize #5", "value": 100},
            ],
            "replace": False,
        },
    )
    assert ap2.status_code == 201
    stats = client.get(f"{P}/campaigns/{camp['uuid']}/stats", headers=admin_headers).json()
    assert len(stats["prizes"]) == 5

    # Campaign list reports prize_count, total_prize_value, created_at
    c_list = client.get(f"{P}/campaigns", headers=admin_headers).json()
    row = next(c for c in c_list if c["uuid"] == camp["uuid"])
    assert row["prize_count"] == 5
    assert row["total_prize_value"] == 3700.0
    assert row["created_at"]

    # Edit single prize inline
    first_prize = stats["prizes"][0]
    ep = client.patch(
        f"{P}/prizes/{first_prize['uuid']}",
        headers=admin_headers,
        json={"rank": 1, "title": "Bumper Cash", "value": 2500},
    )
    assert ep.status_code == 200, ep.text
    assert ep.json()["title"] == "Bumper Cash"
    assert ep.json()["value"] == 2500.0

    # Edit preset
    upd_preset = client.patch(
        f"{P}/prize-presets/{preset['id']}",
        headers=admin_headers,
        json={
            "name": "Diwali ₹4,000",
            "prizes": [{"rank": 1, "title": "Grand Prize", "value": 4000}],
        },
    )
    assert upd_preset.status_code == 200, upd_preset.text
    assert upd_preset.json()["total_value"] == 4000.0

    # Clear all prizes
    assert client.delete(f"{P}/campaigns/{camp['uuid']}/prizes", headers=admin_headers).status_code == 204
    assert client.get(f"{P}/campaigns/{camp['uuid']}/stats", headers=admin_headers).json()["prizes"] == []

    # Delete preset works
    assert client.delete(f"{P}/prize-presets/{preset['id']}", headers=admin_headers).status_code == 204
    listed_after = client.get(f"{P}/prize-presets", headers=admin_headers).json()
    assert all(p["id"] != preset["id"] for p in listed_after)


def test_whatsapp_url_validation_exclusion_lock_and_pool_hash_refresh(client, admin_headers):
    # Reject unsafe URL schemes on create & update, allow valid https:// WhatsApp Channel link
    bad_create = client.post(
        f"{P}/campaigns",
        headers=admin_headers,
        json={"name": "XSS Check", "whatsapp_channel_url": "javascript:alert(1)"},
    )
    assert bad_create.status_code == 422

    camp = _create_campaign(
        client,
        admin_headers,
        name="Integrity Check Draw",
        whatsapp_channel_url="https://whatsapp.com/channel/0029VaTest",
    )
    assert camp["whatsapp_channel_url"] == "https://whatsapp.com/channel/0029VaTest"
    assert (
        client.patch(
            f"{P}/campaigns/{camp['uuid']}",
            headers=admin_headers,
            json={"whatsapp_channel_url": "javascript:alert(1)"},
        ).status_code
        == 422
    )

    excl = client.post(
        f"{P}/campaigns/{camp['uuid']}/exclusions",
        headers=admin_headers,
        json={"phone": "9999912345", "label": "Staff"},
    )
    assert excl.status_code == 201
    excl_uuid = excl.json()["uuid"]

    client.post(
        f"{P}/campaigns/{camp['uuid']}/prizes",
        headers=admin_headers,
        json={"rank": 1, "title": "Prize 1", "value": 500},
    )
    client.post(
        f"{P}/entries",
        headers=admin_headers,
        json={"phone": "9829012341", "fuel_type": "PETROL", "amount": 200, "campaign_uuid": camp["uuid"]},
    )

    # Freeze -> unfreeze clears stale hash -> add entry -> draw recomputes fresh hash
    frz = client.post(f"{P}/campaigns/{camp['uuid']}/freeze", headers=admin_headers)
    assert frz.status_code == 200
    old_hash = frz.json()["pool_hash"]

    unfrz = client.patch(f"{P}/campaigns/{camp['uuid']}", headers=admin_headers, json={"status": "active"})
    assert unfrz.status_code == 200
    assert unfrz.json()["pool_hash"] is None

    client.post(
        f"{P}/entries",
        headers=admin_headers,
        json={"phone": "9829012342", "fuel_type": "PETROL", "amount": 200, "campaign_uuid": camp["uuid"]},
    )
    draw = client.post(f"{P}/campaigns/{camp['uuid']}/draw", headers=admin_headers)
    assert draw.status_code == 200
    assert draw.json()["pool_hash"] != old_hash

    # Exclusions locked during review
    assert (
        client.post(
            f"{P}/campaigns/{camp['uuid']}/exclusions",
            headers=admin_headers,
            json={"phone": "9829012341", "label": "Tamper"},
        ).status_code
        == 409
    )
    assert client.delete(f"{P}/exclusions/{excl_uuid}", headers=admin_headers).status_code == 409

    # Finalize -> exclusions stay locked after completion
    assert client.post(f"{P}/campaigns/{camp['uuid']}/finalize", headers=admin_headers).status_code == 200
    assert (
        client.post(
            f"{P}/campaigns/{camp['uuid']}/exclusions",
            headers=admin_headers,
            json={"phone": "9829012342", "label": "Tamper"},
        ).status_code
        == 409
    )
    assert client.delete(f"{P}/exclusions/{excl_uuid}", headers=admin_headers).status_code == 409


def test_history_slug_isolation_draw_order_claimed_at_and_entries_pagination(client, admin_headers):
    camp = _create_campaign(client, admin_headers, name="Draw Order & Pagination")
    # Rank 1 revealed LAST (draw_order=2), Rank 2 revealed FIRST (draw_order=1)
    assert (
        client.post(
            f"{P}/campaigns/{camp['uuid']}/prizes",
            headers=admin_headers,
            json={"rank": 1, "title": "Grand Prize", "value": 5000, "draw_order": 2},
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"{P}/campaigns/{camp['uuid']}/prizes",
            headers=admin_headers,
            json={"rank": 2, "title": "Runner-Up", "value": 1000, "draw_order": 1},
        ).status_code
        == 201
    )
    for phone in ("9829020001", "9829020002", "9829020003"):
        assert (
            client.post(
                f"{P}/entries",
                headers=admin_headers,
                json={"phone": phone, "fuel_type": "PETROL", "amount": 200, "campaign_uuid": camp["uuid"]},
            ).status_code
            == 201
        )

    # Paginated entries endpoint + entries_total in stats
    stats = client.get(f"{P}/campaigns/{camp['uuid']}/stats", headers=admin_headers).json()
    assert stats["entries_total"] == 3
    page = client.get(
        f"{P}/campaigns/{camp['uuid']}/entries",
        headers=admin_headers,
        params={"offset": 1, "limit": 2},
    ).json()
    assert page["total"] == 3
    assert len(page["entries"]) == 2

    # Draw & finalize -> public winner reveal respects draw_order (#2 first, #1 last)
    draw = client.post(f"{P}/campaigns/{camp['uuid']}/draw", headers=admin_headers).json()
    assert client.post(f"{P}/campaigns/{camp['uuid']}/finalize", headers=admin_headers).status_code == 200
    pub = client.get(f"{P}/public/current", params={"slug": camp["slug"]}).json()
    assert [w["rank"] for w in pub["winners"]] == [2, 1]

    # Resetting claimed -> pending clears claimed_at
    w_uuid = draw["winners"][0]["uuid"]
    c1 = client.patch(
        f"{P}/winners/{w_uuid}",
        headers=admin_headers,
        json={"claim_status": "claimed", "claim_notes": "ID checked"},
    ).json()
    assert c1["claimed_at"] is not None
    c2 = client.patch(
        f"{P}/winners/{w_uuid}",
        headers=admin_headers,
        json={"claim_status": "pending", "claim_notes": "Reverted"},
    ).json()
    assert c2["claimed_at"] is None

    # Invalid slug in public history returns empty list (never leaks other pumps)
    assert client.get(f"{P}/public/history", params={"slug": "no-such-draw"}).json() == {"draws": []}


def test_rate_limit_prefers_proxy_headers_and_validates_ip(client, admin_headers):
    from app.api.v1.routes import lucky_draw as ld

    ld._lookup_hits.clear()
    camp = _create_campaign(client, admin_headers)
    # Spoofing X-Forwarded-For cannot bypass CF-Connecting-IP when set
    for i in range(20):
        r = client.post(
            f"{P}/public/lookup",
            headers={"CF-Connecting-IP": "203.0.113.9", "X-Forwarded-For": f"10.0.0.{i}"},
            json={"phone": "9829088889", "slug": camp["slug"]},
        )
        assert r.status_code == 200
    blocked = client.post(
        f"{P}/public/lookup",
        headers={"CF-Connecting-IP": "203.0.113.9", "X-Forwarded-For": "10.0.0.99"},
        json={"phone": "9829088889", "slug": camp["slug"]},
    )
    assert blocked.status_code == 429
    ld._lookup_hits.clear()


def test_optional_vehicle_no_internal_only(client, admin_headers):
    camp = _create_campaign(client, admin_headers, name="Vehicle Check Draw")
    r1 = client.post(
        f"{P}/entries",
        headers=admin_headers,
        json={
            "phone": "9829030001",
            "name": "Ravi",
            "vehicle_no": "rj14ab 4521",
            "fuel_type": "PETROL",
            "amount": 200,
            "campaign_uuid": camp["uuid"],
        },
    )
    assert r1.status_code == 201, r1.text
    assert r1.json()["vehicle_no"] == "RJ14AB 4521"

    r2 = client.post(
        f"{P}/entries",
        headers=admin_headers,
        json={
            "phone": "9829030002",
            "vehicle_no": " 7890 ",
            "fuel_type": "DIESEL",
            "amount": 1000,
            "campaign_uuid": camp["uuid"],
        },
    )
    assert r2.status_code == 201
    assert r2.json()["vehicle_no"] == "7890"

    # Recent + stats entries include vehicle_no
    recent = client.get(f"{P}/entries/recent", headers=admin_headers, params={"campaign_uuid": camp["uuid"]}).json()
    assert {e["vehicle_no"] for e in recent} == {"RJ14AB 4521", "7890"}

    # Draw -> admin stats winner row includes entry_vehicle_no for CCTV check
    client.post(f"{P}/campaigns/{camp['uuid']}/prizes", headers=admin_headers, json={"rank": 1, "title": "Cash", "value": 500})
    client.post(f"{P}/campaigns/{camp['uuid']}/draw", headers=admin_headers)
    stats = client.get(f"{P}/campaigns/{camp['uuid']}/stats", headers=admin_headers).json()
    assert stats["winners"][0]["entry_vehicle_no"] in {"RJ14AB 4521", "7890"}
    assert {e["vehicle_no"] for e in stats["entries"]} == {"RJ14AB 4521", "7890"}

    # Public lookup does NOT leak vehicle_no
    pub = client.post(f"{P}/public/lookup", json={"phone": "9829030001", "slug": camp["slug"]}).json()
    assert "RJ14AB 4521" not in str(pub)
    assert "vehicle_no" not in str(pub)
