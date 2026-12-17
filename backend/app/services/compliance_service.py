from __future__ import annotations

from datetime import date, datetime, time
from zoneinfo import ZoneInfo
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.scoping import active_pump_id
from app.models.compliance import MorningDensityLog, NozzleDeliveryCheck
from app.models.fuel_tank import FuelTank
from app.models.nozzle import Nozzle
from app.models.pump import Pump
from app.schemas.compliance import (
    MorningCheckSummaryResponse,
    MorningDensityCreate,
    MorningDensityTankRow,
    NozzleDeliveryCheckCreate,
    NozzleDeliveryCheckRow,
)
from app.services.audit_log_service import AuditLogService

IST = ZoneInfo("Asia/Kolkata")


class ComplianceService:
    """MDG 2024 daily morning density, dip, 5L nozzle measure & W&M seal checks."""

    def __init__(self) -> None:
        self.audit_service = AuditLogService()

    @staticmethod
    def _today_ist() -> tuple[date, datetime]:
        now_ist = datetime.now(IST)
        return now_ist.date(), now_ist

    def _resolve_pump_id(self, db: Session, fallback: int | None = None) -> int:
        if fallback is not None:
            return fallback
        pid = active_pump_id.get()
        if pid is not None:
            return pid
        first = db.scalars(select(Pump).where(Pump.is_active.is_(True))).first()
        return first.id if first else 1

    def get_morning_check_status(
        self,
        db: Session,
        check_date: date | None = None,
    ) -> MorningCheckSummaryResponse:
        today_ist, now_ist = self._today_ist()
        target_date = check_date or today_ist

        tanks = list(
            db.scalars(
                select(FuelTank)
                .where(FuelTank.is_active.is_(True))
                .order_by(FuelTank.name.asc())
            ).all()
        )
        nozzles = list(
            db.scalars(
                select(Nozzle)
                .where(Nozzle.is_active.is_(True))
                .order_by(Nozzle.name.asc())
            ).all()
        )

        density_logs = {
            log.tank_id: log
            for log in db.scalars(
                select(MorningDensityLog).where(
                    MorningDensityLog.check_date == target_date,
                    MorningDensityLog.is_active.is_(True),
                )
            ).all()
        }
        nozzle_checks = {
            chk.nozzle_id: chk
            for chk in db.scalars(
                select(NozzleDeliveryCheck).where(
                    NozzleDeliveryCheck.check_date == target_date,
                    NozzleDeliveryCheck.is_active.is_(True),
                )
            ).all()
        }

        tank_rows: list[MorningDensityTankRow] = []
        any_water = False
        for t in tanks:
            log = density_logs.get(t.id)
            water_mm = float(log.water_dip_mm) if log else 0.0
            if water_mm > 0:
                any_water = True
            tank_rows.append(
                MorningDensityTankRow(
                    tank_uuid=str(t.uuid),
                    tank_name=t.name,
                    fuel_type=t.fuel_type.value if hasattr(t.fuel_type, "value") else str(t.fuel_type),
                    capacity_liters=float(t.capacity_liters),
                    current_stock_liters=float(t.current_stock_liters),
                    logged=log is not None,
                    log_uuid=str(log.uuid) if log else None,
                    density_at_15c=float(log.density_at_15c) if log else None,
                    observed_density=float(log.observed_density) if (log and log.observed_density is not None) else None,
                    temperature_c=float(log.temperature_c) if (log and log.temperature_c is not None) else None,
                    product_dip_cm=float(log.product_dip_cm) if (log and log.product_dip_cm is not None) else None,
                    product_dip_liters=float(log.product_dip_liters) if (log and log.product_dip_liters is not None) else None,
                    water_dip_mm=water_mm,
                    is_before_10am=log.is_before_10am if log else None,
                    recorded_at=log.recorded_at if log else None,
                    remarks=log.remarks if log else None,
                )
            )

        nozzle_rows: list[NozzleDeliveryCheckRow] = []
        any_stop = False
        any_recal = False
        for n in nozzles:
            chk = nozzle_checks.get(n.id)
            if chk:
                if chk.action_required == "STOP_NOZZLE":
                    any_stop = True
                elif chk.action_required == "RECALIBRATE_15D":
                    any_recal = True
            nozzle_rows.append(
                NozzleDeliveryCheckRow(
                    nozzle_uuid=str(n.uuid),
                    nozzle_name=n.name,
                    fuel_type=n.fuel_type.value if hasattr(n.fuel_type, "value") else str(n.fuel_type),
                    logged=chk is not None,
                    check_uuid=str(chk.uuid) if chk else None,
                    measure_ml_diff=chk.measure_ml_diff if chk else None,
                    wm_seal_status=chk.wm_seal_status if chk else None,
                    action_required=chk.action_required if chk else None,
                    remarks=chk.remarks if chk else None,
                )
            )

        is_past_10am = (target_date < today_ist) or (
            target_date == today_ist and now_ist.time() >= time(10, 0)
        )

        return MorningCheckSummaryResponse(
            check_date=target_date,
            is_past_10am_ist=is_past_10am,
            tanks_total=len(tank_rows),
            tanks_logged=sum(1 for r in tank_rows if r.logged),
            nozzles_total=len(nozzle_rows),
            nozzles_logged=sum(1 for r in nozzle_rows if r.logged),
            any_stop_nozzle=any_stop,
            any_recalibrate_15d=any_recal,
            any_water_detected=any_water,
            tanks=tank_rows,
            nozzles=nozzle_rows,
        )

    def record_morning_density(
        self,
        db: Session,
        payload: MorningDensityCreate,
        *,
        actor_id: int | None = None,
    ) -> MorningDensityTankRow:
        tank = db.scalar(
            select(FuelTank).where(
                FuelTank.uuid == payload.tank_uuid,
                FuelTank.is_active.is_(True),
            )
        )
        if tank is None:
            raise ValueError(f"Fuel tank '{payload.tank_uuid}' not found.")

        today_ist, now_ist = self._today_ist()
        target_date = payload.check_date or today_ist
        before_10am = (target_date > today_ist) or (
            target_date == today_ist and now_ist.time() < time(10, 0)
        )

        existing = db.scalar(
            select(MorningDensityLog).where(
                MorningDensityLog.tank_id == tank.id,
                MorningDensityLog.check_date == target_date,
            )
        )
        if existing is not None:
            existing.density_at_15c = payload.density_at_15c
            existing.observed_density = payload.observed_density
            existing.temperature_c = payload.temperature_c
            existing.product_dip_cm = payload.product_dip_cm
            existing.product_dip_liters = payload.product_dip_liters
            existing.water_dip_mm = payload.water_dip_mm
            existing.is_before_10am = before_10am
            existing.recorded_by_user_id = actor_id
            existing.recorded_at = now_ist
            existing.remarks = payload.remarks
            existing.is_active = True
            row = existing
        else:
            row = MorningDensityLog(
                check_date=target_date,
                tank_id=tank.id,
                recorded_by_user_id=actor_id,
                recorded_at=now_ist,
                density_at_15c=payload.density_at_15c,
                observed_density=payload.observed_density,
                temperature_c=payload.temperature_c,
                product_dip_cm=payload.product_dip_cm,
                product_dip_liters=payload.product_dip_liters,
                water_dip_mm=payload.water_dip_mm,
                is_before_10am=before_10am,
                remarks=payload.remarks,
                pump_id=self._resolve_pump_id(db, tank.pump_id),
            )
            db.add(row)

        db.commit()
        db.refresh(row)

        self.audit_service.log_action(
            db,
            action="Recorded Morning Density Check",
            target_table="morning_density_logs",
            target_id=str(row.id),
            actor_id=actor_id,
            new_values={
                "tank": tank.name,
                "check_date": target_date.isoformat(),
                "density_at_15c": str(row.density_at_15c),
                "water_dip_mm": str(row.water_dip_mm),
                "before_10am": row.is_before_10am,
            },
        )

        return MorningDensityTankRow(
            tank_uuid=str(tank.uuid),
            tank_name=tank.name,
            fuel_type=tank.fuel_type.value if hasattr(tank.fuel_type, "value") else str(tank.fuel_type),
            capacity_liters=float(tank.capacity_liters),
            current_stock_liters=float(tank.current_stock_liters),
            logged=True,
            log_uuid=str(row.uuid),
            density_at_15c=float(row.density_at_15c),
            observed_density=float(row.observed_density) if row.observed_density is not None else None,
            temperature_c=float(row.temperature_c) if row.temperature_c is not None else None,
            product_dip_cm=float(row.product_dip_cm) if row.product_dip_cm is not None else None,
            product_dip_liters=float(row.product_dip_liters) if row.product_dip_liters is not None else None,
            water_dip_mm=float(row.water_dip_mm),
            is_before_10am=row.is_before_10am,
            recorded_at=row.recorded_at,
            remarks=row.remarks,
        )

    @staticmethod
    def _classify_nozzle_action(measure_ml_diff: int, wm_seal_status: str) -> str:
        if wm_seal_status == "PROBLEM" or abs(measure_ml_diff) > 25:
            return "STOP_NOZZLE"
        if abs(measure_ml_diff) > 10:
            return "RECALIBRATE_15D"
        return "OK"

    def record_nozzle_test(
        self,
        db: Session,
        payload: NozzleDeliveryCheckCreate,
        *,
        actor_id: int | None = None,
    ) -> NozzleDeliveryCheckRow:
        nozzle = db.scalar(
            select(Nozzle).where(
                Nozzle.uuid == payload.nozzle_uuid,
                Nozzle.is_active.is_(True),
            )
        )
        if nozzle is None:
            raise ValueError(f"Nozzle '{payload.nozzle_uuid}' not found.")

        today_ist, _ = self._today_ist()
        target_date = payload.check_date or today_ist
        action = self._classify_nozzle_action(payload.measure_ml_diff, payload.wm_seal_status)

        existing = db.scalar(
            select(NozzleDeliveryCheck).where(
                NozzleDeliveryCheck.nozzle_id == nozzle.id,
                NozzleDeliveryCheck.check_date == target_date,
            )
        )
        if existing is not None:
            existing.measure_ml_diff = payload.measure_ml_diff
            existing.wm_seal_status = payload.wm_seal_status
            existing.action_required = action
            existing.recorded_by_user_id = actor_id
            existing.remarks = payload.remarks
            existing.is_active = True
            row = existing
        else:
            row = NozzleDeliveryCheck(
                check_date=target_date,
                nozzle_id=nozzle.id,
                recorded_by_user_id=actor_id,
                measure_ml_diff=payload.measure_ml_diff,
                wm_seal_status=payload.wm_seal_status,
                action_required=action,
                remarks=payload.remarks,
                pump_id=self._resolve_pump_id(db, nozzle.pump_id),
            )
            db.add(row)

        db.commit()
        db.refresh(row)

        self.audit_service.log_action(
            db,
            action="Recorded 5L Nozzle Delivery Check",
            target_table="nozzle_delivery_checks",
            target_id=str(row.id),
            actor_id=actor_id,
            new_values={
                "nozzle": nozzle.name,
                "check_date": target_date.isoformat(),
                "measure_ml_diff": row.measure_ml_diff,
                "wm_seal_status": row.wm_seal_status,
                "action_required": row.action_required,
            },
        )

        return NozzleDeliveryCheckRow(
            nozzle_uuid=str(nozzle.uuid),
            nozzle_name=nozzle.name,
            fuel_type=nozzle.fuel_type.value if hasattr(nozzle.fuel_type, "value") else str(nozzle.fuel_type),
            logged=True,
            check_uuid=str(row.uuid),
            measure_ml_diff=row.measure_ml_diff,
            wm_seal_status=row.wm_seal_status,
            action_required=row.action_required,
            remarks=row.remarks,
        )

    def export_density_register_csv(
        self,
        db: Session,
        from_date: date | None = None,
        to_date: date | None = None,
    ) -> tuple[list[str], list[list[str]]]:
        today_ist, _ = self._today_ist()
        start = from_date or date(today_ist.year, today_ist.month, 1)
        end = to_date or today_ist

        tanks_by_id = {
            t.id: t
            for t in db.scalars(select(FuelTank)).all()
        }
        logs = list(
            db.scalars(
                select(MorningDensityLog)
                .where(
                    MorningDensityLog.is_active.is_(True),
                    MorningDensityLog.check_date >= start,
                    MorningDensityLog.check_date <= end,
                )
                .order_by(MorningDensityLog.check_date.desc(), MorningDensityLog.tank_id.asc())
            ).all()
        )

        header = [
            "Date",
            "Tank Name",
            "Fuel Type",
            "Density @ 15C (kg/m3)",
            "Observed Density",
            "Temp (C)",
            "Product Dip (cm)",
            "Product Dip (L)",
            "Water Dip (mm)",
            "Before 10 AM IST",
            "Remarks",
        ]
        rows: list[list[str]] = []
        for log in logs:
            tank = tanks_by_id.get(log.tank_id)
            fuel = (
                tank.fuel_type.value
                if tank and hasattr(tank.fuel_type, "value")
                else (str(tank.fuel_type) if tank else "")
            )
            rows.append(
                [
                    log.check_date.isoformat(),
                    tank.name if tank else f"Tank #{log.tank_id}",
                    fuel,
                    str(log.density_at_15c),
                    str(log.observed_density) if log.observed_density is not None else "",
                    str(log.temperature_c) if log.temperature_c is not None else "",
                    str(log.product_dip_cm) if log.product_dip_cm is not None else "",
                    str(log.product_dip_liters) if log.product_dip_liters is not None else "",
                    str(log.water_dip_mm),
                    "YES" if log.is_before_10am else "LATE",
                    log.remarks or "",
                ]
            )
        return header, rows
