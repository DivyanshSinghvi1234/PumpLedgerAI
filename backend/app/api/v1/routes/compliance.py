from __future__ import annotations

from datetime import date
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.common.csv_export import csv_streaming_response
from app.core.dependencies import get_current_user, get_db, require_roles
from app.core.enums import UserRole
from app.models.user import User
from app.schemas.compliance import (
    MorningCheckSummaryResponse,
    MorningDensityCreate,
    MorningDensityTankRow,
    NozzleDeliveryCheckCreate,
    NozzleDeliveryCheckRow,
)
from app.services.compliance_service import ComplianceService

router = APIRouter(
    prefix="/compliance",
    tags=["MDG 2024 Compliance & Density Register"],
)
service = ComplianceService()
manager = [Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))]


@router.get("/morning-check", response_model=MorningCheckSummaryResponse)
def get_morning_check(
    check_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
):
    return service.get_morning_check_status(db, check_date=check_date)


@router.post(
    "/morning-density",
    response_model=MorningDensityTankRow,
    status_code=status.HTTP_201_CREATED,
)
def record_morning_density(
    payload: MorningDensityCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return service.record_morning_density(db, payload, actor_id=current_user.id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post(
    "/nozzle-test",
    response_model=NozzleDeliveryCheckRow,
    status_code=status.HTTP_201_CREATED,
)
def record_nozzle_test(
    payload: NozzleDeliveryCheckCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return service.record_nozzle_test(db, payload, actor_id=current_user.id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("/density-register/export", dependencies=manager)
def export_density_register(
    from_date: date | None = Query(default=None),
    to_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
):
    header, rows = service.export_density_register_csv(
        db,
        from_date=from_date,
        to_date=to_date,
    )
    return csv_streaming_response("morning_density_register.csv", header, rows)
