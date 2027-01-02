"""Regression tests confirming customers, vehicles, and vouchers allow identical
identifiers across DIFFERENT pumps while still rejecting duplicates within the SAME pump.
"""
from __future__ import annotations

from datetime import date


def test_multipump_same_customer_vehicle_and_invoice_number(client, auth_headers):
    pumps = client.get("/api/v1/pumps", headers=auth_headers).json()
    assert len(pumps) >= 2
    ha = {**auth_headers, "X-Pump-UUID": pumps[0]["uuid"]}
    hb = {**auth_headers, "X-Pump-UUID": pumps[1]["uuid"]}

    today = date.today().isoformat()

    # 1. Same customer_code, mobile, and gst_number allowed on Pump A & Pump B
    cust_payload = {
        "customer_code": "MP-FLT-01",
        "name": "Shared Fleet Transport",
        "mobile": "9811122233",
        "gst_number": "08ABCDE1234F1Z5",
    }
    ca = client.post("/api/v1/customers", headers=ha, json=cust_payload)
    assert ca.status_code == 201, ca.text
    cb = client.post("/api/v1/customers", headers=hb, json=cust_payload)
    assert cb.status_code == 201, cb.text

    # Duplicate inside the SAME pump still rejected (409)
    ca_dup = client.post("/api/v1/customers", headers=ha, json=cust_payload)
    assert ca_dup.status_code == 409, ca_dup.text

    # 2. Same vehicle_number allowed on Pump A & Pump B
    va = client.post(
        "/api/v1/vehicles",
        headers=ha,
        json={"customer_uuid": ca.json()["uuid"], "vehicle_number": "RJ14AB9999"},
    )
    assert va.status_code == 201, va.text
    vb = client.post(
        "/api/v1/vehicles",
        headers=hb,
        json={"customer_uuid": cb.json()["uuid"], "vehicle_number": "RJ14AB9999"},
    )
    assert vb.status_code == 201, vb.text

    # Duplicate vehicle inside the SAME pump still rejected (409)
    va_dup = client.post(
        "/api/v1/vehicles",
        headers=ha,
        json={"customer_uuid": ca.json()["uuid"], "vehicle_number": "RJ14AB9999"},
    )
    assert va_dup.status_code == 409, va_dup.text

    # 3. Same bill/invoice_number on same date allowed on Pump A & Pump B
    vch_payload = {
        "invoice_number": "101",
        "invoice_date": today,
        "customer_name": "Walk-in",
        "fuel_type": "PETROL",
        "quantity_liters": 10,
        "rate_per_liter": 100,
        "total_amount": 1000,
        "payment_mode": "CASH",
    }
    va_bill = client.post("/api/v1/vouchers", headers=ha, json=vch_payload)
    assert va_bill.status_code == 201, va_bill.text
    vb_bill = client.post("/api/v1/vouchers", headers=hb, json=vch_payload)
    assert vb_bill.status_code == 201, vb_bill.text

    # Duplicate bill inside the SAME pump still rejected (409)
    va_bill_dup = client.post("/api/v1/vouchers", headers=ha, json=vch_payload)
    assert va_bill_dup.status_code == 409, va_bill_dup.text
