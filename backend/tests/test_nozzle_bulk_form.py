import pytest
from datetime import date, time as time_type, timedelta
from app.models.pump import Pump
from app.models.fuel_dispenser import FuelDispenser
from app.models.nozzle import Nozzle
from app.models.nozzle_reading import NozzleReading
from app.services.nozzle_service import NozzleService
from app.core.enums import FuelType, NozzleStatus

def test_get_bulk_form_time_formatting(db_session):
    # Get or create a pump
    pump = db_session.query(Pump).first()
    if not pump:
        pump = Pump(name="Test Pump", code="TST", address="Test Address")
        db_session.add(pump)
        db_session.commit()
        db_session.refresh(pump)

    # Create dispenser
    dispenser = FuelDispenser(name="Test Dispenser", status=NozzleStatus.ACTIVE, pump_id=pump.id)
    db_session.add(dispenser)
    db_session.commit()
    db_session.refresh(dispenser)

    # Create nozzle
    nozzle = Nozzle(
        dispenser_id=dispenser.id,
        name="Nozzle 1",
        fuel_type=FuelType.PETROL,
        last_reading=100.0,
        pump_id=pump.id,
    )
    db_session.add(nozzle)
    db_session.commit()
    db_session.refresh(nozzle)

    service = NozzleService()
    test_date = date(2026, 7, 20)

    # Clean existing readings for test_date if any
    db_session.query(NozzleReading).filter(
        NozzleReading.nozzle_id == nozzle.id,
        NozzleReading.reading_date == test_date
    ).delete()
    db_session.commit()

    # Create reading
    reading = NozzleReading(
        nozzle_id=nozzle.id,
        reading_date=test_date,
        opening_reading=100.0,
        closing_reading=200.0,
        sales=100.0,
        total_sales=100.0,
        pump_id=pump.id,
    )
    db_session.add(reading)
    db_session.commit()

    # 1. Test when opening_time and closing_time are None
    reading.opening_time = None
    reading.closing_time = None
    db_session.commit()
    res = service.get_bulk_form(db_session, test_date)
    item = next(i for i in res.items if i.nozzle_uuid == nozzle.uuid)
    assert item.opening_time == "19:30"
    assert item.closing_time == "19:30"

    # 2. Test when opening_time is datetime.time
    reading.opening_time = time_type(8, 5)
    reading.closing_time = time_type(17, 30)
    db_session.commit()
    db_session.refresh(reading)
    res = service.get_bulk_form(db_session, test_date)
    item = next(i for i in res.items if i.nozzle_uuid == nozzle.uuid)
    assert item.opening_time == "08:05"
    assert item.closing_time == "17:30"

    # 3. Test when opening_time is datetime.timedelta (without committing to SQLite)
    reading.opening_time = timedelta(hours=9, minutes=15)
    reading.closing_time = timedelta(hours=18, minutes=0)
    res = service.get_bulk_form(db_session, test_date)
    item = next(i for i in res.items if i.nozzle_uuid == nozzle.uuid)
    assert item.opening_time == "09:15"
    assert item.closing_time == "18:00"

    # 4. Test when opening_time is a string (without committing to SQLite)
    reading.opening_time = "07:45:00"
    reading.closing_time = "16:20"
    res = service.get_bulk_form(db_session, test_date)
    item = next(i for i in res.items if i.nozzle_uuid == nozzle.uuid)
    assert item.opening_time == "07:45"
    assert item.closing_time == "16:20"

def test_get_bulk_form_defensive_fallbacks(db_session):
    # Setup test DB entities
    pump = db_session.query(Pump).first()
    if not pump:
        pump = Pump(name="Test Pump", code="TST", address="Test Address")
        db_session.add(pump)
        db_session.commit()
        db_session.refresh(pump)

    dispenser = FuelDispenser(name="Test Dispenser", status=NozzleStatus.ACTIVE, pump_id=pump.id)
    db_session.add(dispenser)
    db_session.commit()
    db_session.refresh(dispenser)

    # Create nozzle with valid fields first
    nozzle = Nozzle(
        dispenser_id=dispenser.id,
        name="Nozzle Temp",
        fuel_type=FuelType.PETROL,
        last_reading=100.0,
        pump_id=pump.id,
    )
    db_session.add(nozzle)
    db_session.commit()
    db_session.refresh(nozzle)

    # Now override fields to None in-memory without committing
    nozzle.name = None
    nozzle.fuel_type = None
    nozzle.last_reading = None

    service = NozzleService()
    test_date = date(2026, 7, 21)

    # 1. Test rollover logic when no reading exists and last_reading is None
    res = service.get_bulk_form(db_session, test_date)
    item = next(i for i in res.items if i.nozzle_uuid == nozzle.uuid)
    assert item.opening_reading == 0.0
    assert item.nozzle_name == "Unknown Nozzle"
    assert item.fuel_type == FuelType.PETROL

    # 2. Test fallback when a reading exists but contains None/nulls
    # Put nozzle properties back to valid so we can commit a reading referencing it
    nozzle.name = "Nozzle Temp"
    nozzle.fuel_type = FuelType.PETROL
    nozzle.last_reading = 100.0
    db_session.commit()

    reading = NozzleReading(
        nozzle_id=nozzle.id,
        reading_date=test_date,
        opening_reading=120.0,
        closing_reading=220.0,
        sales=100.0,
        total_sales=100.0,
        pump_id=pump.id,
        testing_liters=5.0
    )
    db_session.add(reading)
    db_session.commit()

    # Now override reading fields to None in-memory
    reading.opening_reading = None
    reading.testing_liters = None

    res = service.get_bulk_form(db_session, test_date)
    item = next(i for i in res.items if i.nozzle_uuid == nozzle.uuid)
    assert item.opening_reading == 0.0
    assert item.testing == 0.0


def test_return_testing_to_storage_deductions(db_session):
    from app.models.fuel_tank import FuelTank
    from app.schemas.nozzle import BulkNozzleReadingCreate, NozzleReadingCreate

    # Get or create a pump
    pump = db_session.query(Pump).first()
    if not pump:
        pump = Pump(name="Test Pump", code="TST", address="Test Address")
        db_session.add(pump)
        db_session.commit()
        db_session.refresh(pump)

    # Create dispenser
    dispenser = FuelDispenser(name="Test Dispenser 2", status=NozzleStatus.ACTIVE, pump_id=pump.id)
    db_session.add(dispenser)
    db_session.commit()
    db_session.refresh(dispenser)

    # Create tank
    tank = FuelTank(
        name="Test Petrol Tank",
        fuel_type=FuelType.PETROL,
        capacity_liters=1000.0,
        current_stock_liters=500.0,
        pump_id=pump.id
    )
    db_session.add(tank)
    db_session.commit()
    db_session.refresh(tank)

    # Create nozzle referencing the tank
    nozzle = Nozzle(
        dispenser_id=dispenser.id,
        name="Nozzle 2",
        fuel_type=FuelType.PETROL,
        last_reading=100.0,
        tank_id=tank.id,
        pump_id=pump.id,
    )
    db_session.add(nozzle)
    db_session.commit()
    db_session.refresh(nozzle)

    service = NozzleService()
    test_date = date(2026, 7, 22)

    # Clean existing readings for test_date if any
    db_session.query(NozzleReading).filter(
        NozzleReading.nozzle_id == nozzle.id,
        NozzleReading.reading_date == test_date
    ).delete()
    db_session.commit()

    # 1. Save reading with return_testing_to_storage = True (default)
    # Gross sales = 200 - 100 = 100 L. Testing = 10 L. Net Sales = 90 L.
    # Since returned is True, stock deduction is 90 L.
    payload_true = BulkNozzleReadingCreate(
        reading_date=test_date,
        readings=[
            NozzleReadingCreate(
                nozzle_uuid=nozzle.uuid,
                opening_reading=100.0,
                closing_reading=200.0,
                testing_liters=10.0,
                return_testing_to_storage=True,
            )
        ]
    )

    initial_stock = tank.current_stock_liters  # 500
    service.post_bulk_readings(db_session, payload_true)
    db_session.refresh(tank)
    
    # 500 - 90 = 410 L
    assert tank.current_stock_liters == initial_stock - 90.0

    # 2. Save reading on the same date (updates existing) with return_testing_to_storage = False
    # Gross sales = 300 - 200 = 100 L. Testing = 10 L. Net Sales = 90 L.
    # Since returned is False, new stock deduction is 100 L.
    # Old drawdown was 90 L. Difference is 10 L.
    payload_update = BulkNozzleReadingCreate(
        reading_date=test_date,
        readings=[
            NozzleReadingCreate(
                nozzle_uuid=nozzle.uuid,
                opening_reading=100.0, # opening stays 100 for the same reading row
                closing_reading=200.0,
                testing_liters=10.0,
                return_testing_to_storage=False,
            )
        ]
    )

    current_stock = tank.current_stock_liters  # 410
    service.post_bulk_readings(db_session, payload_update)
    db_session.refresh(tank)
    
    # 410 - 10 = 400 L
    assert tank.current_stock_liters == current_stock - 10.0

    # 3. Save reading on a new date (insert) with return_testing_to_storage = False
    # Gross sales = 300 - 200 = 100 L. Testing = 10 L. Net Sales = 90 L.
    # Since returned is False, new stock deduction is 100 L.
    next_date = test_date + timedelta(days=1)
    payload_false = BulkNozzleReadingCreate(
        reading_date=next_date,
        readings=[
            NozzleReadingCreate(
                nozzle_uuid=nozzle.uuid,
                opening_reading=200.0,
                closing_reading=300.0,
                testing_liters=10.0,
                return_testing_to_storage=False,
            )
        ]
    )

    current_stock2 = tank.current_stock_liters  # 400
    service.post_bulk_readings(db_session, payload_false)
    db_session.refresh(tank)
    
    # 400 - 100 = 300 L
    assert tank.current_stock_liters == current_stock2 - 100.0


def test_nozzle_meter_rollover_and_replacement(db_session):
    from app.models.fuel_tank import FuelTank
    from app.schemas.nozzle import BulkNozzleReadingCreate, NozzleReadingCreate

    pump = db_session.query(Pump).first()
    if not pump:
        pump = Pump(name="Test Pump Rollover", code="TST-ROLL", address="Test Address")
        db_session.add(pump)
        db_session.flush()

    tank = FuelTank(name="Tank Rollover", fuel_type=FuelType.PETROL, capacity_liters=5000.0, current_stock_liters=4000.0, pump_id=pump.id)
    db_session.add(tank)
    db_session.flush()

    dispenser = FuelDispenser(name="Dispenser Rollover", status=NozzleStatus.ACTIVE, pump_id=pump.id)
    db_session.add(dispenser)
    db_session.flush()

    nozzle = Nozzle(
        dispenser_id=dispenser.id,
        name="Nozzle Rollover",
        fuel_type=FuelType.PETROL,
        last_reading=999980.0,
        meter_capacity=1000000.0,
        tank_id=tank.id,
        pump_id=pump.id,
    )
    db_session.add(nozzle)
    db_session.flush()

    service = NozzleService()
    test_date = date(2026, 7, 25)

    # 1. Mechanical Rollover: Opening = 999980.0, Closing = 20.0 => Gross sales = (1000000 - 999980) + 20 = 40.0 L
    payload_rollover = BulkNozzleReadingCreate(
        reading_date=test_date,
        readings=[
            NozzleReadingCreate(
                nozzle_uuid=nozzle.uuid,
                opening_reading=999980.0,
                closing_reading=20.0,
                is_rollover=True,
                testing_liters=5.0,
            )
        ]
    )

    readings = service.post_bulk_readings(db_session, payload_rollover)
    assert len(readings) == 1
    assert readings[0].is_rollover is True
    assert readings[0].sales == 35.0  # 40 gross - 5 testing

    # 2. Meter Replaced: Old meter was 45320.0, new meter closing = 50.0 => Gross sales = 50.0 L
    next_date = date(2026, 7, 26)
    payload_replaced = BulkNozzleReadingCreate(
        reading_date=next_date,
        readings=[
            NozzleReadingCreate(
                nozzle_uuid=nozzle.uuid,
                opening_reading=45320.0,
                closing_reading=50.0,
                is_meter_replaced=True,
                testing_liters=0.0,
            )
        ]
    )

    readings2 = service.post_bulk_readings(db_session, payload_replaced)
    assert len(readings2) == 1
    assert readings2[0].is_meter_replaced is True
    assert readings2[0].sales == 50.0

    # 3. Closing < Opening WITHOUT rollover/replacement flag must raise ValueError (not silently roll over or clamp to 0)
    with pytest.raises(ValueError, match="below opening"):
        service.post_bulk_readings(
            db_session,
            BulkNozzleReadingCreate(
                reading_date=date(2026, 7, 27),
                readings=[
                    NozzleReadingCreate(
                        nozzle_uuid=nozzle.uuid,
                        opening_reading=500.0,
                        closing_reading=450.0,
                    )
                ],
            ),
        )

    # 4. Testing > Gross sales must raise ValueError (not silently clamp net sales to 0)
    with pytest.raises(ValueError, match="exceed gross"):
        service.post_bulk_readings(
            db_session,
            BulkNozzleReadingCreate(
                reading_date=date(2026, 7, 27),
                readings=[
                    NozzleReadingCreate(
                        nozzle_uuid=nozzle.uuid,
                        opening_reading=500.0,
                        closing_reading=510.0,
                        testing_liters=20.0,
                    )
                ],
            ),
        )


def test_same_nozzle_name_allowed_across_dispensers(db_session):
    from app.database.scoping import active_pump_id
    from app.schemas.nozzle import NozzleCreate, NozzleUpdate

    pump = db_session.query(Pump).first()
    if not pump:
        pump = Pump(name="Test Pump", code="TST2", address="Test Address")
        db_session.add(pump)
        db_session.commit()
        db_session.refresh(pump)

    token = active_pump_id.set(pump.id)
    try:
        d1 = FuelDispenser(name="MPD Test 1", status=NozzleStatus.ACTIVE, pump_id=pump.id)
        d2 = FuelDispenser(name="MPD Test 2", status=NozzleStatus.ACTIVE, pump_id=pump.id)
        db_session.add_all([d1, d2])
        db_session.commit()
        db_session.refresh(d1)
        db_session.refresh(d2)

        service = NozzleService()
        n1 = service.create_nozzle(
            db_session,
            d1.uuid,
            NozzleCreate(name="N1", fuel_type=FuelType.DIESEL, last_reading=0.0),
        )
        # Same name "N1" on a different dispenser MUST succeed.
        n2 = service.create_nozzle(
            db_session,
            d2.uuid,
            NozzleCreate(name="N1", fuel_type=FuelType.PETROL, last_reading=0.0),
        )
        assert n1.name == "N1" and n2.name == "N1"

        # Duplicate "N1" on the SAME dispenser is still rejected.
        with pytest.raises(ValueError, match="already exists on this dispenser"):
            service.create_nozzle(
                db_session,
                d1.uuid,
                NozzleCreate(name="N1", fuel_type=FuelType.PETROL, last_reading=0.0),
            )

        # Renaming another nozzle on d2 to "N1" is rejected, renaming to "N2" succeeds.
        n3 = service.create_nozzle(
            db_session,
            d2.uuid,
            NozzleCreate(name="Temp", fuel_type=FuelType.PETROL, last_reading=0.0),
        )
        with pytest.raises(ValueError, match="already exists on this dispenser"):
            service.update_nozzle(db_session, n3.uuid, NozzleUpdate(name="N1"))
        updated = service.update_nozzle(db_session, n3.uuid, NozzleUpdate(name="N2"))
        assert updated.name == "N2"
    finally:
        active_pump_id.reset(token)

