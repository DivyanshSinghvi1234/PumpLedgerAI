from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from pydantic import BaseModel, Field


class MorningDensityCreate(BaseModel):
    tank_uuid: str
    check_date: date | None = None
    density_at_15c: Decimal = Field(gt=Decimal("500"), le=Decimal("1000"))
    observed_density: Decimal | None = Field(default=None, gt=Decimal("500"), le=Decimal("1000"))
    temperature_c: Decimal | None = Field(default=None, ge=Decimal("-10"), le=Decimal("70"))
    product_dip_cm: Decimal | None = Field(default=None, ge=Decimal("0"))
    product_dip_liters: Decimal | None = Field(default=None, ge=Decimal("0"))
    water_dip_mm: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    remarks: str | None = None


class MorningDensityTankRow(BaseModel):
    tank_uuid: str
    tank_name: str
    fuel_type: str
    capacity_liters: float
    current_stock_liters: float
    logged: bool
    log_uuid: str | None = None
    density_at_15c: float | None = None
    observed_density: float | None = None
    temperature_c: float | None = None
    product_dip_cm: float | None = None
    product_dip_liters: float | None = None
    water_dip_mm: float = 0.0
    is_before_10am: bool | None = None
    recorded_at: datetime | None = None
    remarks: str | None = None


class NozzleDeliveryCheckCreate(BaseModel):
    nozzle_uuid: str
    check_date: date | None = None
    measure_ml_diff: int = Field(ge=-500, le=500)
    wm_seal_status: Literal["INTACT", "PROBLEM"] = "INTACT"
    remarks: str | None = None


class NozzleDeliveryCheckRow(BaseModel):
    nozzle_uuid: str
    nozzle_name: str
    fuel_type: str
    logged: bool
    check_uuid: str | None = None
    measure_ml_diff: int | None = None
    wm_seal_status: str | None = None
    action_required: str | None = None
    remarks: str | None = None


class MorningCheckSummaryResponse(BaseModel):
    check_date: date
    is_past_10am_ist: bool
    tanks_total: int
    tanks_logged: int
    nozzles_total: int
    nozzles_logged: int
    any_stop_nozzle: bool
    any_recalibrate_15d: bool
    any_water_detected: bool
    tanks: list[MorningDensityTankRow]
    nozzles: list[NozzleDeliveryCheckRow]
