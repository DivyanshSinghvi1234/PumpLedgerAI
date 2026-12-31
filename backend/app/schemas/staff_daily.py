from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, Field


class StaffDailyRecordResponse(BaseModel):
    record_uuid: str | None = None
    employee_uuid: str
    employee_name: str
    employee_role: str
    is_active: bool
    left_date: date | None = None
    record_date: date
    shift_label: str = "ALL_DAY"
    is_day_locked: bool = False
    is_locked_snapshot: bool = False

    # Auto fields (1, 2, 3, 5) — never overwritten by typed values
    cash_collected: Decimal = Decimal("0.00")
    upi_station: Decimal = Decimal("0.00")
    card_received: Decimal = Decimal("0.00")
    credit_slips_count: int = 0
    credit_slips_amount: Decimal = Decimal("0.00")

    # Typed fields (optional sale_amount + 4, 6, 7, 9)
    sale_amount: Decimal | None = None
    personal_upi_amount: Decimal = Decimal("0.00")
    cash_expenses_paid: Decimal = Decimal("0.00")
    cash_expenses_reason: str | None = None
    cash_handed_over: Decimal = Decimal("0.00")
    handed_over_at: datetime | None = None
    received_by_name: str | None = None
    counted_cash: Decimal | None = None

    # Computed fields (8, 10)
    expected_cash: Decimal = Decimal("0.00")
    difference: Decimal | None = None

    # Review / acknowledgment / deduction confirmation
    manager_review_note: str | None = None
    reviewed_by_name: str | None = None
    reviewed_at: datetime | None = None
    staff_acknowledged_at: datetime | None = None
    staff_ack_note: str | None = None
    shortage_deduction_posted: bool = False
    shortage_ledger_entry_id: int | None = None

    # Reversal / history metadata
    is_reversal: bool = False
    reverses_record_uuid: str | None = None
    reversal_reason: str | None = None


class StaffDailyRecordUpsertRequest(BaseModel):
    shift_label: str = Field(default="ALL_DAY", max_length=20)
    sale_amount: Decimal | None = Field(default=None, ge=0)
    personal_upi_amount: Decimal | None = Field(default=None, ge=0)
    cash_expenses_paid: Decimal | None = Field(default=None, ge=0)
    cash_expenses_reason: str | None = Field(default=None, max_length=300)
    cash_handed_over: Decimal | None = Field(default=None, ge=0)
    counted_cash: Decimal | None = Field(default=None, ge=0)


class StaffHandoverSubmitRequest(BaseModel):
    amount: Decimal = Field(..., ge=0)
    shift_label: str = Field(default="ALL_DAY", max_length=20)
    cash_expenses_paid: Decimal | None = Field(default=None, ge=0)
    cash_expenses_reason: str | None = Field(default=None, max_length=300)
    personal_upi_amount: Decimal | None = Field(default=None, ge=0)


class StaffConfirmReceiptRequest(BaseModel):
    counted_cash: Decimal = Field(..., ge=0)
    manager_review_note: str | None = Field(default=None, max_length=500)


class StaffReviewRequest(BaseModel):
    note: str = Field(..., min_length=1, max_length=500)


class StaffAcknowledgeRequest(BaseModel):
    note: str | None = Field(default=None, max_length=300)


class StaffConfirmShortageDeductionRequest(BaseModel):
    confirm: bool = Field(..., description="Must be true to confirm separate salary deduction")
    amount: Decimal | None = Field(default=None, gt=0)
    remarks: str | None = Field(default=None, max_length=300)


class StaffDailyReversalRequest(BaseModel):
    reason: str = Field(..., min_length=2, max_length=300)
    personal_upi_amount: Decimal | None = Field(default=None, ge=0)
    cash_expenses_paid: Decimal | None = Field(default=None, ge=0)
    cash_expenses_reason: str | None = Field(default=None, max_length=300)
    cash_handed_over: Decimal | None = Field(default=None, ge=0)
    counted_cash: Decimal | None = Field(default=None, ge=0)


class StaffDailySummaryRow(BaseModel):
    employee_uuid: str
    full_name: str
    role: str
    is_active: bool
    left_date: date | None = None
    upi_account_uuid: str | None = None
    upi_account_name: str | None = None
    cash_collected: Decimal
    upi_station: Decimal
    card_received: Decimal
    sale_amount: Decimal | None = None
    personal_upi_amount: Decimal
    credit_slips_count: int
    credit_slips_amount: Decimal
    cash_expenses_paid: Decimal
    cash_handed_over: Decimal
    expected_cash: Decimal
    counted_cash: Decimal | None = None
    difference: Decimal | None = None
    outstanding_balance: Decimal = Decimal("0.00")


class StaffDailySummaryResponse(BaseModel):
    record_date: date
    is_day_locked: bool
    total_cash_collected: Decimal
    total_upi_station: Decimal
    total_expected_cash: Decimal
    total_counted_cash: Decimal
    whatsapp_text: str
    rows: list[StaffDailySummaryRow]


class StaffMonthlyHistoryResponse(BaseModel):
    employee_uuid: str
    employee_name: str
    month: str
    rows: list[StaffDailyRecordResponse]
