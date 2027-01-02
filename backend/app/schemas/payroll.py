from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

PayrollStatus = Literal[
    "SALARY_NOT_SET",
    "UNPAID",
    "PART_PAID",
    "PAID",
    "NEEDS_REVIEW",
]

AdjustmentKind = Literal["ADDITION", "DEDUCTION"]
ReasonCode = Literal[
    "BONUS",
    "OTHER_ADDITION",
    "ADVANCE_RECOVERY",
    "SHORTAGE",
    "ABSENCE",
    "FINE",
    "OTHER",
]


class BulkSalaryItem(BaseModel):
    employee_uuid: str
    base_salary: Decimal = Field(..., ge=0)
    commission_rate_per_liter: Decimal = Field(default=Decimal("0.0000"), ge=0)
    effective_from: date
    note: str | None = Field(default=None, max_length=300)


class BulkSalaryRequest(BaseModel):
    items: list[BulkSalaryItem] = Field(..., min_length=1, max_length=200)


class SalaryHistoryCreate(BaseModel):
    effective_from: date
    base_salary: Decimal = Field(..., ge=0)
    commission_rate_per_liter: Decimal = Field(default=Decimal("0.0000"), ge=0)
    note: str | None = Field(default=None, max_length=300)


class SalaryHistoryResponse(BaseModel):
    uuid: str
    effective_from: date
    base_salary: Decimal
    commission_rate_per_liter: Decimal
    note: str | None = None
    created_by_name: str | None = None
    created_at: datetime


class PayrollAdjustmentCreate(BaseModel):
    billing_month: str = Field(..., pattern=r"^\d{4}-\d{2}$")
    adjustment_date: date
    kind: AdjustmentKind
    reason_code: ReasonCode
    amount: Decimal = Field(..., gt=0)
    note: str = Field(..., min_length=2, max_length=300)
    confirm_absence_not_counted: bool = False


class PayrollAdjustmentResponse(BaseModel):
    uuid: str
    billing_month: str
    adjustment_date: date
    kind: str
    reason_code: str
    amount: Decimal
    note: str
    legal_flag: str | None = None
    created_by_name: str | None = None
    is_reversal: bool = False
    created_at: datetime


class SalaryPaymentItemResponse(BaseModel):
    uuid: str
    amount: Decimal
    payment_date: date
    payment_mode: str
    reference_number: str | None = None
    remarks: str | None = None
    advance_recovered_in_this_payment: Decimal = Decimal("0.00")
    is_reversal: bool = False
    reverses_payment_uuid: str | None = None
    reversal_reason: str | None = None
    created_by_name: str | None = None
    created_at: datetime


class SafePayrollPayRequest(BaseModel):
    billing_month: str = Field(..., pattern=r"^\d{4}-\d{2}$")
    amount: Decimal = Field(..., gt=0)
    payment_date: date | None = None
    payment_mode: Literal["CASH", "UPI", "BANK"] = "CASH"
    bank_account_uuid: UUID | None = None
    reference_number: str | None = Field(default=None, max_length=100)
    remarks: str | None = Field(default=None, max_length=300)
    idempotency_key: str | None = Field(default=None, max_length=100)


class SafePayrollPayResult(BaseModel):
    employee_uuid: str
    full_name: str
    billing_month: str
    ok: bool = True
    replayed: bool = False
    error: str | None = None
    payment_uuid: str | None = None
    slip_uuid: str | None = None
    amount_paid: Decimal = Decimal("0.00")
    advance_recovered: Decimal = Decimal("0.00")
    shortage_recovered: Decimal = Decimal("0.00")
    net_payable: Decimal = Decimal("0.00")
    paid_amount: Decimal = Decimal("0.00")
    remaining_amount: Decimal = Decimal("0.00")
    status: str | None = None


class BatchSafePayItem(BaseModel):
    employee_uuid: str
    amount: Decimal = Field(..., gt=0)
    idempotency_key: str | None = Field(default=None, max_length=100)


class BatchSafePayRequest(BaseModel):
    billing_month: str = Field(..., pattern=r"^\d{4}-\d{2}$")
    payment_date: date | None = None
    payment_mode: Literal["CASH", "UPI", "BANK"] = "CASH"
    bank_account_uuid: UUID | None = None
    reference_number: str | None = Field(default=None, max_length=100)
    remarks: str | None = Field(default=None, max_length=300)
    items: list[BatchSafePayItem] = Field(..., min_length=1, max_length=200)


class BatchSafePayResponse(BaseModel):
    billing_month: str
    success_count: int
    failed_count: int
    total_paid: Decimal
    results: list[SafePayrollPayResult]


class ReversePaymentRequest(BaseModel):
    reason: str = Field(..., min_length=3, max_length=300)
    reversal_date: date | None = None


class ResolveNeedsReviewRequest(BaseModel):
    action: Literal["mark_paid", "unlink"]
    note: str | None = Field(default=None, max_length=300)


class PayrollRowResponse(BaseModel):
    employee_uuid: str
    full_name: str
    role: str
    phone: str | None = None
    is_active: bool
    joined_date: date | None = None
    left_date: date | None = None
    slip_uuid: str | None = None
    status: PayrollStatus
    base_salary: Decimal
    commission_rate_per_liter: Decimal
    days_in_month: int
    days_worked: Decimal
    unmarked_days: int
    absent_days_deducted: Decimal
    prorated_base: Decimal
    commission_earned: Decimal
    additions: Decimal
    gross_payable: Decimal
    open_advance_balance: Decimal
    open_shortage_balance: Decimal
    advance_recovery: Decimal
    advance_already_recovered: bool = False
    shortage_deduction: Decimal
    other_deductions: Decimal
    deduction_cap_50: Decimal
    applied_deductions: Decimal
    carried_forward_deduction: Decimal
    net_payable: Decimal
    paid_amount: Decimal
    remaining_amount: Decimal
    due_date: date
    is_due_soon: bool = False
    is_overdue: bool = False
    is_final_settlement: bool = False
    needs_review_reason: str | None = None
    compliance_flags: list[str] = []
    snapshot_locked: bool = False
    payments: list[SalaryPaymentItemResponse] = []


class PayrollMonthResponse(BaseModel):
    billing_month: str
    due_date: date
    is_due_soon: bool
    is_overdue: bool
    total_payable: Decimal
    total_paid: Decimal
    total_remaining: Decimal
    unmarked_staff_count: int
    total_unmarked_days: int
    needs_review_count: int
    rows: list[PayrollRowResponse]


class TimelineEvent(BaseModel):
    event_date: date
    category: Literal["salary", "attendance", "advance", "deduction", "payment", "reversal", "slip"]
    title: str
    detail: str
    amount: Decimal | None = None
    signed_impact: Decimal | None = None
    entered_by: str | None = None
    payment_uuid: str | None = None
    slip_uuid: str | None = None
    legal_flag: str | None = None
