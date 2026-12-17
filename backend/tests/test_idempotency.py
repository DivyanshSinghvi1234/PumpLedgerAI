from decimal import Decimal
from app.schemas.ocr import OCRExtraction, OCRFieldConfidences
from app.services.ocr_parser import OCRParser


def test_voucher_idempotency_key_prevents_duplicates(client, auth_headers, customer):
    headers = {**auth_headers, "Idempotency-Key": "idem-voucher-001"}
    payload = {
        "invoice_number": "IDEM-INV-1",
        "invoice_date": "2026-07-10",
        "customer_uuid": customer["uuid"],
        "fuel_type": "DIESEL",
        "quantity_liters": "10",
        "rate_per_liter": "100",
        "total_amount": "1000",
        "payment_mode": "CREDIT",
    }

    r1 = client.post("/api/v1/vouchers", headers=headers, json=payload)
    assert r1.status_code == 201
    v1 = r1.json()

    # Simulated offline retry with different client invoice suffix or identical payload + same key
    r2 = client.post(
        "/api/v1/vouchers",
        headers=headers,
        json={**payload, "invoice_number": "IDEM-INV-RETRY"},
    )
    assert r2.status_code == 201
    v2 = r2.json()
    assert v2["uuid"] == v1["uuid"]

    # Balance incremented only once (1000 initial + 1000 credit = 2000)
    cust = client.get(f"/api/v1/customers/{customer['uuid']}", headers=auth_headers).json()
    assert Decimal(cust["outstanding_balance"]) == Decimal("2000.00")


def test_payment_and_fifo_idempotency_prevent_double_credit(client, auth_headers, customer):
    pay_headers = {**auth_headers, "Idempotency-Key": "idem-pay-001"}
    payload = {
        "customer_uuid": customer["uuid"],
        "amount": "200.00",
        "payment_mode": "CASH",
        "payment_date": "2026-07-10",
    }

    p1 = client.post("/api/v1/payments", headers=pay_headers, json=payload)
    assert p1.status_code == 201
    p2 = client.post("/api/v1/payments", headers=pay_headers, json=payload)
    assert p2.status_code == 201
    assert p2.json()["uuid"] == p1.json()["uuid"]

    cust_after_pay = client.get(f"/api/v1/customers/{customer['uuid']}", headers=auth_headers).json()
    assert Decimal(cust_after_pay["outstanding_balance"]) == Decimal("800.00")

    # Seed an unpaid credit voucher so FIFO allocation actually commits a settlement & payment
    cv = client.post(
        "/api/v1/vouchers",
        headers=auth_headers,
        json={
            "invoice_number": "IDEM-FIFO-V1",
            "invoice_date": "2026-07-10",
            "customer_uuid": customer["uuid"],
            "fuel_type": "DIESEL",
            "quantity_liters": "3",
            "rate_per_liter": "100",
            "total_amount": "300",
            "payment_mode": "CREDIT",
        },
    )
    assert cv.status_code == 201

    fifo_headers = {**auth_headers, "Idempotency-Key": "idem-fifo-001"}
    fifo_payload = {
        "customer_uuid": customer["uuid"],
        "amount": "150.00",
        "payment_mode": "UPI",
        "payment_date": "2026-07-10",
    }
    f1 = client.post("/api/v1/payments/allocate-fifo", headers=fifo_headers, json=fifo_payload)
    assert f1.status_code == 201
    f2 = client.post("/api/v1/payments/allocate-fifo", headers=fifo_headers, json=fifo_payload)
    assert f2.status_code == 201
    assert f2.json()["uuid"] == f1.json()["uuid"]

    cust_after_fifo = client.get(f"/api/v1/customers/{customer['uuid']}", headers=auth_headers).json()
    assert Decimal(cust_after_fifo["outstanding_balance"]) == Decimal("950.00")


def test_ocr_parser_preserves_optional_field_confidences():
    ext = OCRExtraction(
        customer_name="Sharma Transport",
        total_amount=Decimal("2500"),
        confidence=0.88,
        field_confidences=OCRFieldConfidences(customer_name=0.92, total_amount=0.61),
    )
    res = OCRParser.parse(ext, image_path="storage/test.jpg")
    assert res.field_confidences == {"customer_name": 0.92, "total_amount": 0.61}
