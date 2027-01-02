from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.dependencies import get_current_user, get_db, require_roles
from app.core.enums import LedgerEntryType, UserRole, signed_amount
from app.models.user import User
from app.core.exceptions import CustomerNotFoundError
from app.models.ledger_entry import LedgerEntry
from datetime import date
from app.schemas.ledger import (
    LedgerAdjustmentCreate,
    LedgerEntryResponse,
    LedgerListResponse,
    LedgerGroupedResponse,
)
from app.services.ledger_service import LedgerService

router = APIRouter(
    prefix="/customers",
    tags=["Ledger"],
)

service = LedgerService()

# Only managers and admins may post manual adjustments.
manager = [Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))]


@router.get(
    "/ledger/adjustments",
    dependencies=manager,
)
def list_daily_ledger_adjustments(
    on_date: date = Query(..., description="Date (YYYY-MM-DD) to fetch manual non-cash ledger adjustments"),
    db: Session = Depends(get_db),
):
    """Return active manual DEBIT_ADJUSTMENT and CREDIT_ADJUSTMENT entries for one date
    (excludes INCOME loans, vouchers, and cash payments). Pump-scoped automatically."""
    rows = db.scalars(
        select(LedgerEntry)
        .options(joinedload(LedgerEntry.customer))
        .where(
            LedgerEntry.is_active.is_(True),
            LedgerEntry.entry_date == on_date,
            LedgerEntry.reference_type == "ADJUSTMENT",
            LedgerEntry.entry_type.in_(
                [LedgerEntryType.DEBIT_ADJUSTMENT, LedgerEntryType.CREDIT_ADJUSTMENT]
            ),
        )
        .order_by(LedgerEntry.id.asc())
    ).all()
    return [
        {
            "uuid": r.uuid,
            "customer_uuid": r.customer.uuid if r.customer else None,
            "customer_name": r.customer.name if r.customer else "Unknown",
            "entry_type": r.entry_type.value if hasattr(r.entry_type, "value") else str(r.entry_type),
            "amount": float(r.amount),
            "entry_date": r.entry_date.isoformat(),
            "remarks": r.remarks,
        }
        for r in rows
    ]


@router.get(
    "/{customer_uuid}/ledger",
    response_model=LedgerListResponse,
)
def get_customer_ledger(
    customer_uuid: str,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
):
    try:
        return service.list_for_customer(
            db,
            customer_uuid,
            page=page,
            page_size=page_size,
        )
    except CustomerNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc


@router.get(
    "/{customer_uuid}/grouped",
    response_model=LedgerGroupedResponse,
)
def get_ledger_grouped(
    customer_uuid: str,
    from_date: date | None = Query(None),
    to_date: date | None = Query(None),
    db: Session = Depends(get_db),
):
    try:
        result = service.list_for_customer_grouped_by_date(
            db, customer_uuid, from_date=from_date, to_date=to_date
        )
        return LedgerGroupedResponse(**result)
    except CustomerNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc


@router.post(
    "/{customer_uuid}/ledger/adjustments",
    response_model=LedgerEntryResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=manager,
)
def create_ledger_adjustment(
    customer_uuid: str,
    data: LedgerAdjustmentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        entry = service.create_adjustment(
            db,
            customer_uuid,
            data,
            actor_id=current_user.id,
        )
    except CustomerNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc

    # Return the newly-created entry with its signed effect. balance_after
    # for a single POST is the customer's new balance.
    return LedgerEntryResponse(
        uuid=entry.uuid,
        entry_type=entry.entry_type,
        amount=entry.amount,
        signed_amount=signed_amount(entry.entry_type, entry.amount),
        balance_after=entry.customer.outstanding_balance,
        entry_date=entry.entry_date,
        reference_type=entry.reference_type,
        remarks=entry.remarks,
    )


@router.put(
    "/{customer_uuid}/ledger/adjustments/{entry_uuid}",
    response_model=LedgerEntryResponse,
    dependencies=manager,
)
def update_ledger_adjustment(
    customer_uuid: str,
    entry_uuid: str,
    data: LedgerAdjustmentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        entry = service.update_adjustment(
            db, customer_uuid, entry_uuid, data, actor_id=current_user.id
        )
    except CustomerNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    return LedgerEntryResponse(
        uuid=entry.uuid,
        entry_type=entry.entry_type,
        amount=entry.amount,
        signed_amount=signed_amount(entry.entry_type, entry.amount),
        balance_after=entry.customer.outstanding_balance,
        entry_date=entry.entry_date,
        reference_type=entry.reference_type,
        remarks=entry.remarks,
    )


@router.delete(
    "/{customer_uuid}/ledger/adjustments/{entry_uuid}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=manager,
)
def delete_ledger_adjustment(
    customer_uuid: str,
    entry_uuid: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        service.delete_adjustment(
            db, customer_uuid, entry_uuid, actor_id=current_user.id
        )
    except CustomerNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
