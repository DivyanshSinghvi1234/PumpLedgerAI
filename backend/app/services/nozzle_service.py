from __future__ import annotations

from datetime import date, time as time_type
from sqlalchemy import select, desc, func
from sqlalchemy.orm import Session

from app.models.nozzle import Nozzle
from app.models.nozzle_reading import NozzleReading
from app.models.fuel_dispenser import FuelDispenser
from app.models.fuel_tank import FuelTank
from app.repositories.nozzle_repository import (
    NozzleRepository,
    NozzleReadingRepository,
    FuelDispenserRepository,
)
from app.schemas.nozzle import (
    NozzleCreate,
    NozzleUpdate,
    FuelDispenserCreate,
    FuelDispenserUpdate,
    BulkNozzleReadingCreate,
    BulkFormNozzleItem,
    BulkFormResponse,
)

from app.core.enums import FuelType
from app.services.audit_log_service import AuditLogService


class NozzleService:

    def __init__(self):
        self.dispenser_repo = FuelDispenserRepository()
        self.nozzle_repo = NozzleRepository()
        self.reading_repo = NozzleReadingRepository()
        self.audit_service = AuditLogService()

    def create_dispenser(self, db: Session, data: FuelDispenserCreate, actor_id: int | None = None) -> FuelDispenser:
        existing = self.dispenser_repo.get_by_name(db, data.name)
        if existing:
            raise ValueError(f"Fuel dispenser with name '{data.name}' already exists")
        
        dispenser = FuelDispenser(
            name=data.name,
            status=data.status,
        )
        dispenser = self.dispenser_repo.create(db, dispenser)

        # Log audit log
        self.audit_service.log_action(
            db,
            action="Created Fuel Dispenser",
            target_table="fuel_dispensers",
            target_id=str(dispenser.id),
            actor_id=actor_id,
            new_values={
                "name": dispenser.name,
                "status": dispenser.status.value,
            }
        )
        return dispenser

    def update_dispenser(
        self,
        db: Session,
        dispenser_uuid: str,
        data: FuelDispenserUpdate,
        actor_id: int | None = None,
    ) -> FuelDispenser:
        dispenser = self.dispenser_repo.get_by_uuid(db, dispenser_uuid)
        if not dispenser:
            raise ValueError("Fuel dispenser not found")

        old_values = {
            "name": dispenser.name,
            "status": dispenser.status.value,
        }

        if data.name is not None:
            cleaned_name = data.name.strip()
            if not cleaned_name:
                raise ValueError("Dispenser name cannot be empty")
            if cleaned_name != dispenser.name:
                existing = self.dispenser_repo.get_by_name(db, cleaned_name)
                if existing:
                    raise ValueError(f"Fuel dispenser with name '{cleaned_name}' already exists")
                dispenser.name = cleaned_name

        if data.status is not None:
            dispenser.status = data.status

        dispenser = self.dispenser_repo.update(db, dispenser)

        # Log audit log
        self.audit_service.log_action(
            db,
            action="Updated Fuel Dispenser",
            target_table="fuel_dispensers",
            target_id=str(dispenser.id),
            actor_id=actor_id,
            old_values=old_values,
            new_values={
                "name": dispenser.name,
                "status": dispenser.status.value,
            }
        )
        return dispenser

    def delete_dispenser(self, db: Session, dispenser_uuid: str, actor_id: int | None = None) -> None:
        dispenser = self.dispenser_repo.get_by_uuid(db, dispenser_uuid)
        if not dispenser:
            raise ValueError("Fuel dispenser not found")

        old_values = {
            "name": dispenser.name,
            "status": dispenser.status.value,
        }

        self.dispenser_repo.delete(db, dispenser)

        # Log audit log
        self.audit_service.log_action(
            db,
            action="Deleted Fuel Dispenser",
            target_table="fuel_dispensers",
            target_id=str(dispenser.id),
            actor_id=actor_id,
            old_values=old_values,
        )

    def get_dispensers(self, db: Session) -> list[FuelDispenser]:
        return self.dispenser_repo.get_all(db)

    def create_nozzle(
        self,
        db: Session,
        dispenser_uuid: str,
        data: NozzleCreate,
        actor_id: int | None = None,
    ) -> Nozzle:
        dispenser = self.dispenser_repo.get_by_uuid(db, dispenser_uuid)
        if not dispenser:
            raise ValueError("Fuel dispenser not found")

        # Limit to 4 nozzles per dispenser
        existing_nozzles = self.nozzle_repo.get_by_dispenser(db, dispenser.id)
        if len(existing_nozzles) >= 4:
            raise ValueError("A fuel dispenser cannot have more than 4 nozzles")

        # Unique name per dispenser (allows N1/N2/N3/N4 on each MPD separately)
        cleaned_name = data.name.strip()
        if not cleaned_name:
            raise ValueError("Nozzle name cannot be empty")
        name_exists = self.nozzle_repo.get_by_name_and_dispenser(db, cleaned_name, dispenser.id)
        if name_exists:
            raise ValueError(f"Nozzle with name '{cleaned_name}' already exists on this dispenser")
        tank_id = None
        if data.tank_uuid:
            tank = db.scalar(select(FuelTank).where(FuelTank.uuid == data.tank_uuid, FuelTank.is_active == True))
            if not tank:
                raise ValueError("Fuel tank not found")
            if tank.fuel_type != data.fuel_type:
                raise ValueError("Nozzle fuel type must match its tank")
            tank_id = tank.id

        nozzle = Nozzle(
            dispenser_id=dispenser.id,
            name=cleaned_name,
            fuel_type=data.fuel_type,
            last_reading=data.last_reading,
            tank_id=tank_id,
            meter_capacity=data.meter_capacity,
        )
        nozzle = self.nozzle_repo.create(db, nozzle)

        # Log audit log
        self.audit_service.log_action(
            db,
            action="Created Nozzle",
            target_table="nozzles",
            target_id=str(nozzle.id),
            actor_id=actor_id,
            new_values={
                "name": nozzle.name,
                "fuel_type": nozzle.fuel_type.value,
                "last_reading": str(nozzle.last_reading),
                "dispenser_id": str(dispenser.id),
            }
        )
        return nozzle

    def update_nozzle(
        self,
        db: Session,
        nozzle_uuid: str,
        data: NozzleUpdate,
        actor_id: int | None = None,
    ) -> Nozzle:
        nozzle = self.nozzle_repo.get_by_uuid(db, nozzle_uuid)
        if not nozzle:
            raise ValueError("Nozzle not found")

        old_values = {
            "name": nozzle.name,
            "fuel_type": nozzle.fuel_type.value,
            "last_reading": str(nozzle.last_reading),
        }

        if data.name is not None:
            cleaned_name = data.name.strip()
            if not cleaned_name:
                raise ValueError("Nozzle name cannot be empty")
            if cleaned_name != nozzle.name:
                existing = self.nozzle_repo.get_by_name_and_dispenser(db, cleaned_name, nozzle.dispenser_id)
                if existing:
                    raise ValueError(f"Nozzle with name '{cleaned_name}' already exists on this dispenser")
            nozzle.name = cleaned_name
        if data.meter_capacity is not None:
            if data.meter_capacity <= nozzle.last_reading:
                raise ValueError("Meter capacity must exceed the current reading")
            nozzle.meter_capacity = data.meter_capacity
        if data.tank_uuid is not None:
            tank = db.scalar(select(FuelTank).where(FuelTank.uuid == data.tank_uuid, FuelTank.is_active == True))
            if not tank:
                raise ValueError("Fuel tank not found")
            if tank.fuel_type != (data.fuel_type or nozzle.fuel_type):
                raise ValueError("Nozzle fuel type must match its tank")
            nozzle.tank_id = tank.id

        if data.fuel_type is not None:
            nozzle.fuel_type = data.fuel_type

        if data.last_reading is not None:
            nozzle.last_reading = data.last_reading

        nozzle = self.nozzle_repo.update(db, nozzle)

        # Log audit log
        self.audit_service.log_action(
            db,
            action="Updated Nozzle",
            target_table="nozzles",
            target_id=str(nozzle.id),
            actor_id=actor_id,
            old_values=old_values,
            new_values={
                "name": nozzle.name,
                "fuel_type": nozzle.fuel_type.value,
                "last_reading": str(nozzle.last_reading),
            }
        )
        return nozzle

    def delete_nozzle(self, db: Session, nozzle_uuid: str, actor_id: int | None = None) -> None:
        nozzle = self.nozzle_repo.get_by_uuid(db, nozzle_uuid)
        if not nozzle:
            raise ValueError("Nozzle not found")

        old_values = {
            "name": nozzle.name,
            "fuel_type": nozzle.fuel_type.value,
            "last_reading": str(nozzle.last_reading),
        }

        self.nozzle_repo.delete(db, nozzle)

        # Log audit log
        self.audit_service.log_action(
            db,
            action="Deleted Nozzle",
            target_table="nozzles",
            target_id=str(nozzle.id),
            actor_id=actor_id,
            old_values=old_values,
        )

    def get_opening_readings(
        self,
        db: Session,
        nozzle_uuid: str,
        reading_date: date,
    ) -> float:
        try:
            nozzle = self.nozzle_repo.get_by_uuid(db, nozzle_uuid)
            if not nozzle:
                return 0.0

            # Find the latest reading before reading_date
            prev_reading = db.scalar(
                select(NozzleReading)
                .where(
                    NozzleReading.nozzle_id == nozzle.id,
                    NozzleReading.reading_date < reading_date
                )
                .order_by(desc(NozzleReading.reading_date))
                .limit(1)
            )

            if prev_reading and prev_reading.closing_reading is not None:
                return prev_reading.closing_reading
            
            # Fallback to configured initial last_reading on Nozzle
            return nozzle.last_reading if (nozzle and nozzle.last_reading is not None) else 0.0
        except Exception:
            return 0.0

    def get_bulk_form(self, db: Session, reading_date: date) -> BulkFormResponse:
        dispensers = self.dispenser_repo.get_all(db)
        items = []

        def safe_format_time(t) -> str:
            if not t:
                return "19:30"
            if hasattr(t, "strftime"):
                try:
                    return t.strftime("%H:%M")
                except Exception:
                    pass
            import datetime
            if isinstance(t, datetime.timedelta):
                tot = int(t.total_seconds())
                h = (tot // 3600) % 24
                m = (tot % 3600) // 60
                return f"{h:02d}:{m:02d}"
            t_str = str(t).strip()
            if ":" in t_str:
                parts = t_str.split(":")
                if len(parts) >= 2:
                    try:
                        h_val = int(parts[0])
                        m_val = int(parts[1])
                        return f"{h_val:02d}:{m_val:02d}"
                    except ValueError:
                        pass
            return "19:30"

        # Pre-collect all nozzle IDs to perform bulk query loading
        all_nozzle_ids = []
        for dispenser in dispensers:
            for nozzle in dispenser.nozzles:
                all_nozzle_ids.append(nozzle.id)

        # Load all readings for these nozzles on the target date in one query
        readings_on_date = {}
        if all_nozzle_ids:
            readings = db.scalars(
                select(NozzleReading).where(
                    NozzleReading.nozzle_id.in_(all_nozzle_ids),
                    NozzleReading.reading_date == reading_date
                )
            ).all()
            readings_on_date = {r.nozzle_id: r for r in readings}

        # Identify nozzles that don't have a reading on the target date (need their previous latest reading)
        needed_prev_ids = [nid for nid in all_nozzle_ids if nid not in readings_on_date]
        prev_readings_map = {}

        if needed_prev_ids:
            # Greatest-n-per-group subquery join to retrieve the latest previous reading per nozzle
            subq = select(
                NozzleReading.nozzle_id,
                func.max(NozzleReading.reading_date).label("max_date")
            ).where(
                NozzleReading.nozzle_id.in_(needed_prev_ids),
                NozzleReading.reading_date < reading_date
            ).group_by(
                NozzleReading.nozzle_id
            ).subquery()

            prev_readings = db.scalars(
                select(NozzleReading)
                .join(
                    subq,
                    (NozzleReading.nozzle_id == subq.c.nozzle_id) & 
                    (NozzleReading.reading_date == subq.c.max_date)
                )
            ).all()
            prev_readings_map = {r.nozzle_id: r for r in prev_readings}

        for dispenser in dispensers:
            # ponytail: match the config tab, which lists every dispenser/nozzle
            # regardless of the legacy is_active flag (the UI manages `status`,
            # not is_active). Ceiling: OUT_OF_ORDER nozzles still appear here —
            # upgrade to filtering on `status == ACTIVE` if that's ever wanted.
            for nozzle in dispenser.nozzles:
                reading = readings_on_date.get(nozzle.id)
                prev = prev_readings_map.get(nozzle.id)
                yesterday_closing = prev.closing_reading if prev else None
                yesterday_sales = prev.sales if prev else None

                # Compute 7-day average sales for >3x jump sanity guard
                from datetime import timedelta
                seven_days_ago = reading_date - timedelta(days=7)
                avg_7d = db.scalar(
                    select(func.avg(NozzleReading.sales)).where(
                        NozzleReading.nozzle_id == nozzle.id,
                        NozzleReading.reading_date >= seven_days_ago,
                        NozzleReading.reading_date < reading_date,
                    )
                )
                avg_7d_sales = round(float(avg_7d), 2) if avg_7d is not None else None
                if reading:
                    opening_reading = reading.opening_reading if reading.opening_reading is not None else 0.0
                    closing_reading = reading.closing_reading
                    sales = reading.sales
                    opening_time = safe_format_time(reading.opening_time)
                    closing_time = safe_format_time(reading.closing_time)
                    interim_6am_reading = reading.interim_6am_reading
                    testing = reading.testing_liters if reading.testing_liters is not None else 0.0
                    return_testing_to_storage = reading.return_testing_to_storage
                    is_rollover = getattr(reading, "is_rollover", False) or False
                    is_meter_replaced = getattr(reading, "is_meter_replaced", False) or False
                else:
                    # Auto-rollover: load previous final reading as opening
                    prev = prev_readings_map.get(nozzle.id)
                    if prev and prev.closing_reading is not None:
                        opening_reading = prev.closing_reading
                    else:
                        opening_reading = nozzle.last_reading if nozzle.last_reading is not None else 0.0

                    closing_reading = None
                    sales = None
                    opening_time = "19:30"
                    closing_time = "19:30"
                    interim_6am_reading = None
                    testing = 0.0
                    return_testing_to_storage = True
                    is_rollover = False
                    is_meter_replaced = False

                # Ensure fuel type has fallback
                fuel_type_val = nozzle.fuel_type if nozzle.fuel_type else FuelType.PETROL

                items.append(
                    BulkFormNozzleItem(
                        nozzle_uuid=nozzle.uuid or "",
                        nozzle_name=nozzle.name or "Unknown Nozzle",
                        dispenser_name=dispenser.name or "Unknown Dispenser",
                        fuel_type=fuel_type_val,
                        opening_reading=opening_reading,
                        closing_reading=closing_reading,
                        sales=sales,
                        opening_time=opening_time,
                        closing_time=closing_time,
                        interim_6am_reading=interim_6am_reading,
                        testing=testing,
                        return_testing_to_storage=return_testing_to_storage,
                        meter_capacity=nozzle.meter_capacity,
                        is_rollover=is_rollover,
                        is_meter_replaced=is_meter_replaced,
                        yesterday_closing=yesterday_closing,
                        yesterday_sales=yesterday_sales,
                        avg_7d_sales=avg_7d_sales,
                    )
                )

        return BulkFormResponse(reading_date=reading_date, items=items)

    def post_bulk_readings(
        self,
        db: Session,
        data: BulkNozzleReadingCreate,
        actor_id: int | None = None,
    ) -> list[NozzleReading]:
        from app.services.day_closing_service import DayClosingService
        from app.services.fuel_tank_service import FuelTankService
        tank_service = FuelTankService()
        readings = []
        r_date = data.reading_date
        DayClosingService.ensure_day_open(db, r_date)

        def parse_time(t: str | None) -> time_type | None:
            if not t:
                return time_type(19, 30)
            try:
                h, m = t.split(":")
                return time_type(int(h), int(m))
            except Exception:
                return time_type(19, 30)

        # ── Pass 1: resolve + validate the WHOLE batch before writing anything.
        # A reading that empties a tank, or a selling nozzle with no tank linked,
        # must fail the whole save with a warning — never a partial commit.
        plan: list[dict] = []
        net_deduction: dict[int, float] = {}  # tank_id -> net liters removed by this batch

        for item in data.readings:
            nozzle = self.nozzle_repo.get_by_uuid(db, item.nozzle_uuid)
            if not nozzle:
                raise ValueError(f"Nozzle not found for UUID: {item.nozzle_uuid}")

            opening = item.opening_reading if item.opening_reading is not None else self.get_opening_readings(db, nozzle.uuid, r_date)

            is_meter_replaced = bool(item.is_meter_replaced)
            is_rollover = bool(item.is_rollover)

            if is_meter_replaced:
                if item.closing_reading < 0:
                    raise ValueError(
                        f"Closing reading for nozzle '{nozzle.name}' cannot be negative."
                    )
                gross_sales = item.closing_reading
            elif is_rollover:
                gross_sales = (nozzle.meter_capacity - opening) + item.closing_reading
            elif item.closing_reading < opening:
                raise ValueError(
                    f"Closing reading ({item.closing_reading}) for nozzle '{nozzle.name}' is below "
                    f"opening ({opening}). Fix the reading or explicitly flag Rollover / Meter Replaced."
                )
            else:
                gross_sales = item.closing_reading - opening

            if gross_sales < 0:
                raise ValueError(
                    f"Gross meter sales for nozzle '{nozzle.name}' cannot be negative."
                )

            if not is_meter_replaced and gross_sales > nozzle.meter_capacity * 0.1:
                raise ValueError(f"Meter sales for nozzle '{nozzle.name}' are implausibly high; review the reading or flag as Meter Replaced.")

            testing_liters = item.testing_liters or 0.0
            if testing_liters < 0:
                raise ValueError(f"Testing litres for nozzle '{nozzle.name}' cannot be negative.")
            if testing_liters > gross_sales:
                raise ValueError(
                    f"Testing litres ({testing_liters}) for nozzle '{nozzle.name}' exceed gross meter sales ({gross_sales:.2f})."
                )
            sales = gross_sales - testing_liters

            return_to_storage = item.return_testing_to_storage if item.return_testing_to_storage is not None else True
            tank_drawdown = gross_sales if not return_to_storage else sales

            existing = self.reading_repo.get_by_date(db, nozzle.id, r_date)
            old_tank_id = existing.nozzle.tank_id if existing else None
            
            if existing:
                old_return = getattr(existing, "return_testing_to_storage", True)
                old_drawdown = existing.sales if old_return else (existing.sales + existing.testing_liters)
            else:
                old_drawdown = 0.0

            # A nozzle that dispensed fuel must be tied to a storage tank so the
            # stock can be drawn down. Zero-sales readings are allowed unlinked.
            if not nozzle.tank_id and tank_drawdown > 0:
                raise ValueError(
                    f"Nozzle '{nozzle.name}' is not linked to a storage tank. "
                    f"Configure its tank in the dispenser settings before recording sales."
                )

            # Accumulate the net draw-down per tank so we can reject the batch if
            # any tank would go negative (physically impossible = data error).
            if nozzle.tank_id:
                if existing and old_tank_id and old_tank_id != nozzle.tank_id:
                    net_deduction[old_tank_id] = net_deduction.get(old_tank_id, 0.0) - old_drawdown
                    net_deduction[nozzle.tank_id] = net_deduction.get(nozzle.tank_id, 0.0) + tank_drawdown
                else:
                    diff = tank_drawdown - old_drawdown
                    net_deduction[nozzle.tank_id] = net_deduction.get(nozzle.tank_id, 0.0) + diff

            # Prevent corrupting tank stock if editing an earlier day above the next day's closing reading.
            next_reading = db.scalar(
                select(NozzleReading)
                .where(
                    NozzleReading.nozzle_id == nozzle.id,
                    NozzleReading.reading_date > r_date,
                )
                .order_by(NozzleReading.reading_date.asc())
                .limit(1)
            )
            if (
                next_reading is not None
                and not next_reading.is_meter_replaced
                and not next_reading.is_rollover
                and item.closing_reading > next_reading.closing_reading
            ):
                raise ValueError(
                    f"Closing reading ({item.closing_reading}) for nozzle '{nozzle.name}' exceeds "
                    f"next day's closing reading ({next_reading.closing_reading}) on "
                    f"{next_reading.reading_date}. Edit that later date first."
                )

            plan.append({
                "item": item, "nozzle": nozzle, "existing": existing,
                "opening": opening, "sales": sales, "testing_liters": testing_liters,
                "return_testing_to_storage": return_to_storage, "tank_drawdown": tank_drawdown,
                "old_tank_id": old_tank_id, "old_drawdown": old_drawdown,
                "is_rollover": is_rollover, "is_meter_replaced": is_meter_replaced,
            })

        for tank_id, removed in net_deduction.items():
            tank = db.get(FuelTank, tank_id)
            if tank and tank.current_stock_liters - removed < 0:
                raise ValueError(
                    f"Tank '{tank.name}' would run dry: only "
                    f"{tank.current_stock_liters:.1f} L in stock but this entry draws "
                    f"{removed:.1f} L. Record a stock delivery first, then save the readings."
                )

        # ── Pass 2: everything validated — commit the writes.
        for p in plan:
            item, nozzle, existing = p["item"], p["nozzle"], p["existing"]
            opening, sales, testing_liters = p["opening"], p["sales"], p["testing_liters"]
            return_to_storage, tank_drawdown = p["return_testing_to_storage"], p["tank_drawdown"]
            opening_time = parse_time(item.opening_time)
            closing_time = parse_time(item.closing_time)
            is_rollover = p["is_rollover"]
            is_meter_replaced = p["is_meter_replaced"]

            if existing:
                old_drawdown = p["old_drawdown"]
                existing.opening_reading = opening
                existing.closing_reading = item.closing_reading
                existing.testing_liters = testing_liters
                existing.return_testing_to_storage = return_to_storage
                existing.is_rollover = is_rollover
                existing.is_meter_replaced = is_meter_replaced
                existing.sales = sales
                existing.total_sales = sales
                existing.opening_time = opening_time
                existing.closing_time = closing_time
                existing.interim_6am_reading = item.interim_6am_reading
                reading = self.reading_repo.update(db, existing)

                # Deduct stock based on differences
                if nozzle.tank_id:
                    # If tank changed, restore to old tank and deduct from new tank
                    if p["old_tank_id"] and p["old_tank_id"] != nozzle.tank_id:
                        tank_service.restore_tank_stock(db, p["old_tank_id"], old_drawdown)
                        tank_service.deduct_tank_stock(db, nozzle.tank_id, tank_drawdown)
                    else:
                        diff = tank_drawdown - old_drawdown
                        tank_service.deduct_tank_stock(db, nozzle.tank_id, diff)
            else:
                new_reading = NozzleReading(
                    nozzle_id=nozzle.id,
                    reading_date=r_date,
                    opening_reading=opening,
                    closing_reading=item.closing_reading,
                    testing_liters=testing_liters,
                    return_testing_to_storage=return_to_storage,
                    is_rollover=is_rollover,
                    is_meter_replaced=is_meter_replaced,
                    sales=sales,
                    total_sales=sales,
                    opening_time=opening_time,
                    closing_time=closing_time,
                    interim_6am_reading=item.interim_6am_reading,
                    pump_id=nozzle.pump_id,
                )
                reading = self.reading_repo.create(db, new_reading)

                # Deduct stock for new reading
                if nozzle.tank_id:
                    tank_service.deduct_tank_stock(db, nozzle.tank_id, tank_drawdown)

            # Cascade updated closing_reading into the immediate next day's opening_reading
            # so editing an earlier day never double-deducts/credits tank stock.
            next_reading = db.scalar(
                select(NozzleReading)
                .where(
                    NozzleReading.nozzle_id == nozzle.id,
                    NozzleReading.reading_date > r_date,
                )
                .order_by(NozzleReading.reading_date.asc())
                .limit(1)
            )
            if next_reading is not None:
                if (
                    not next_reading.is_meter_replaced
                    and next_reading.opening_reading != item.closing_reading
                ):
                    if next_reading.is_rollover:
                        next_gross = (nozzle.meter_capacity - item.closing_reading) + next_reading.closing_reading
                    else:
                        next_gross = next_reading.closing_reading - item.closing_reading
                    if next_gross >= 0:
                        next_old_return = getattr(next_reading, "return_testing_to_storage", True)
                        next_old_draw = (
                            next_reading.sales
                            if next_old_return
                            else (next_reading.sales + next_reading.testing_liters)
                        )
                        next_sales = max(0.0, next_gross - (next_reading.testing_liters or 0.0))
                        next_new_draw = next_gross if not next_old_return else next_sales
                        next_reading.opening_reading = item.closing_reading
                        next_reading.sales = next_sales
                        next_reading.total_sales = next_sales
                        self.reading_repo.update(db, next_reading)
                        if nozzle.tank_id:
                            tank_service.deduct_tank_stock(db, nozzle.tank_id, next_new_draw - next_old_draw)
            else:
                # Only update nozzle.last_reading when saving the latest reading date.
                nozzle.last_reading = item.closing_reading
                self.nozzle_repo.update(db, nozzle)

            readings.append(reading)

        if readings:
            self.audit_service.log_action(
                db,
                action="Saved Meter Readings",
                target_table="nozzle_readings",
                target_id=str(readings[0].id),
                actor_id=actor_id,
                new_values={
                    "reading_date": str(r_date),
                    "count": len(readings),
                }
            )
            from app.services.stock_variance_service import StockVarianceService
            StockVarianceService().compute_daily_variance(db, r_date, actor_id=actor_id)

        return readings

    def get_all_readings(self, db: Session) -> list[NozzleReading]:
        return self.reading_repo.get_all_ordered(db)
