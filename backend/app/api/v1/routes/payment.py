from __future__ import annotations

from datetime import date
from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.common.pagination import build_pagination
from app.core.dependencies import get_db, require_roles, get_current_user
from app.core.enums import UserRole
from app.models.user import User
from app.core.exceptions import (
    CustomerNotFoundError,
    PaymentNotFoundError,
    VoucherNotFoundError,
    SettlementError,
)
from app.schemas.payment import (
    PaymentCreate,
    PaymentListResponse,
    PaymentResponse,
    PaymentFifoAllocateRequest,
    PaymentAllocationCreate,
)
from app.services.payment_service import PaymentService
from app.services.voucher_payment_service import VoucherPaymentService


router = APIRouter(
    prefix="/payments",
    tags=["Payments"],
)

service = PaymentService()
voucher_payment_service = VoucherPaymentService()

# Only managers and admins may record or reverse payments.
manager = [Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))]


@router.post(
    "",
    response_model=PaymentResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=manager,
)
def create_payment(
    data: PaymentCreate,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return service.create(
            db,
            data,
            actor_id=current_user.id,
            idempotency_key=idempotency_key,
        )
    except CustomerNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except SettlementError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@router.post(
    "/allocate-fifo",
    response_model=PaymentResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=manager,
)
def allocate_payment_fifo(
    data: PaymentFifoAllocateRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return voucher_payment_service.allocate_payment_fifo(
            db,
            customer_uuid=str(data.customer_uuid),
            amount=data.amount,
            payment_mode=data.payment_mode,
            cash_amount=data.cash_amount,
            bank_amount=data.bank_amount,
            payment_date=data.payment_date,
            bank_account_uuid=str(data.bank_account_uuid) if data.bank_account_uuid else None,
            reference_number=data.reference_number,
            remarks=data.remarks,
            vehicle_uuid=(
                str(data.vehicle_uuid) if data.vehicle_uuid else None
            ),
            vehicle_number=data.vehicle_number,
            actor_id=current_user.id,
            idempotency_key=idempotency_key,
        )
    except CustomerNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@router.post(
    "/allocate",
    response_model=PaymentResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=manager,
)
def allocate_payment(
    data: PaymentAllocationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return voucher_payment_service.allocate_payment(
            db,
            data,
            actor_id=current_user.id,
        )
    except CustomerNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except VoucherNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except SettlementError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@router.get(
    "",
    response_model=PaymentListResponse,
)
def get_payments(
    customer_uuid: str | None = Query(
        default=None,
        description="Filter payments by customer UUID",
    ),
    search: str | None = Query(
        default=None,
        description="Search reference number or customer name",
    ),
    payment_date: date | None = Query(
        default=None,
        description="Filter payments by exact date",
    ),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
):
    items, total = service.search(
        db,
        customer_uuid=customer_uuid,
        search=search,
        payment_date=payment_date,
        page=page,
        page_size=page_size,
    )

    return PaymentListResponse(
        items=items,
        pagination=build_pagination(
            page=page,
            page_size=page_size,
            total_items=total,
        ),
    )


@router.get(
    "/{payment_uuid}",
    response_model=PaymentResponse,
)
def get_payment(
    payment_uuid: str,
    db: Session = Depends(get_db),
):
    try:
        return service.get_by_uuid(db, payment_uuid)
    except PaymentNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc


@router.delete(
    "/{payment_uuid}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=manager,
)
def delete_payment(
    payment_uuid: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        service.delete(db, payment_uuid, actor_id=current_user.id)
    except PaymentNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
