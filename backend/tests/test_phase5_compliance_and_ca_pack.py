import io
import zipfile
from datetime import date

from app.core.enums import UserRole
from app.core.security import hash_password
from app.models.pump import Pump
from app.models.user import User
from app.models.user_pump_access import UserPumpAccess

P = "/api/v1"


def _make_operator_headers(client, db_session, pump_uuid: str) -> dict[str, str]:
    username = "p5_op_user"
    op_user = db_session.query(User).filter(User.username == username).first()
    if not op_user:
        op_user = User(
            username=username,
            full_name="Phase 5 Operator",
            password_hash=hash_password("operator123"),
            role=UserRole.OPERATOR,
            is_active=True,
        )
        db_session.add(op_user)
        db_session.commit()
        db_session.refresh(op_user)

    pump = db_session.query(Pump).filter(Pump.uuid == pump_uuid).first()
    if pump:
        access = (
            db_session.query(UserPumpAccess)
            .filter(UserPumpAccess.user_id == op_user.id, UserPumpAccess.pump_id == pump.id)
            .first()
        )
        if not access:
            db_session.add(UserPumpAccess(user_id=op_user.id, pump_id=pump.id))
            db_session.commit()

    login = client.post(
        f"{P}/auth/login",
        json={"username": username, "password": "operator123"},
    )
    assert login.status_code == 200
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
    headers["X-Pump-UUID"] = pump_uuid
    return headers


def test_morning_density_nozzle_5l_and_role_permissions(client, auth_headers, db_session):
    check_dt = date(2025, 10, 14)

    tank = client.post(
        f"{P}/tanks",
        headers=auth_headers,
        json={
            "name": "Phase5 HSD Tank",
            "fuel_type": "DIESEL",
            "capacity_liters": 20000.0,
            "current_stock_liters": 12000.0,
        },
    ).json()
    disp = client.post(
        f"{P}/nozzles/dispensers",
        headers=auth_headers,
        json={"name": "P5 Dispenser", "status": "ACTIVE"},
    ).json()
    nozzle = client.post(
        f"{P}/nozzles/dispensers/{disp['uuid']}/nozzles",
        headers=auth_headers,
        json={
            "name": "P5-N1",
            "fuel_type": "DIESEL",
            "tank_uuid": tank["uuid"],
            "last_reading": 500.0,
        },
    ).json()

    op_headers = _make_operator_headers(client, db_session, auth_headers["X-Pump-UUID"])

    # Operator can post morning density & dip check
    dens_resp = client.post(
        f"{P}/compliance/morning-density",
        headers=op_headers,
        json={
            "tank_uuid": tank["uuid"],
            "check_date": check_dt.isoformat(),
            "density_at_15c": "831.4",
            "temperature_c": "27.5",
            "product_dip_cm": "110.0",
            "product_dip_liters": "12000.0",
            "water_dip_mm": "0.0",
        },
    )
    assert dens_resp.status_code == 201, dens_resp.text
    assert dens_resp.json()["logged"] is True
    assert float(dens_resp.json()["density_at_15c"]) == 831.4

    # 18 ml deviation -> RECALIBRATE_15D
    noz_recal = client.post(
        f"{P}/compliance/nozzle-test",
        headers=op_headers,
        json={
            "nozzle_uuid": nozzle["uuid"],
            "check_date": check_dt.isoformat(),
            "measure_ml_diff": 18,
            "wm_seal_status": "INTACT",
        },
    )
    assert noz_recal.status_code == 201
    assert noz_recal.json()["action_required"] == "RECALIBRATE_15D"

    # 30 ml deviation or broken seal -> STOP_NOZZLE
    noz_stop = client.post(
        f"{P}/compliance/nozzle-test",
        headers=op_headers,
        json={
            "nozzle_uuid": nozzle["uuid"],
            "check_date": check_dt.isoformat(),
            "measure_ml_diff": -30,
            "wm_seal_status": "INTACT",
        },
    )
    assert noz_stop.status_code == 201
    assert noz_stop.json()["action_required"] == "STOP_NOZZLE"

    summary = client.get(
        f"{P}/compliance/morning-check?check_date={check_dt.isoformat()}",
        headers=op_headers,
    )
    assert summary.status_code == 200
    body = summary.json()
    assert body["tanks_logged"] >= 1
    assert body["any_stop_nozzle"] is True

    # CSV register export is Manager/Admin only
    op_export = client.get(
        f"{P}/compliance/density-register/export?from_date={check_dt.isoformat()}&to_date={check_dt.isoformat()}",
        headers=op_headers,
    )
    assert op_export.status_code == 403

    mgr_export = client.get(
        f"{P}/compliance/density-register/export?from_date={check_dt.isoformat()}&to_date={check_dt.isoformat()}",
        headers=auth_headers,
    )
    assert mgr_export.status_code == 200
    assert "Density @ 15C" in mgr_export.text
    assert "Phase5 HSD Tank" in mgr_export.text


def test_ca_pack_preflight_and_zip_bundle(client, auth_headers, db_session):
    month_str = "2025-10"
    v_resp = client.post(
        f"{P}/vouchers",
        headers=auth_headers,
        json={
            "invoice_number": "P5-CA-001",
            "invoice_date": "2025-10-14",
            "fuel_type": "DIESEL",
            "quantity_liters": "25.0",
            "rate_per_liter": "90.00",
            "total_amount": "2250.00",
            "payment_mode": "CASH",
        },
    )
    assert v_resp.status_code == 201

    pre_resp = client.get(f"{P}/reports/ca-pack/preflight?month={month_str}", headers=auth_headers)
    assert pre_resp.status_code == 200, pre_resp.text
    pre = pre_resp.json()
    assert pre["month"] == month_str
    assert any(issue["code"] == "OPEN_DAYS" for issue in pre["issues"])

    zip_resp = client.get(f"{P}/reports/ca-pack/download?month={month_str}", headers=auth_headers)
    assert zip_resp.status_code == 200
    assert "application/zip" in zip_resp.headers["content-type"]

    with zipfile.ZipFile(io.BytesIO(zip_resp.content)) as zf:
        names = set(zf.namelist())
        assert "00_preflight_status.txt" in names
        assert "01_tally_sales_payments.xml" in names
        assert "02_tally_expenses_contra.xml" in names
        assert "03_vouchers_register.csv" in names
        assert "04_customer_balances_aging.csv" in names
        assert "05_pnl_summary.csv" in names
        vouchers_csv = zf.read("03_vouchers_register.csv").decode("utf-8-sig")
        assert "P5-CA-001" in vouchers_csv

    op_headers = _make_operator_headers(client, db_session, auth_headers["X-Pump-UUID"])
    assert client.get(f"{P}/reports/ca-pack/preflight?month={month_str}", headers=op_headers).status_code == 403
    assert client.get(f"{P}/reports/ca-pack/download?month={month_str}", headers=op_headers).status_code == 403
