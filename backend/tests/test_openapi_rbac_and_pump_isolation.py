"""
Exhaustive OpenAPI RBAC & Pump Isolation test suite.

1. Logs in as OPERATOR (attendant) and calls EVERY route/method in app.openapi()["paths"].
   Any route NOT in OPERATOR_ALLOWED_ROUTES MUST return 403 Forbidden.
2. Verifies a user assigned ONLY to Pump A receives 403 when sending Pump B's X-Pump-UUID.
"""

import re
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.core.security import create_access_token, hash_password
from app.models.pump import Pump
from app.models.user import User, UserRole
from app.models.user_pump_access import UserPumpAccess


# Explicit allow-list of (METHOD, OpenAPI path) an attendant (OPERATOR) may call.
OPERATOR_ALLOWED_ROUTES: set[tuple[str, str]] = {
    # Public & health
    ("GET", "/"),
    ("GET", "/health"),
    ("POST", "/api/v1/nps/rate/{token}"),
    # Auth (own account)
    ("POST", "/api/v1/auth/login"),
    ("GET", "/api/v1/auth/me"),
    ("POST", "/api/v1/auth/change-password"),
    # Pump access (own assigned pumps)
    ("GET", "/api/v1/pumps"),
    ("GET", "/api/v1/pumps/{pump_uuid}"),
    # Slips & OCR capture
    ("POST", "/api/v1/uploads"),
    ("POST", "/api/v1/uploads/batch"),
    ("POST", "/api/v1/vision/ocr"),
    ("POST", "/api/v1/vouchers/suggest"),
    ("GET", "/api/v1/vouchers"),
    ("POST", "/api/v1/vouchers"),
    ("GET", "/api/v1/vouchers/{voucher_uuid}"),
    # Read-only slip picker helpers (balances redacted for OPERATOR in customers route)
    ("GET", "/api/v1/customers"),
    ("GET", "/api/v1/customers/search/autocomplete"),
    ("GET", "/api/v1/vehicles"),
    ("GET", "/api/v1/nozzles/dispensers"),
    ("GET", "/api/v1/nozzles/readings"),
    ("GET", "/api/v1/nozzles/readings/bulk-form"),
    ("GET", "/api/v1/price-schedules"),
    ("GET", "/api/v1/price-schedules/active-rate"),
    ("GET", "/api/v1/price-schedules/6am-alert"),
    ("GET", "/api/v1/tanks"),
    # Own shift & handover
    ("GET", "/api/v1/shifts/active"),
    ("POST", "/api/v1/shifts/start"),
    ("POST", "/api/v1/shifts/end"),
    ("GET", "/api/v1/shifts/handovers"),
    ("POST", "/api/v1/shifts/handovers"),
    ("POST", "/api/v1/shifts/handovers/{uuid}/confirm"),
    # Morning compliance (density & 5L nozzle check)
    ("GET", "/api/v1/compliance/morning-check"),
    ("POST", "/api/v1/compliance/morning-density"),
    ("POST", "/api/v1/compliance/nozzle-test"),
    # Duplicate check helper used when entering slips
    ("GET", "/api/v1/pipeline/check-duplicate"),
    # Own staff record, handover & exports (route-level self-only check returns 403 for others)
    ("GET", "/api/v1/employees/me"),
    ("GET", "/api/v1/employees/{uuid}"),
    ("GET", "/api/v1/employees/{uuid}/daily-records"),
    ("GET", "/api/v1/employees/{uuid}/daily-records/history"),
    ("POST", "/api/v1/employees/{uuid}/daily-records/{record_date}/handover"),
    ("POST", "/api/v1/employees/{uuid}/daily-records/{record_uuid}/acknowledge"),
    ("GET", "/api/v1/employees/{uuid}/ledger"),
    ("GET", "/api/v1/employees/{uuid}/monthly-export.csv"),
    ("GET", "/api/v1/employees/{uuid}/monthly-export.pdf"),
}

DUMMY_UUID = "00000000-0000-0000-0000-000000000001"


def _fill_path_params(path: str) -> str:
    return re.sub(r"\{[^}]+\}", DUMMY_UUID, path)


@pytest.fixture
def operator_user_headers(client: TestClient, db_session, auth_headers):
    pump_uuid = auth_headers["X-Pump-UUID"]
    pump = db_session.query(Pump).filter(Pump.uuid == pump_uuid).first()
    op = User(
        username="openapi_operator_test",
        full_name="OpenAPI Operator",
        password_hash=hash_password("oppass123"),
        role=UserRole.OPERATOR,
        is_active=True,
    )
    db_session.add(op)
    db_session.flush()
    db_session.add(UserPumpAccess(user_id=op.id, pump_id=pump.id))
    db_session.commit()
    login_resp = client.post(
        "/api/v1/auth/login",
        json={"username": "openapi_operator_test", "password": "oppass123"},
    )
    assert login_resp.status_code == 200, login_resp.text
    token = login_resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}", "X-Pump-UUID": pump_uuid}


def test_every_non_allowed_openapi_route_returns_403_for_operator(
    client: TestClient, operator_user_headers
):
    schema = app.openapi()
    failures: list[str] = []

    for path in sorted(schema["paths"]):
        path_item = schema["paths"][path]
        for method in sorted(path_item.keys()):
            upper = method.upper()
            if upper not in {"GET", "POST", "PUT", "PATCH", "DELETE"}:
                continue
            if (upper, path) in OPERATOR_ALLOWED_ROUTES:
                continue

            url = _fill_path_params(path)
            kwargs = {"headers": operator_user_headers}
            if upper in {"POST", "PUT", "PATCH"}:
                kwargs["json"] = {}

            resp = client.request(upper, url, **kwargs)
            if resp.status_code != 403:
                failures.append(f"{upper} {path} -> {resp.status_code}")

    assert not failures, (
        f"{len(failures)} non-allowed route(s) did NOT return 403 for OPERATOR:\n"
        + "\n".join(failures)
    )


def test_user_with_pump_a_access_gets_403_for_pump_b(client: TestClient, db_session):
    pump_a = Pump(name="Isolation Pump A", code="ISO-A", is_active=True)
    pump_b = Pump(name="Isolation Pump B", code="ISO-B", is_active=True)
    db_session.add_all([pump_a, pump_b])
    db_session.flush()

    mgr_a = User(
        username="iso_mgr_pump_a",
        full_name="Pump A Manager",
        password_hash=hash_password("pass1234"),
        role=UserRole.MANAGER,
        is_active=True,
    )
    db_session.add(mgr_a)
    db_session.flush()
    db_session.add(UserPumpAccess(user_id=mgr_a.id, pump_id=pump_a.id))
    db_session.commit()

    login_resp = client.post(
        "/api/v1/auth/login",
        json={"username": "iso_mgr_pump_a", "password": "pass1234"},
    )
    assert login_resp.status_code == 200, login_resp.text
    token = login_resp.json()["access_token"]

    # Pump A should succeed
    ok_resp = client.get(
        "/api/v1/customers",
        headers={"Authorization": f"Bearer {token}", "X-Pump-UUID": pump_a.uuid},
    )
    assert ok_resp.status_code == 200, ok_resp.text

    # Pump B MUST return 403 across multiple endpoints
    for method, url in [
        ("GET", "/api/v1/customers"),
        ("GET", "/api/v1/vouchers"),
        ("GET", "/api/v1/tanks"),
        ("GET", "/api/v1/dashboard"),
        ("GET", "/api/v1/settings/pump_upi_id"),
        ("GET", "/api/v1/day-closings/draft"),
    ]:
        denied = client.request(
            method,
            url,
            headers={"Authorization": f"Bearer {token}", "X-Pump-UUID": pump_b.uuid},
        )
        assert denied.status_code == 403, f"{method} {url} with Pump B returned {denied.status_code}"
