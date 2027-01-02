from datetime import date, timedelta
from decimal import Decimal
from typing import Sequence
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session


from app.core.dependencies import get_current_user, get_db, require_roles
from app.core.enums import UserRole
from app.models.user import User
from app.models.pump import Pump
from app.schemas.bank_account import (
    BankAccountCreate,
    BankAccountResponse,
    BankAccountUpdate,
    CashDepositRequest,
    BankTransactionResponse,
    LiquidFundsSummaryResponse,
    UpiAccountCreate,
    UpiAccountUpdate,
    UpiAccountResponse,
)
from app.services.bank_account_service import (
    BankAccountService,
    BankAccountNotFoundError,
)

router = APIRouter(prefix="/bank-accounts", tags=["Bank Accounts"])
service = BankAccountService()

manager_required = [
    Depends(get_current_user),
    Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER)),
]



def _get_active_pump_id(db: Session) -> int:
    from app.database.scoping import active_pump_id
    pid = active_pump_id.get()
    if pid is not None:
        return pid
    p = db.scalars(select(Pump).where(Pump.is_active.is_(True))).first()
    return p.id if p else 1



@router.get(
    "",
    response_model=Sequence[BankAccountResponse],
    dependencies=manager_required,
)
def list_bank_accounts(
    db: Session = Depends(get_db),
):
    pump_id = _get_active_pump_id(db)
    return service.list_bank_accounts(db, pump_id)


@router.get(
    "/summary",
    response_model=LiquidFundsSummaryResponse,
    dependencies=manager_required,
)
def get_liquid_funds_summary(
    as_of: date | None = Query(default=None),
    db: Session = Depends(get_db),
):
    pump_id = _get_active_pump_id(db)
    return service.get_liquid_funds_summary(db, pump_id, as_of=as_of)


@router.get(
    "/cash-breakdown",
    dependencies=manager_required,
)
def get_cash_breakdown(
    as_of: date = Query(..., description="Date (YYYY-MM-DD) to explain Cash Available"),
    db: Session = Depends(get_db),
):
    pump_id = _get_active_pump_id(db)
    return service.get_cash_breakdown(db, pump_id, as_of=as_of)


@router.post(
    "/adjust-cash",
    response_model=LiquidFundsSummaryResponse,
    dependencies=manager_required,
)
def adjust_cash_available(
    body: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from decimal import Decimal, InvalidOperation

    pump_id = _get_active_pump_id(db)
    raw = body.get("target_amount")
    try:
        target = Decimal(str(raw)).quantize(Decimal("0.01"))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Enter a valid cash amount.") from exc
    raw_date = body.get("adjustment_date")
    adj_date: date | None = None
    if raw_date:
        try:
            adj_date = date.fromisoformat(str(raw_date))
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid adjustment_date format (YYYY-MM-DD).") from exc
    try:
        return service.adjust_cash_available(
            db,
            pump_id=pump_id,
            target_amount=target,
            reason=body.get("reason"),
            actor_id=current_user.id,
            adjustment_date=adj_date,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get(
    "/unsettled-digital",
    dependencies=manager_required,
)
def get_unsettled_digital(
    days: int = Query(14, ge=1, le=90),
    db: Session = Depends(get_db),
):
    """Compare expected digital sales (UPI/Card/Bank from DayClosing) vs bank inflows."""
    from app.models.bank_account import BankTransaction
    from app.models.day_closing import DayClosing

    pump_id = _get_active_pump_id(db)
    start_date = date.today() - timedelta(days=days - 1)

    closings = list(
        db.scalars(
            select(DayClosing)
            .where(
                DayClosing.pump_id == pump_id,
                DayClosing.closing_date >= start_date,
            )
            .order_by(DayClosing.closing_date.desc())
        ).all()
    )
    txns = list(
        db.scalars(
            select(BankTransaction).where(
                BankTransaction.pump_id == pump_id,
                BankTransaction.transaction_date >= start_date,
                BankTransaction.transaction_type.in_(["DEPOSIT", "INCOME"]),
            )
        ).all()
    )

    expected_upi = sum((Decimal(str(c.upi_sales or 0)) for c in closings), Decimal("0.00"))
    expected_card = sum((Decimal(str(c.card_sales or 0)) for c in closings), Decimal("0.00"))
    expected_bank = sum((Decimal(str(c.bank_sales or 0)) for c in closings), Decimal("0.00"))
    expected_total = expected_upi + expected_card + expected_bank

    # Subtract cash deposited directly to bank so the comparison reflects digital inflows.
    cash_deposited = sum(
        (Decimal(str(c.cash_deposited_to_bank or 0)) for c in closings), Decimal("0.00")
    )
    total_bank_credits = sum((Decimal(str(t.amount or 0)) for t in txns), Decimal("0.00"))
    estimated_digital_settled = max(total_bank_credits - cash_deposited, Decimal("0.00"))
    gap = expected_total - estimated_digital_settled

    return {
        "days": days,
        "start_date": start_date.isoformat(),
        "closings_count": len(closings),
        "expected_upi": float(expected_upi),
        "expected_card": float(expected_card),
        "expected_bank": float(expected_bank),
        "expected_total": float(expected_total),
        "bank_credits_logged": float(total_bank_credits),
        "cash_deposited": float(cash_deposited),
        "estimated_digital_settled": float(estimated_digital_settled),
        "unsettled_gap": float(gap if gap > 0 else Decimal("0.00")),
    }


@router.post(
    "",
    response_model=BankAccountResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=manager_required,
)
def create_bank_account(
    data: BankAccountCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    pump_id = _get_active_pump_id(db)
    return service.create_bank_account(db, data, pump_id, actor_id=current_user.id)


@router.post(
    "/deposit-cash",
    status_code=status.HTTP_200_OK,
    dependencies=manager_required,
)
def deposit_cash_to_bank(
    data: CashDepositRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    pump_id = _get_active_pump_id(db)
    try:
        txn = service.deposit_cash_to_bank(db, data, pump_id, actor_id=current_user.id)
        return {"status": "success", "message": f"Successfully deposited ₹{data.amount:,.2f} to bank account.", "transaction_uuid": txn.uuid}
    except BankAccountNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


class BankTransferRequest(BaseModel):
    from_bank_account_uuid: str
    to_bank_account_uuid: str
    amount: Decimal = Field(..., gt=0)
    transfer_date: date = Field(default_factory=date.today)
    reference_number: str | None = None
    remarks: str | None = None


class BankCashWithdrawalRequest(BaseModel):
    bank_account_uuid: str
    amount: Decimal = Field(..., gt=0)
    withdrawal_date: date = Field(default_factory=date.today)
    reference_number: str | None = None
    remarks: str | None = None


@router.post(
    "/transfer",
    status_code=status.HTTP_200_OK,
    dependencies=manager_required,
)
def transfer_between_banks(
    data: BankTransferRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    pump_id = _get_active_pump_id(db)
    try:
        out_txn, in_txn = service.transfer_between_accounts(
            db,
            from_bank_account_uuid=data.from_bank_account_uuid,
            to_bank_account_uuid=data.to_bank_account_uuid,
            amount=data.amount,
            transfer_date=data.transfer_date,
            pump_id=pump_id,
            reference_number=data.reference_number,
            remarks=data.remarks,
            actor_id=current_user.id,
        )
        return {
            "status": "success",
            "message": f"Transferred ₹{data.amount:,.2f} between bank accounts.",
            "out_transaction_uuid": str(out_txn.uuid),
            "in_transaction_uuid": str(in_txn.uuid),
        }
    except BankAccountNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post(
    "/withdraw-cash",
    status_code=status.HTTP_200_OK,
    dependencies=manager_required,
)
def withdraw_bank_to_cash(
    data: BankCashWithdrawalRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    pump_id = _get_active_pump_id(db)
    try:
        txn = service.withdraw_bank_to_cash(
            db,
            bank_account_uuid=data.bank_account_uuid,
            amount=data.amount,
            withdrawal_date=data.withdrawal_date,
            pump_id=pump_id,
            reference_number=data.reference_number,
            remarks=data.remarks,
            actor_id=current_user.id,
        )
        return {
            "status": "success",
            "message": f"Withdrew ₹{data.amount:,.2f} from bank to Forecourt Cash Drawer.",
            "transaction_uuid": str(txn.uuid),
        }
    except BankAccountNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


class BankReconcileRequest(BaseModel):
    csv_text: str = Field(..., min_length=1)


@router.patch(
    "/{uuid}",
    response_model=BankAccountResponse,
    dependencies=manager_required,
)
def update_bank_account(
    uuid: str,
    data: BankAccountUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return service.update_bank_account(db, uuid, data, actor_id=current_user.id)
    except BankAccountNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post(
    "/{uuid}/reconcile",
    dependencies=manager_required,
)
def reconcile_bank_statement(
    uuid: str,
    data: BankReconcileRequest,
    db: Session = Depends(get_db),
):
    try:
        return service.reconcile_csv(db, uuid, data.csv_text)
    except BankAccountNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get(
    "/transactions",
    dependencies=manager_required,
)
def list_transactions(
    limit: int = 50,
    on_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
):
    pump_id = _get_active_pump_id(db)
    return service.list_transactions(db, pump_id, limit=limit, on_date=on_date)


@router.patch(
    "/transactions/{txn_uuid}",
    status_code=status.HTTP_200_OK,
    dependencies=manager_required,
)
def update_cash_deposit_transaction(
    txn_uuid: str,
    body: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from decimal import Decimal, InvalidOperation

    amount: Decimal | None = None
    if body.get("amount") is not None:
        try:
            amount = Decimal(str(body.get("amount"))).quantize(Decimal("0.01"))
        except (InvalidOperation, TypeError, ValueError) as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Enter a valid deposit amount.") from exc
    deposit_date: date | None = None
    if body.get("deposit_date"):
        try:
            deposit_date = date.fromisoformat(str(body["deposit_date"]))
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid deposit_date (YYYY-MM-DD).") from exc
    try:
        txn = service.update_deposit_transaction(
            db,
            txn_uuid,
            bank_account_uuid=body.get("bank_account_uuid") or None,
            amount=amount,
            deposit_date=deposit_date,
            reference_number=body.get("reference_number"),
            remarks=body.get("remarks"),
            actor_id=current_user.id,
        )
        return {
            "status": "success",
            "transaction_uuid": txn.uuid,
            "amount": float(txn.amount),
            "deposit_date": str(txn.transaction_date),
        }
    except BankAccountNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.delete(
    "/transactions/{txn_uuid}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=manager_required,
)
def reverse_bank_transaction(
    txn_uuid: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        service.reverse_transaction_by_uuid(db, txn_uuid, actor_id=current_user.id)
    except BankAccountNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc



@router.get(
    "/upi-summary",
)
def get_upi_collection_summary(
    on_date: date | None = None,
    db: Session = Depends(get_db),
    _current_user: User = Depends(get_current_user),
):
    pump_id = _get_active_pump_id(db)
    target_date = on_date or date.today()
    return service.get_upi_collection_summary(db, pump_id, target_date)


@router.get(
    "/upi",
    response_model=Sequence[UpiAccountResponse],
)
def list_upi_accounts(
    db: Session = Depends(get_db),
    _current_user: User = Depends(get_current_user),
):
    pump_id = _get_active_pump_id(db)
    return service.list_upi_accounts(db, pump_id)


@router.post(
    "/upi",
    response_model=UpiAccountResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=manager_required,
)
def create_upi_account(
    data: UpiAccountCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    pump_id = _get_active_pump_id(db)
    try:
        return service.create_upi_account(db, data, pump_id, actor_id=current_user.id)
    except BankAccountNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.patch(
    "/upi/{upi_uuid}",
    response_model=UpiAccountResponse,
    dependencies=manager_required,
)
def update_upi_account(
    upi_uuid: str,
    data: UpiAccountUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return service.update_upi_account(db, upi_uuid, data, actor_id=current_user.id)
    except BankAccountNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.delete(
    "/upi/{upi_uuid}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=manager_required,
)
def delete_upi_account(
    upi_uuid: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        service.delete_upi_account(db, upi_uuid, actor_id=current_user.id)
    except BankAccountNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post(
    "/match-day-closing",
    dependencies=manager_required,
)
def match_day_closing(
    closing_date: date,
    bank_account_uuid: str | None = None,
    db: Session = Depends(get_db),
):
    pump_id = _get_active_pump_id(db)
    return service.match_day_closing(db, pump_id, closing_date, bank_account_uuid)


@router.delete(
    "/{uuid}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=manager_required,
)
def deactivate_bank_account(
    uuid: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        account = service.get_by_uuid(db, uuid)
        account.is_active = False
        db.flush()
    except BankAccountNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
