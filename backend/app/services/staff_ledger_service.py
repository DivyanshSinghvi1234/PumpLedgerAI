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

    def get_pending_breakdown(self, db: Session, employee_id: int) -> dict[str, Decimal]:
        entries = list(
            db.scalars(
                select(StaffLedgerEntry).where(
                    StaffLedgerEntry.employee_id == employee_id
                )
            ).all()
        )
        advances = sum(
            (Decimal(str(e.signed_amount)) for e in entries if e.entry_type in {"ADVANCE", "LOAN"}),
            Decimal("0.00"),
        )
        shortages = sum(
            (Decimal(str(e.signed_amount)) for e in entries if e.entry_type in {"SHORTAGE", "SHORTAGE_REVERSAL"}),
            Decimal("0.00"),
        )
        total = sum(
            (Decimal(str(e.signed_amount)) for e in entries),
            Decimal("0.00"),
        )
        return {
            "advances_and_loans": advances.quantize(Decimal("0.01")),
            "unsettled_shortage": shortages.quantize(Decimal("0.01")),
            "outstanding_balance": total.quantize(Decimal("0.01")),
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
        actor_id: int | None = None,
        commit: bool = True,
    ) -> StaffLedgerEntry:
        amt = Decimal(str(amount)).quantize(Decimal("0.01"))
        if amt <= Decimal("0.00"):
            raise ValueError("Staff ledger entry amount must be greater than zero.")

        signed = amt if entry_type in DEBIT_TYPES else -amt

        entry = StaffLedgerEntry(
            employee_id=employee.id,
            entry_date=entry_date,
            entry_type=entry_type,
            amount=amt,
            signed_amount=signed,
            remarks=remarks,
            reference_type=reference_type,
            reference_id=reference_id,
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
            action=f"Staff Ledger {entry_type}",
            target_table="staff_ledger_entries",
            target_id=str(entry.id),
            actor_id=actor_id,
            new_values={
                "employee_uuid": str(employee.uuid),
                "employee_name": employee.full_name,
                "entry_type": entry_type,
                "amount": str(amt),
                "signed_amount": str(signed),
                "reference_type": reference_type,
                "reference_id": reference_id,
                "remarks": remarks,
            },
        )
        return entry
