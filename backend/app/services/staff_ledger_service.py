from __future__ import annotations

from datetime import date
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.employee import Employee
from app.models.staff_ledger_entry import StaffLedgerEntry
from app.services.audit_log_service import AuditLogService

DEBIT_TYPES = {"ADVANCE", "LOAN", "SHORTAGE"}


class StaffLedgerService:
    """Single writer for staff_ledger_entries (mirrors LedgerService).

    Every staff balance change flows through ``post()`` so that an employee's
    outstanding balance always equals ``SUM(staff_ledger_entries.signed_amount)``.
    Positive signed_amount = employee owes the pump.
    Negative signed_amount = deducted, repaid, earned commission, or reversed.
    """

    def __init__(self) -> None:
        self.audit_service = AuditLogService()

    def get_balance(self, db: Session, employee_id: int) -> Decimal:
        val = db.scalar(
            select(
                func.coalesce(func.sum(StaffLedgerEntry.signed_amount), Decimal("0.00"))
            ).where(StaffLedgerEntry.employee_id == employee_id)
        )
        return Decimal(str(val or "0.00")).quantize(Decimal("0.01"))

    def get_open_advance_balance(self, db: Session, employee_id: int) -> Decimal:
        """Open advance/loan owed AFTER repayments & payroll advance recoveries."""
        val = db.scalar(
            select(
                func.coalesce(func.sum(StaffLedgerEntry.signed_amount), Decimal("0.00"))
            ).where(
                StaffLedgerEntry.employee_id == employee_id,
                StaffLedgerEntry.entry_type.in_(
                    {"ADVANCE", "LOAN", "REPAYMENT", "SALARY_PAYMENT"}
                ),
            )
        )
        return max(Decimal("0.00"), Decimal(str(val or "0.00")).quantize(Decimal("0.01")))

    def get_open_shortage_balance(self, db: Session, employee_id: int) -> Decimal:
        """Open shift shortage owed AFTER reversals & payroll shortage recoveries."""
        val = db.scalar(
            select(
                func.coalesce(func.sum(StaffLedgerEntry.signed_amount), Decimal("0.00"))
            ).where(
                StaffLedgerEntry.employee_id == employee_id,
                StaffLedgerEntry.entry_type.in_(
                    {"SHORTAGE", "SHORTAGE_REVERSAL", "SHORTAGE_RECOVERY"}
                ),
            )
        )
        return max(Decimal("0.00"), Decimal(str(val or "0.00")).quantize(Decimal("0.01")))

    def get_pending_breakdown(self, db: Session, employee_id: int) -> dict[str, Decimal]:
        advances = self.get_open_advance_balance(db, employee_id)
        shortages = self.get_open_shortage_balance(db, employee_id)
        total = self.get_balance(db, employee_id)
        return {
            "advances_and_loans": advances,
            "unsettled_shortage": shortages,
            "outstanding_balance": total,
        }

    def post(
        self,
        db: Session,
        employee: Employee,
        entry_type: str,
        amount: Decimal,
        *,
        entry_date: date,
        remarks: str | None = None,
        reference_type: str | None = None,
        reference_id: int | None = None,
        payment_mode: str | None = None,
        reference_number: str | None = None,
        is_reversal: bool = False,
        reverses_entry_id: int | None = None,
        reversal_reason: str | None = None,
        actor_id: int | None = None,
        commit: bool = True,
    ) -> StaffLedgerEntry:
        amt = Decimal(str(amount)).quantize(Decimal("0.01"))
        if amt <= Decimal("0.00"):
            raise ValueError("Staff ledger entry amount must be greater than zero.")

        signed = amt if entry_type in DEBIT_TYPES else -amt
        if is_reversal:
            signed = -signed

        entry = StaffLedgerEntry(
            employee_id=employee.id,
            entry_date=entry_date,
            entry_type=entry_type,
            amount=amt,
            signed_amount=signed,
            remarks=remarks,
            reference_type=reference_type,
            reference_id=reference_id,
            payment_mode=payment_mode,
            reference_number=reference_number,
            created_by_user_id=actor_id,
            is_reversal=is_reversal,
            reverses_entry_id=reverses_entry_id,
            reversal_reason=reversal_reason,
            pump_id=employee.pump_id,
        )
        db.add(entry)
        if commit:
            db.commit()
            db.refresh(entry)
        else:
            db.flush()

        self.audit_service.log_action(
            db,
            action=f"Staff Ledger {entry_type}" + (" (Reversal)" if is_reversal else ""),
            target_table="staff_ledger_entries",
            target_id=str(entry.id),
            actor_id=actor_id,
            new_values={
                "employee_uuid": str(employee.uuid),
                "employee_name": employee.full_name,
                "entry_type": entry_type,
                "amount": str(amt),
                "signed_amount": str(signed),
                "payment_mode": payment_mode,
                "reference_number": reference_number,
                "reference_type": reference_type,
                "reference_id": reference_id,
                "is_reversal": is_reversal,
                "reverses_entry_id": reverses_entry_id,
                "reversal_reason": reversal_reason,
                "remarks": remarks,
            },
            commit=commit,
        )
        return entry
