from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    model_validator,
)
from app.common.pagination import PaginationResponse

from app.core.enums import (
    AIProvider,
    FuelType,
    PaymentMode,
    PaymentStatus,
    TallyStatus,
    VerificationStatus,
)


class VoucherItemCreate(BaseModel):
    fuel_type: FuelType
    quantity_liters: Decimal = Field(..., gt=0)
    rate_per_liter: Decimal = Field(..., gt=0)
    total_amount: Decimal = Field(..., gt=0)

    @model_validator(mode="after")
    def validate_item_amount(self) -> VoucherItemCreate:
        expected = self.quantity_liters * self.rate_per_liter
        if abs(expected - self.total_amount) > Decimal("1.00"):
            raise ValueError("quantity_liters * rate_per_liter must match total_amount within ₹1")
        return self


class VoucherItemResponse(BaseModel):
    uuid: UUID
    fuel_type: FuelType
    quantity_liters: Decimal
    rate_per_liter: Decimal
    total_amount: Decimal

    model_config = ConfigDict(from_attributes=True)


class VoucherBase(BaseModel):
    invoice_number: str = Field(..., min_length=1, max_length=50)
    invoice_date: date

    vehicle_number: str | None = Field(default=None, max_length=20)
    customer_name: str | None = Field(default=None, max_length=100)

    # Optional real customer link. Required for a CREDIT voucher to post
    # to the customer's ledger; free-text customer_name is kept for
    # OCR / walk-in sales with no linked account.
    customer_uuid: UUID | None = None

    # Optional attendant / employee attribution for daily staff money records.
    employee_uuid: UUID | None = None

    # Keep optional for backward compatibility
    fuel_type: FuelType | None = None
    quantity_liters: Decimal | None = None
    rate_per_liter: Decimal | None = None
    total_amount: Decimal = Field(..., gt=0)

    payment_mode: PaymentMode

    cash_amount: Decimal | None = Decimal("0.00")
    upi_amount: Decimal | None = Decimal("0.00")
    card_amount: Decimal | None = Decimal("0.00")
    credit_amount: Decimal | None = Decimal("0.00")

    remarks: str | None = None


class VoucherCreate(VoucherBase):
    # Path to the stored invoice image, set when the voucher is created from
    # the OCR upload flow. Absent for manually-entered vouchers.
    image_path: str | None = None
    bank_account_uuid: UUID | None = None
    override_credit_limit: bool = False
    items: list[VoucherItemCreate] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_amount_and_vehicle(self) -> VoucherCreate:
        # Amount mismatch check
        if self.quantity_liters is not None and self.rate_per_liter is not None:
            expected = self.quantity_liters * self.rate_per_liter
            if abs(expected - self.total_amount) > Decimal("1.00"):
                raise ValueError("quantity_liters * rate_per_liter must match total_amount within ₹1")

        # Split payment sum check
        if self.payment_mode == PaymentMode.SPLIT:
            split_sum = (
                (self.cash_amount or Decimal("0.00"))
                + (self.upi_amount or Decimal("0.00"))
                + (self.card_amount or Decimal("0.00"))
                + (self.credit_amount or Decimal("0.00"))
            )
            if abs(split_sum - self.total_amount) > Decimal("0.05"):
                raise ValueError(
                    f"For SPLIT payment mode, sum of split amounts (₹{split_sum:.2f}) must equal total_amount (₹{self.total_amount:.2f})"
                )

        # Vehicle number cleaning (normalize spaces/hyphens)
        if self.vehicle_number:
            import re
            cleaned = re.sub(r"[\s\-.]+", "", self.vehicle_number).upper()
            if cleaned:
                self.vehicle_number = cleaned
        return self


class VoucherUpdate(BaseModel):
    invoice_number: str | None = None
    invoice_date: date | None = None

    vehicle_number: str | None = None
    customer_name: str | None = None

    customer_uuid: UUID | None = None
    employee_uuid: UUID | None = None

    fuel_type: FuelType | None = None

    quantity_liters: Decimal | None = None
    rate_per_liter: Decimal | None = None
    total_amount: Decimal | None = None

    payment_mode: PaymentMode | None = None

    cash_amount: Decimal | None = None
    upi_amount: Decimal | None = None
    card_amount: Decimal | None = None
    credit_amount: Decimal | None = None

    bank_account_uuid: UUID | None = None
    remarks: str | None = None
    items: list[VoucherItemCreate] | None = None

    model_config = ConfigDict(extra="forbid")

    @model_validator(mode="after")
    def validate_amount_and_vehicle(self) -> VoucherUpdate:
        # Amount mismatch check (only if all quantity, rate and total_amount are updated)
        if self.quantity_liters is not None and self.rate_per_liter is not None and self.total_amount is not None:
            expected = self.quantity_liters * self.rate_per_liter
            if abs(expected - self.total_amount) > Decimal("1.00"):
                raise ValueError("quantity_liters * rate_per_liter must match total_amount within ₹1")

        # Vehicle number cleaning
        if self.vehicle_number:
            import re
            cleaned = re.sub(r"[\s\-.]+", "", self.vehicle_number).upper()
            if cleaned:
                self.vehicle_number = cleaned
        return self



class VoucherResponse(VoucherBase):
    uuid: UUID

    verification_status: VerificationStatus
    tally_status: TallyStatus

    payment_status: PaymentStatus
    amount_paid: Decimal
    balance_due: Decimal

    ai_provider: AIProvider | None
    ocr_confidence: float | None
    image_path: str | None

    is_amount_mismatch: bool = False
    calculated_amount: Decimal = Decimal("0.00")

    # UUID of the linked vehicle (None when the voucher isn't tied to one).
    # Lets clients deep-link to the vehicle ledger without a second lookup.
    vehicle_uuid: UUID | None = None

    customer_mobile: str | None = None

    employee_name: str | None = None
    employee_left_date: date | None = None

    is_active: bool

    # Timestamp fields — when the voucher was first saved and last modified.
    created_at: datetime
    updated_at: datetime

    items: list[VoucherItemResponse] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True)

    @model_validator(mode="before")
    @classmethod
    def resolve_customer_uuid(cls, data: Any) -> Any:
        """
        The ORM Voucher has ``customer_id`` and an optional ``customer``
        relationship, not ``customer_uuid``. When serializing from the ORM,
        flatten the linked customer's uuid (or None) so the field resolves.
        """
        # Only transform ORM objects (attribute access), not dicts.
        if isinstance(data, dict):
            items = data.get("items", [])
            if items:
                calc_amt = sum(Decimal(str(item.get("quantity_liters") or 0)) * Decimal(str(item.get("rate_per_liter") or 0)) for item in items)
            else:
                qty = Decimal(str(data.get("quantity_liters") or 0))
                rate = Decimal(str(data.get("rate_per_liter") or 0))
                calc_amt = (qty * rate)
            calc_amt = Decimal(calc_amt).quantize(Decimal("0.01"))
            total = Decimal(str(data.get("total_amount") or 0))
            mismatch = abs(calc_amt - total) > Decimal("0.05")
            data.setdefault("is_amount_mismatch", mismatch)
            data.setdefault("calculated_amount", calc_amt)
            return data

        if not hasattr(data, "invoice_number"):
            return data

        customer = getattr(data, "customer", None)
        vehicle = getattr(data, "vehicle", None)
        employee = getattr(data, "employee", None)
        items = getattr(data, "items", [])

        if items:
            calc_amt = sum(Decimal(str(item.quantity_liters or 0)) * Decimal(str(item.rate_per_liter or 0)) for item in items)
        else:
            qty = Decimal(str(data.quantity_liters or 0))
            rate = Decimal(str(data.rate_per_liter or 0))
            calc_amt = (qty * rate)
        calc_amt = Decimal(calc_amt).quantize(Decimal("0.01"))
        total = Decimal(str(data.total_amount or 0))
        mismatch = abs(calc_amt - total) > Decimal("0.05")

        item_responses = []
        for item in items:
            item_responses.append({
                "uuid": item.uuid,
                "fuel_type": item.fuel_type,
                "quantity_liters": item.quantity_liters,
                "rate_per_liter": item.rate_per_liter,
                "total_amount": item.total_amount,
            })

        return {
            "uuid": data.uuid,
            "invoice_number": data.invoice_number,
            "invoice_date": data.invoice_date,
            "vehicle_number": data.vehicle_number,
            "customer_name": data.customer_name,
            "customer_uuid": (
                customer.uuid if customer is not None else None
            ),
            "customer_mobile": (
                customer.mobile if customer is not None else None
            ),
            "vehicle_uuid": (
                vehicle.uuid if vehicle is not None else None
            ),
            "employee_uuid": (
                employee.uuid if employee is not None else None
            ),
            "employee_name": (
                employee.full_name if employee is not None else None
            ),
            "employee_left_date": (
                getattr(employee, "left_date", None) if employee is not None else None
            ),
            "fuel_type": data.fuel_type,
            "quantity_liters": data.quantity_liters,
            "rate_per_liter": data.rate_per_liter,
            "total_amount": data.total_amount,
            "payment_mode": data.payment_mode,
            "cash_amount": data.cash_amount,
            "upi_amount": data.upi_amount,
            "card_amount": data.card_amount,
            "credit_amount": data.credit_amount,
            "remarks": data.remarks,
            "verification_status": data.verification_status,
            "tally_status": data.tally_status,
            "payment_status": data.payment_status,
            "amount_paid": data.amount_paid,
            "balance_due": data.balance_due,
            "ai_provider": data.ai_provider,
            "ocr_confidence": data.ocr_confidence,
            "image_path": data.image_path,
            "is_active": data.is_active,
            "created_at": data.created_at,
            "updated_at": data.updated_at,
            "is_amount_mismatch": mismatch,
            "calculated_amount": calc_amt,
            "items": item_responses,
        }


class VoucherListResponse(BaseModel):
    items: list[VoucherResponse]

    pagination: PaginationResponse

    model_config = ConfigDict(
        frozen=True,
    )