from __future__ import annotations

import calendar
import csv
import io
from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.enums import IncomeKind, PaymentMode, UserRole
from app.models.day_closing import DayClosing
from app.models.employee import Employee
from app.models.income import Income
from app.models.payment import Payment
from app.models.staff_daily_record import StaffDailyRecord
from app.models.user import User
from app.models.voucher import Voucher
from app.schemas.staff_daily import (
    StaffAcknowledgeRequest,
    StaffConfirmReceiptRequest,
    StaffConfirmShortageDeductionRequest,
    StaffDailyRecordResponse,
    StaffDailyRecordUpsertRequest,
    StaffDailyReversalRequest,
    StaffDailySummaryResponse,
    StaffDailySummaryRow,
    StaffHandoverSubmitRequest,
    StaffMonthlyHistoryResponse,
    StaffReviewRequest,
)
from app.services.audit_log_service import AuditLogService
from app.services.staff_ledger_service import StaffLedgerService


class DayLockedConflictError(Exception):
    """Raised when attempting to mutate a staff daily record on a locked business day."""


def _q2(val: Decimal | float | int | None) -> Decimal:
    return Decimal(str(val or "0.00")).quantize(Decimal("0.01"))


def _month_bounds(month_str: str) -> tuple[date, date]:
    year_s, month_s = month_str.split("-")
    year, month = int(year_s), int(month_s)
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, 1), date(year, month, last_day)


def _pdf_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _build_simple_pdf(title: str, lines: list[str]) -> bytes:
    """Minimal stdlib-only PDF 1.4 text writer (no extra dependencies).

    ponytail: basic Helvetica text layout without tables/fonts/Devanagari glyphs.
    Ceiling: 50 lines per page, ASCII-safe. Upgrade path: swap to reportlab or
    weasyprint if styled letterhead/Indic scripts are needed later.
    """
    per_page = 48
    pages_lines = [lines[i : i + per_page] for i in range(0, max(1, len(lines)), per_page)]

    objects: list[bytes] = []

    def add_obj(body: bytes) -> int:
        objects.append(body)
        return len(objects)

    catalog_id = add_obj(b"")  # placeholder
    pages_id = add_obj(b"")  # placeholder
    font_id = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    bold_font_id = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>")

    page_ids: list[int] = []
    for page_idx, chunk in enumerate(pages_lines):
        stream_parts = ["BT", "/F2 13 Tf", "40 800 Td", f"({_pdf_escape(title)}) Tj"]
        if len(pages_lines) > 1:
            stream_parts.append("/F1 9 Tf")
            stream_parts.append("440 0 Td")
            stream_parts.append(f"(Page {page_idx + 1}/{len(pages_lines)}) Tj")
            stream_parts.append("-440 0 Td")
        stream_parts.append("/F1 9 Tf")
        stream_parts.append("0 -20 Td")
        for line in chunk:
            safe = line.encode("ascii", "replace").decode("ascii")
            stream_parts.append(f"({_pdf_escape(safe)}) Tj")
            stream_parts.append("0 -14 Td")
        stream_parts.append("ET")
        stream_bytes = "\n".join(stream_parts).encode("latin-1")
        content_id = add_obj(
            f"<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii")
            + stream_bytes
            + b"\nendstream"
        )
        page_id = add_obj(
            (
                f"<< /Type /Page /Parent {pages_id} 0 R /MediaBox [0 0 595 842] "
                f"/Resources << /Font << /F1 {font_id} 0 R /F2 {bold_font_id} 0 R >> >> "
                f"/Contents {content_id} 0 R >>"
            ).encode("ascii")
        )
        page_ids.append(page_id)

    kids = " ".join(f"{pid} 0 R" for pid in page_ids)
    objects[pages_id - 1] = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>".encode("ascii")
    objects[catalog_id - 1] = f"<< /Type /Catalog /Pages {pages_id} 0 R >>".encode("ascii")

    out = io.BytesIO()
    out.write(b"%PDF-1.4\n")
    offsets: list[int] = [0]
    for idx, obj in enumerate(objects, start=1):
        offsets.append(out.tell())
        out.write(f"{idx} 0 obj\n".encode("ascii"))
        out.write(obj)
        out.write(b"\nendobj\n")
    xref_pos = out.tell()
    out.write(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
    out.write(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        out.write(f"{off:010d} 00000 n \n".encode("ascii"))
    out.write(
        (
            f"trailer\n<< /Size {len(objects) + 1} /Root {catalog_id} 0 R >>\n"
            f"startxref\n{xref_pos}\n%%EOF\n"
        ).encode("ascii")
    )
    return out.getvalue()


class StaffDailyRecordService:
    """Computes auto items (1, 2, 3, 5) from slips/payments/incomes and stores
    typed items (4, 6, 7, 9), lock snapshots, and reversing correction entries."""

    def __init__(self) -> None:
        self.audit_service = AuditLogService()
        self.staff_ledger_service = StaffLedgerService()

    def ensure_can_access_employee(self, current_user: User, employee: Employee) -> None:
        """MANAGER/ADMIN see all in pump; attendant (OPERATOR) sees ONLY self."""
        if current_user.role in (UserRole.ADMIN, UserRole.MANAGER):
            return
        if employee.user_id is None or employee.user_id != current_user.id:
            raise PermissionError("You can only view your own staff record.")

    def is_day_locked(self, db: Session, record_date: date) -> bool:
        row = db.scalar(
            select(DayClosing.id).where(
                DayClosing.closing_date == record_date,
                DayClosing.status == "LOCKED",
            ).limit(1)
        )
        return row is not None

    def compute_auto_totals(
        self,
        db: Session,
        employee_id: int,
        record_date: date,
    ) -> dict[str, Decimal | int]:
        """Auto fields 1, 2, 3, 5 — always derived from live pump-scoped rows."""
        cash_collected = Decimal("0.00")
        upi_station = Decimal("0.00")
        card_received = Decimal("0.00")
        credit_count = 0
        credit_amount = Decimal("0.00")

        vouchers = db.scalars(
            select(Voucher).where(
                Voucher.employee_id == employee_id,
                Voucher.invoice_date == record_date,
                Voucher.is_active.is_(True),
            )
        ).all()
        for v in vouchers:
            mode = v.payment_mode
            if mode == PaymentMode.CASH:
                cash_collected += _q2(v.total_amount)
            elif mode == PaymentMode.UPI:
                upi_station += _q2(v.total_amount)
            elif mode in (PaymentMode.CARD, PaymentMode.BPCL):
                card_received += _q2(v.total_amount)
            elif mode == PaymentMode.CREDIT:
                credit_count += 1
                credit_amount += _q2(v.total_amount)
            elif mode == PaymentMode.SPLIT:
                cash_collected += _q2(v.cash_amount)
                upi_station += _q2(v.upi_amount)
                card_received += _q2(v.card_amount)
                if _q2(v.credit_amount) > Decimal("0.00"):
                    credit_count += 1
                    credit_amount += _q2(v.credit_amount)

        payments = db.scalars(
            select(Payment).where(
                Payment.employee_id == employee_id,
                Payment.payment_date == record_date,
                Payment.is_active.is_(True),
            )
        ).all()
        for p in payments:
            mode = p.payment_mode
            if mode == PaymentMode.CASH:
                cash_collected += _q2(p.amount)
            elif mode == PaymentMode.UPI:
                upi_station += _q2(p.amount)
            elif mode in (PaymentMode.CARD, PaymentMode.BPCL):
                card_received += _q2(p.amount)
            elif mode == PaymentMode.SPLIT:
                # ponytail: Payment SPLIT stores cash_amount + bank_amount only (no UPI vs Card split).
                cash_collected += _q2(p.cash_amount)
                upi_station += _q2(p.bank_amount)

        incomes = db.scalars(
            select(Income).where(
                Income.employee_id == employee_id,
                Income.income_date == record_date,
                Income.kind == IncomeKind.INCOME,
                Income.is_active.is_(True),
            )
        ).all()
        for inc in incomes:
            if inc.payment_mode == PaymentMode.CASH:
                cash_collected += _q2(inc.amount)
            elif inc.payment_mode == PaymentMode.UPI:
                upi_station += _q2(inc.amount)
            elif inc.payment_mode in (PaymentMode.CARD, PaymentMode.BPCL):
                card_received += _q2(inc.amount)

        return {
            "cash_collected": _q2(cash_collected),
            "upi_station": _q2(upi_station),
            "card_received": _q2(card_received),
            "credit_slips_count": credit_count,
            "credit_slips_amount": _q2(credit_amount),
        }

    def _latest_record(
        self,
        db: Session,
        employee_id: int,
        record_date: date,
        shift_label: str = "ALL_DAY",
    ) -> StaffDailyRecord | None:
        return db.scalar(
            select(StaffDailyRecord)
            .where(
                StaffDailyRecord.employee_id == employee_id,
                StaffDailyRecord.record_date == record_date,
                StaffDailyRecord.shift_label == shift_label,
            )
            .order_by(StaffDailyRecord.id.desc())
            .limit(1)
        )

    def _serialize(
        self,
        db: Session,
        employee: Employee,
        record_date: date,
        record: StaffDailyRecord | None,
        *,
        is_locked: bool | None = None,
    ) -> StaffDailyRecordResponse:
        locked = self.is_day_locked(db, record_date) if is_locked is None else is_locked
        if record is not None and record.is_locked_snapshot and record.snap_cash_collected is not None:
            cash_collected = _q2(record.snap_cash_collected)
            upi_station = _q2(record.snap_upi_station)
            card_received = _q2(record.snap_card)
            credit_count = int(record.snap_credit_count or 0)
            credit_amount = _q2(record.snap_credit_amount)
        else:
            auto = self.compute_auto_totals(db, employee.id, record_date)
            cash_collected = auto["cash_collected"]  # type: ignore[assignment]
            upi_station = auto["upi_station"]  # type: ignore[assignment]
            card_received = auto["card_received"]  # type: ignore[assignment]
            credit_count = int(auto["credit_slips_count"])
            credit_amount = auto["credit_slips_amount"]  # type: ignore[assignment]

        personal_upi = _q2(record.personal_upi_amount) if record else Decimal("0.00")
        expenses_paid = _q2(record.cash_expenses_paid) if record else Decimal("0.00")
        handed_over = _q2(record.cash_handed_over) if record else Decimal("0.00")
        expected_cash = _q2(cash_collected - expenses_paid - handed_over)
        counted_cash = _q2(record.counted_cash) if (record and record.counted_cash is not None) else None
        diff = _q2(counted_cash - expected_cash) if counted_cash is not None else None

        reverses_uuid = None
        if record and record.reverses_record_id:
            orig = db.get(StaffDailyRecord, record.reverses_record_id)
            if orig is not None:
                reverses_uuid = str(orig.uuid)

        received_name = record.received_by_user.full_name if (record and record.received_by_user) else None
        reviewed_name = record.reviewed_by_user.full_name if (record and record.reviewed_by_user) else None

        return StaffDailyRecordResponse(
            record_uuid=str(record.uuid) if record else None,
            employee_uuid=str(employee.uuid),
            employee_name=employee.full_name,
            employee_role=employee.role,
            is_active=employee.is_active,
            left_date=employee.left_date,
            record_date=record_date,
            shift_label=record.shift_label if record else "ALL_DAY",
            is_day_locked=locked,
            is_locked_snapshot=bool(record and record.is_locked_snapshot),
            cash_collected=cash_collected,
            upi_station=upi_station,
            card_received=card_received,
            credit_slips_count=credit_count,
            credit_slips_amount=credit_amount,
            sale_amount=_q2(record.sale_amount) if (record and record.sale_amount is not None) else None,
            personal_upi_amount=personal_upi,
            cash_expenses_paid=expenses_paid,
            cash_expenses_reason=record.cash_expenses_reason if record else None,
            cash_handed_over=handed_over,
            handed_over_at=record.handed_over_at if record else None,
            received_by_name=received_name,
            counted_cash=counted_cash,
            expected_cash=expected_cash,
            difference=diff,
            manager_review_note=record.manager_review_note if record else None,
            reviewed_by_name=reviewed_name,
            reviewed_at=record.reviewed_at if record else None,
            staff_acknowledged_at=record.staff_acknowledged_at if record else None,
            staff_ack_note=record.staff_ack_note if record else None,
            shortage_deduction_posted=bool(record and record.shortage_ledger_entry_id is not None),
            shortage_ledger_entry_id=record.shortage_ledger_entry_id if record else None,
            is_reversal=bool(record and record.is_reversal),
            reverses_record_uuid=reverses_uuid,
            reversal_reason=record.reversal_reason if record else None,
        )

    def get_for_date(
        self,
        db: Session,
        employee: Employee,
        record_date: date,
        shift_label: str = "ALL_DAY",
    ) -> StaffDailyRecordResponse:
        rec = self._latest_record(db, employee.id, record_date, shift_label)
        return self._serialize(db, employee, record_date, rec)

    def upsert(
        self,
        db: Session,
        employee: Employee,
        record_date: date,
        data: StaffDailyRecordUpsertRequest,
        actor_id: int | None = None,
    ) -> StaffDailyRecordResponse:
        if self.is_day_locked(db, record_date):
            raise DayLockedConflictError(
                f"{record_date.isoformat()} is locked. Create a reversing entry with a reason instead."
            )

        rec = self._latest_record(db, employee.id, record_date, data.shift_label)
        if rec is None or rec.is_reversal:
            rec = StaffDailyRecord(
                employee_id=employee.id,
                record_date=record_date,
                shift_label=data.shift_label,
                pump_id=employee.pump_id,
                created_by_user_id=actor_id,
            )
            db.add(rec)

        if "sale_amount" in data.model_fields_set:
            rec.sale_amount = _q2(data.sale_amount) if data.sale_amount is not None else None
        if data.personal_upi_amount is not None:
            rec.personal_upi_amount = _q2(data.personal_upi_amount)
        if data.cash_expenses_paid is not None:
            rec.cash_expenses_paid = _q2(data.cash_expenses_paid)
        if "cash_expenses_reason" in data.model_fields_set:
            rec.cash_expenses_reason = (data.cash_expenses_reason or "").strip() or None
        if data.cash_handed_over is not None:
            rec.cash_handed_over = _q2(data.cash_handed_over)
            rec.handed_over_at = datetime.now(timezone.utc)
            if actor_id is not None:
                rec.received_by_user_id = actor_id
        if data.counted_cash is not None:
            rec.counted_cash = _q2(data.counted_cash)

        db.commit()
        db.refresh(rec)

        self.audit_service.log_action(
            db,
            action="Updated Staff Daily Record",
            target_table="staff_daily_records",
            target_id=str(rec.id),
            actor_id=actor_id,
            new_values={
                "employee_uuid": str(employee.uuid),
                "record_date": record_date.isoformat(),
                "personal_upi_amount": str(rec.personal_upi_amount),
                "cash_expenses_paid": str(rec.cash_expenses_paid),
                "cash_handed_over": str(rec.cash_handed_over),
                "counted_cash": str(rec.counted_cash) if rec.counted_cash is not None else None,
            },
        )
        return self._serialize(db, employee, record_date, rec)

    def submit_handover(
        self,
        db: Session,
        employee: Employee,
        record_date: date,
        data: StaffHandoverSubmitRequest,
        actor_id: int | None = None,
    ) -> StaffDailyRecordResponse:
        """Attendant presses 'Hand over cash' — records amount & time for manager receipt."""
        if self.is_day_locked(db, record_date):
            raise DayLockedConflictError(f"{record_date.isoformat()} is locked.")

        rec = self._latest_record(db, employee.id, record_date, data.shift_label)
        if rec is None:
            rec = StaffDailyRecord(
                employee_id=employee.id,
                record_date=record_date,
                shift_label=data.shift_label,
                pump_id=employee.pump_id,
                created_by_user_id=actor_id,
            )
            db.add(rec)

        rec.cash_handed_over = _q2(data.amount)
        rec.handed_over_at = datetime.now(timezone.utc)
        if data.cash_expenses_paid is not None:
            rec.cash_expenses_paid = _q2(data.cash_expenses_paid)
        if data.cash_expenses_reason is not None:
            rec.cash_expenses_reason = data.cash_expenses_reason.strip() or None
        if "sale_amount" in data.model_fields_set:
            rec.sale_amount = _q2(data.sale_amount) if data.sale_amount is not None else None
        if data.personal_upi_amount is not None:
            rec.personal_upi_amount = _q2(data.personal_upi_amount)

        db.commit()
        db.refresh(rec)
        return self._serialize(db, employee, record_date, rec)

    def confirm_receipt(
        self,
        db: Session,
        record: StaffDailyRecord,
        data: StaffConfirmReceiptRequest,
        actor_id: int,
    ) -> StaffDailyRecordResponse:
        """Manager confirms cash receipt with counted amount. Never auto-assigns shortage."""
        if self.is_day_locked(db, record.record_date):
            raise DayLockedConflictError(f"{record.record_date.isoformat()} is locked.")
        record.counted_cash = _q2(data.counted_cash)
        record.received_by_user_id = actor_id
        record.reviewed_by_user_id = actor_id
        record.reviewed_at = datetime.now(timezone.utc)
        if data.manager_review_note is not None:
            record.manager_review_note = data.manager_review_note.strip() or None
        db.commit()
        db.refresh(record)

        self.audit_service.log_action(
            db,
            action="Confirmed Staff Cash Receipt",
            target_table="staff_daily_records",
            target_id=str(record.id),
            actor_id=actor_id,
            new_values={
                "counted_cash": str(record.counted_cash),
                "cash_handed_over": str(record.cash_handed_over),
                "note": record.manager_review_note,
            },
        )
        return self._serialize(db, record.employee, record.record_date, record)

    def add_review(
        self,
        db: Session,
        record: StaffDailyRecord,
        data: StaffReviewRequest,
        actor_id: int,
    ) -> StaffDailyRecordResponse:
        record.manager_review_note = data.note.strip()
        record.reviewed_by_user_id = actor_id
        record.reviewed_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(record)
        self.audit_service.log_action(
            db,
            action="Reviewed Staff Daily Difference",
            target_table="staff_daily_records",
            target_id=str(record.id),
            actor_id=actor_id,
            new_values={"manager_review_note": record.manager_review_note},
        )
        return self._serialize(db, record.employee, record.record_date, record)

    def acknowledge(
        self,
        db: Session,
        record: StaffDailyRecord,
        data: StaffAcknowledgeRequest,
        actor_id: int,
    ) -> StaffDailyRecordResponse:
        record.staff_acknowledged_at = datetime.now(timezone.utc)
        record.staff_ack_note = (data.note or "").strip() or None
        db.commit()
        db.refresh(record)
        self.audit_service.log_action(
            db,
            action="Staff Acknowledged Daily Record",
            target_table="staff_daily_records",
            target_id=str(record.id),
            actor_id=actor_id,
            new_values={"staff_ack_note": record.staff_ack_note},
        )
        return self._serialize(db, record.employee, record.record_date, record)

    def confirm_shortage_deduction(
        self,
        db: Session,
        record: StaffDailyRecord,
        data: StaffConfirmShortageDeductionRequest,
        actor_id: int,
    ) -> StaffDailyRecordResponse:
        """Separate explicit manager confirmation before posting SHORTAGE to staff_ledger_entries."""
        if not data.confirm:
            raise ValueError("Explicit confirmation (confirm=true) is required to deduct a shortage.")
        if record.shortage_ledger_entry_id is not None:
            raise ValueError("Shortage deduction has already been posted for this record.")

        view = self._serialize(db, record.employee, record.record_date, record)
        if data.amount is not None:
            amt = _q2(data.amount)
        elif view.difference is not None and view.difference < Decimal("0.00"):
            amt = abs(view.difference)
        else:
            raise ValueError("No shortage found on this record to deduct.")

        entry = self.staff_ledger_service.post(
            db,
            record.employee,
            "SHORTAGE",
            amt,
            entry_date=record.record_date,
            remarks=data.remarks or f"Confirmed shortage for {record.record_date.isoformat()}",
            reference_type="STAFF_DAILY_RECORD",
            reference_id=record.id,
            actor_id=actor_id,
            commit=False,
        )
        record.shortage_ledger_entry_id = entry.id
        db.commit()
        db.refresh(record)
        return self._serialize(db, record.employee, record.record_date, record)

    def reverse_record(
        self,
        db: Session,
        original: StaffDailyRecord,
        data: StaffDailyReversalRequest,
        actor_id: int,
    ) -> StaffDailyRecordResponse:
        """Immutable locked-day correction: creates a new reversing row keeping history visible."""
        reason = data.reason.strip()
        if not reason:
            raise ValueError("A reason is required for a reversing entry.")

        rev = StaffDailyRecord(
            employee_id=original.employee_id,
            record_date=original.record_date,
            shift_label=original.shift_label,
            pump_id=original.pump_id,
            personal_upi_amount=(
                _q2(data.personal_upi_amount)
                if data.personal_upi_amount is not None
                else original.personal_upi_amount
            ),
            cash_expenses_paid=(
                _q2(data.cash_expenses_paid)
                if data.cash_expenses_paid is not None
                else original.cash_expenses_paid
            ),
            cash_expenses_reason=(
                data.cash_expenses_reason.strip() or None
                if data.cash_expenses_reason is not None
                else original.cash_expenses_reason
            ),
            cash_handed_over=(
                _q2(data.cash_handed_over)
                if data.cash_handed_over is not None
                else original.cash_handed_over
            ),
            handed_over_at=original.handed_over_at,
            received_by_user_id=actor_id,
            counted_cash=(
                _q2(data.counted_cash)
                if data.counted_cash is not None
                else original.counted_cash
            ),
            is_locked_snapshot=original.is_locked_snapshot,
            snap_cash_collected=original.snap_cash_collected,
            snap_upi_station=original.snap_upi_station,
            snap_card=original.snap_card,
            snap_credit_count=original.snap_credit_count,
            snap_credit_amount=original.snap_credit_amount,
            is_reversal=True,
            reverses_record_id=original.id,
            reversal_reason=reason,
            created_by_user_id=actor_id,
        )
        # Recompute snapshot expected/difference against original frozen auto numbers
        if rev.is_locked_snapshot and rev.snap_cash_collected is not None:
            exp = _q2(rev.snap_cash_collected - rev.cash_expenses_paid - rev.cash_handed_over)
            rev.snap_expected_cash = exp
            rev.snap_difference = (
                _q2(rev.counted_cash - exp) if rev.counted_cash is not None else None
            )

        db.add(rev)
        db.commit()
        db.refresh(rev)

        self.audit_service.log_action(
            db,
            action="Reversed Staff Daily Record",
            target_table="staff_daily_records",
            target_id=str(rev.id),
            actor_id=actor_id,
            new_values={
                "reverses_record_id": original.id,
                "reason": reason,
                "record_date": original.record_date.isoformat(),
                "cash_expenses_paid": str(rev.cash_expenses_paid),
                "cash_handed_over": str(rev.cash_handed_over),
                "counted_cash": str(rev.counted_cash) if rev.counted_cash is not None else None,
            },
        )
        return self._serialize(db, original.employee, original.record_date, rev)

    def snapshot_and_lock_date(self, db: Session, closing_date: date) -> None:
        """Freeze auto numbers for every active staff member (and any staff with a row) on closing_date."""
        employees = list(db.scalars(select(Employee)).all())
        for emp in employees:
            rec = self._latest_record(db, emp.id, closing_date)
            if not emp.is_active and rec is None:
                continue
            auto = self.compute_auto_totals(db, emp.id, closing_date)
            has_activity = (
                auto["cash_collected"] > Decimal("0.00")  # type: ignore[operator]
                or auto["upi_station"] > Decimal("0.00")  # type: ignore[operator]
                or auto["card_received"] > Decimal("0.00")  # type: ignore[operator]
                or int(auto["credit_slips_count"]) > 0
                or rec is not None
            )
            if not has_activity:
                continue
            if rec is None:
                rec = StaffDailyRecord(
                    employee_id=emp.id,
                    record_date=closing_date,
                    shift_label="ALL_DAY",
                    pump_id=emp.pump_id,
                )
                db.add(rec)
            rec.is_locked_snapshot = True
            rec.snap_cash_collected = auto["cash_collected"]  # type: ignore[assignment]
            rec.snap_upi_station = auto["upi_station"]  # type: ignore[assignment]
            rec.snap_card = auto["card_received"]  # type: ignore[assignment]
            rec.snap_credit_count = int(auto["credit_slips_count"])
            rec.snap_credit_amount = auto["credit_slips_amount"]  # type: ignore[assignment]
            exp = _q2(rec.snap_cash_collected - rec.cash_expenses_paid - rec.cash_handed_over)
            rec.snap_expected_cash = exp
            rec.snap_difference = (
                _q2(rec.counted_cash - exp) if rec.counted_cash is not None else None
            )
        db.flush()

    def get_monthly_history(
        self,
        db: Session,
        employee: Employee,
        month_str: str,
    ) -> StaffMonthlyHistoryResponse:
        start, end = _month_bounds(month_str)
        records = list(
            db.scalars(
                select(StaffDailyRecord)
                .where(
                    StaffDailyRecord.employee_id == employee.id,
                    StaffDailyRecord.record_date >= start,
                    StaffDailyRecord.record_date <= end,
                )
                .order_by(StaffDailyRecord.record_date.desc(), StaffDailyRecord.id.desc())
            ).all()
        )
        dates_with_records = {r.record_date for r in records}
        rows: list[StaffDailyRecordResponse] = []
        for rec in records:
            rows.append(self._serialize(db, employee, rec.record_date, rec))

        # Also include dates in this month where the employee had vouchers/payments/incomes with no typed record
        v_dates = set(
            db.scalars(
                select(Voucher.invoice_date).where(
                    Voucher.employee_id == employee.id,
                    Voucher.invoice_date >= start,
                    Voucher.invoice_date <= end,
                    Voucher.is_active.is_(True),
                )
            ).all()
        )
        p_dates = set(
            db.scalars(
                select(Payment.payment_date).where(
                    Payment.employee_id == employee.id,
                    Payment.payment_date >= start,
                    Payment.payment_date <= end,
                    Payment.is_active.is_(True),
                )
            ).all()
        )
        for d in sorted((v_dates | p_dates) - dates_with_records, reverse=True):
            rows.append(self._serialize(db, employee, d, None))

        rows.sort(key=lambda r: (r.record_date, 1 if r.is_reversal else 0), reverse=True)
        return StaffMonthlyHistoryResponse(
            employee_uuid=str(employee.uuid),
            employee_name=employee.full_name,
            month=month_str,
            rows=rows,
        )

    def get_daily_summary(self, db: Session, record_date: date) -> StaffDailySummaryResponse:
        employees = list(
            db.scalars(
                select(Employee).order_by(Employee.is_active.desc(), Employee.full_name.asc())
            ).all()
        )
        locked = self.is_day_locked(db, record_date)
        rows: list[StaffDailySummaryRow] = []
        tot_cash = Decimal("0.00")
        tot_upi = Decimal("0.00")
        tot_exp = Decimal("0.00")
        tot_cnt = Decimal("0.00")

        for emp in employees:
            rec = self._latest_record(db, emp.id, record_date)
            view = self._serialize(db, emp, record_date, rec, is_locked=locked)
            if not emp.is_active and rec is None and view.cash_collected == 0 and view.upi_station == 0 and view.credit_slips_count == 0:
                continue
            bal = self.staff_ledger_service.get_balance(db, emp.id)
            tot_cash += view.cash_collected
            tot_upi += view.upi_station
            tot_exp += view.expected_cash
            if view.counted_cash is not None:
                tot_cnt += view.counted_cash
            rows.append(
                StaffDailySummaryRow(
                    employee_uuid=str(emp.uuid),
                    full_name=emp.full_name,
                    role=emp.role,
                    is_active=emp.is_active,
                    left_date=emp.left_date,
                    upi_account_uuid=str(emp.upi_account.uuid) if emp.upi_account else None,
                    upi_account_name=emp.upi_account.name if emp.upi_account else None,
                    cash_collected=view.cash_collected,
                    upi_station=view.upi_station,
                    card_received=view.card_received,
                    sale_amount=view.sale_amount,
                    personal_upi_amount=view.personal_upi_amount,
                    credit_slips_count=view.credit_slips_count,
                    credit_slips_amount=view.credit_slips_amount,
                    cash_expenses_paid=view.cash_expenses_paid,
                    cash_handed_over=view.cash_handed_over,
                    expected_cash=view.expected_cash,
                    counted_cash=view.counted_cash,
                    difference=view.difference,
                    outstanding_balance=bal,
                )
            )

        wa_lines = [
            f"Staff Cash Summary ({record_date.strftime('%d-%m-%Y')})",
            "---------------------------",
        ]
        for r in rows:
            diff_str = (
                f" | Diff: Rs {r.difference:+.2f}" if r.difference is not None else ""
            )
            counted_str = (
                f"Rs {r.counted_cash:,.2f}" if r.counted_cash is not None else "Pending"
            )
            wa_lines.append(
                f"{r.full_name}: Cash Rs {r.cash_collected:,.2f} | UPI Rs {r.upi_station:,.2f} | "
                f"Exp Rs {r.expected_cash:,.2f} | Counted {counted_str}{diff_str}"
            )
        wa_lines.append(f"Total Cash: Rs {tot_cash:,.2f} | Total UPI: Rs {tot_upi:,.2f}")

        return StaffDailySummaryResponse(
            record_date=record_date,
            is_day_locked=locked,
            total_cash_collected=_q2(tot_cash),
            total_upi_station=_q2(tot_upi),
            total_expected_cash=_q2(tot_exp),
            total_counted_cash=_q2(tot_cnt),
            whatsapp_text="\n".join(wa_lines),
            rows=rows,
        )

    def build_monthly_csv(self, db: Session, employee: Employee, month_str: str) -> tuple[list[str], list[list]]:
        history = self.get_monthly_history(db, employee, month_str)
        header = [
            "Date",
            "Staff",
            "Cash Collected",
            "Station UPI",
            "Card",
            "Personal UPI",
            "Credit Slips Count",
            "Credit Slips Amount",
            "Cash Expenses",
            "Expense Reason",
            "Cash Handed Over",
            "Received By",
            "Expected Cash",
            "Counted Cash",
            "Difference",
            "Locked",
            "Reversal",
            "Reason/Note",
        ]
        rows = [
            [
                r.record_date.isoformat(),
                r.employee_name,
                str(r.cash_collected),
                str(r.upi_station),
                str(r.card_received),
                str(r.personal_upi_amount),
                str(r.credit_slips_count),
                str(r.credit_slips_amount),
                str(r.cash_expenses_paid),
                r.cash_expenses_reason or "",
                str(r.cash_handed_over),
                r.received_by_name or "",
                str(r.expected_cash),
                str(r.counted_cash) if r.counted_cash is not None else "",
                str(r.difference) if r.difference is not None else "",
                "YES" if r.is_day_locked else "NO",
                "YES" if r.is_reversal else "NO",
                r.reversal_reason or r.manager_review_note or "",
            ]
            for r in history.rows
        ]
        return header, rows

    def build_monthly_pdf(self, db: Session, employee: Employee, month_str: str) -> bytes:
        history = self.get_monthly_history(db, employee, month_str)
        balance = self.staff_ledger_service.get_balance(db, employee.id)
        lines = [
            f"Staff: {employee.full_name} ({employee.role})",
            f"Month: {month_str} | Status: {'Active' if employee.is_active else f'Left on {employee.left_date}'}",
            f"Current Balance Owed to Pump: Rs {balance:,.2f}",
            "-" * 78,
            "Date       | Cash      | UPI       | Exp Cash  | Counted   | Diff      | Note",
            "-" * 78,
        ]
        for r in history.rows:
            cnt = f"{r.counted_cash:9.2f}" if r.counted_cash is not None else "  Pending"
            diff = f"{r.difference:+9.2f}" if r.difference is not None else "        -"
            tag = "[REV] " if r.is_reversal else ""
            note = (tag + (r.reversal_reason or r.manager_review_note or ""))[:22]
            lines.append(
                f"{r.record_date.isoformat()} | {r.cash_collected:9.2f} | {r.upi_station:9.2f} | "
                f"{r.expected_cash:9.2f} | {cnt} | {diff} | {note}"
            )
        if not history.rows:
            lines.append("No records for this month.")
        return _build_simple_pdf(f"PumpLedgerAI Staff Monthly Report - {month_str}", lines)

    def build_all_staff_monthly_csv(self, db: Session, month_str: str) -> tuple[list[str], list[list]]:
        employees = list(db.scalars(select(Employee).order_by(Employee.full_name.asc())).all())
        header = [
            "Month",
            "Staff",
            "Role",
            "Status",
            "Left Date",
            "Cash Collected",
            "Station UPI",
            "Card",
            "Personal UPI",
            "Credit Amount",
            "Cash Expenses",
            "Cash Handed Over",
            "Expected Cash",
            "Counted Cash",
            "Difference",
            "Balance Owed",
        ]
        out_rows: list[list] = []
        for emp in employees:
            hist = self.get_monthly_history(db, emp, month_str)
            # Use latest non-duplicate row per date for totals
            seen_dates: set[date] = set()
            cash = upi = card = p_upi = credit = exp_p = hand = expect = cnt = Decimal("0.00")
            has_cnt = False
            for r in hist.rows:
                if r.record_date in seen_dates:
                    continue
                seen_dates.add(r.record_date)
                cash += r.cash_collected
                upi += r.upi_station
                card += r.card_received
                p_upi += r.personal_upi_amount
                credit += r.credit_slips_amount
                exp_p += r.cash_expenses_paid
                hand += r.cash_handed_over
                expect += r.expected_cash
                if r.counted_cash is not None:
                    cnt += r.counted_cash
                    has_cnt = True
            bal = self.staff_ledger_service.get_balance(db, emp.id)
            diff = _q2(cnt - expect) if has_cnt else ""
            out_rows.append([
                month_str,
                emp.full_name,
                emp.role,
                "Active" if emp.is_active else "Left",
                emp.left_date.isoformat() if emp.left_date else "",
                str(_q2(cash)),
                str(_q2(upi)),
                str(_q2(card)),
                str(_q2(p_upi)),
                str(_q2(credit)),
                str(_q2(exp_p)),
                str(_q2(hand)),
                str(_q2(expect)),
                str(_q2(cnt)) if has_cnt else "",
                str(diff),
                str(bal),
            ])
        return header, out_rows
