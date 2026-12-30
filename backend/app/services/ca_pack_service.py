from __future__ import annotations

import calendar
import csv
import io
import zipfile
from datetime import date
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.enums import VerificationStatus
from app.models.customer import Customer
from app.models.day_closing import DayClosing
from app.models.stock_variance import StockVariance
from app.models.voucher import Voucher
from app.schemas.tally import TallyExportRequest
from app.services.report_service import ReportService
from app.services.tally_service import TallyService


def _month_bounds(month_str: str | None) -> tuple[str, date, date]:
    if not month_str:
        today = date.today()
        month_str = f"{today.year:04d}-{today.month:02d}"
    parts = month_str.split("-")
    if len(parts) != 2:
        raise ValueError("Month must be in YYYY-MM format.")
    year = int(parts[0])
    month = int(parts[1])
    if month < 1 or month > 12:
        raise ValueError("Month must be between 01 and 12.")
    last_day = calendar.monthrange(year, month)[1]
    return month_str, date(year, month, 1), date(year, month, last_day)


def _rows_to_csv_bytes(header: list[str], rows: list[list]) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(header)
    for r in rows:
        writer.writerow(r)
    return buf.getvalue().encode("utf-8-sig")


class CAPackService:
    """Builds 'Pehle yeh theek karein' preflight checks and a monthly CA Pack ZIP."""

    def __init__(self) -> None:
        self.report_service = ReportService()
        self.tally_service = TallyService()

    def get_preflight(self, db: Session, month: str | None = None) -> dict:
        month_str, start, end = _month_bounds(month)

        pending_ocr_count = int(
            db.scalar(
                select(func.count(Voucher.id)).where(
                    Voucher.is_active.is_(True),
                    Voucher.invoice_date >= start,
                    Voucher.invoice_date <= end,
                    Voucher.verification_status == VerificationStatus.PENDING,
                )
            )
            or 0
        )

        # Dates that have vouchers or closings
        voucher_dates = set(
            db.scalars(
                select(Voucher.invoice_date).where(
                    Voucher.is_active.is_(True),
                    Voucher.invoice_date >= start,
                    Voucher.invoice_date <= end,
                )
            ).all()
        )
        closings = list(
            db.scalars(
                select(DayClosing).where(
                    DayClosing.closing_date >= start,
                    DayClosing.closing_date <= end,
                )
            ).all()
        )
        closed_ok_dates = {
            c.closing_date for c in closings if c.status in ("CLOSED", "LOCKED")
        }
        unlocked_draft_dates = sorted(
            {c.closing_date.isoformat() for c in closings if c.status == "DRAFT"}
            | {d.isoformat() for d in (voucher_dates - closed_ok_dates)}
        )

        critical_variance_days = int(
            db.scalar(
                select(func.count(StockVariance.id)).where(
                    StockVariance.variance_date >= start,
                    StockVariance.variance_date <= end,
                    StockVariance.status == "CRITICAL",
                )
            )
            or 0
        )

        missing_gstin_customers = int(
            db.scalar(
                select(func.count(Customer.id)).where(
                    Customer.is_active.is_(True),
                    Customer.outstanding_balance > 0,
                    (Customer.gst_number.is_(None)) | (Customer.gst_number == ""),
                )
            )
            or 0
        )

        pending_tally_vouchers, pending_tally_payments = self.tally_service.get_pending_items(
            db, start, end
        )

        issues: list[dict] = []
        if pending_ocr_count > 0:
            issues.append(
                {
                    "code": "PENDING_OCR",
                    "severity": "BLOCKER",
                    "title": f"{pending_ocr_count} slips check karne baaki hain",
                    "detail": "OCR ya pending parchi verify karke hi CA ko bhejein.",
                    "route": "/dashboard/slips?tab=review",
                }
            )
        if unlocked_draft_dates:
            issues.append(
                {
                    "code": "OPEN_DAYS",
                    "severity": "WARNING",
                    "title": f"{len(unlocked_draft_dates)} din ka hisaab band (lock) nahi hai",
                    "detail": f"Open dates: {', '.join(unlocked_draft_dates[:5])}{'...' if len(unlocked_draft_dates) > 5 else ''}",
                    "route": "/dashboard/close-day",
                }
            )
        if critical_variance_days > 0:
            issues.append(
                {
                    "code": "CRITICAL_VARIANCE",
                    "severity": "WARNING",
                    "title": f"{critical_variance_days} tank dip check mein zyada farak mila",
                    "detail": "Tank stock reconciliation aur dip verify karein.",
                    "route": "/dashboard/inventory",
                }
            )
        if missing_gstin_customers > 0:
            issues.append(
                {
                    "code": "MISSING_GSTIN",
                    "severity": "INFO",
                    "title": f"{missing_gstin_customers} udhaar parties ka GSTIN khali hai",
                    "detail": "B2B GST bill chahiye toh Customer master mein GSTIN bharein.",
                    "route": "/dashboard/customers",
                }
            )

        return {
            "month": month_str,
            "from_date": start.isoformat(),
            "to_date": end.isoformat(),
            "ready_for_ca": pending_ocr_count == 0 and len(unlocked_draft_dates) == 0,
            "pending_tally_count": len(pending_tally_vouchers) + len(pending_tally_payments),
            "issues": issues,
        }

    def build_ca_pack_zip(self, db: Session, month: str | None = None) -> tuple[str, bytes]:
        preflight = self.get_preflight(db, month)
        month_str = preflight["month"]
        start = date.fromisoformat(preflight["from_date"])
        end = date.fromisoformat(preflight["to_date"])

        tally_req = TallyExportRequest(
            from_date=start,
            to_date=end,
            mark_as_synced=False,
            export_inventory=True,
        )
        sales_xml = self.tally_service.generate_xml(db, tally_req)
        exp_contra_xml = self.tally_service.generate_expenses_and_contra_xml(db, start, end)

        v_head, v_rows = self.report_service.voucher_report_csv(
            db, from_date=start, to_date=end
        )
        aging_head, aging_rows = self.report_service.debtor_aging_csv(db, as_of=end)
        pnl = self.report_service.pnl_report(db, from_date=start, to_date=end)

        pnl_rows = [
            ["Month", month_str],
            ["Period", f"{start.isoformat()} to {end.isoformat()}"],
            ["Fuel Revenue (INR)", str(pnl.fuel_revenue)],
            ["Fuel Volume (L)", str(pnl.fuel_liters)],
            ["Fuel COGS (INR)", str(pnl.fuel_cogs)],
            ["Fuel Gross Margin (INR)", str(pnl.fuel_gross_margin)],
            ["Other Income (INR)", str(pnl.other_income)],
            ["Total Operating Expenses (INR)", str(pnl.total_expenses)],
            ["Net Profit (INR)", str(pnl.net_profit)],
        ]

        summary_lines = [
            f"PumpLedgerAI CA Pack — Month {month_str}",
            f"Period: {start.isoformat()} to {end.isoformat()}",
            f"Ready Without Blockers: {'YES' if preflight['ready_for_ca'] else 'CHECK WARNINGS'}",
            f"Pending Tally Items: {preflight['pending_tally_count']}",
            "",
            "Preflight Notes ('Pehle yeh theek karein'):",
        ]
        if not preflight["issues"]:
            summary_lines.append("  - All checks clear!")
        else:
            for item in preflight["issues"]:
                summary_lines.append(f"  - [{item['severity']}] {item['title']} — {item['detail']}")

        from app.services.staff_daily_record_service import StaffDailyRecordService

        staff_head, staff_rows = StaffDailyRecordService().build_all_staff_monthly_csv(
            db, month_str
        )

        mem = io.BytesIO()
        with zipfile.ZipFile(mem, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("00_preflight_status.txt", "\n".join(summary_lines).encode("utf-8"))
            zf.writestr("01_tally_sales_payments.xml", sales_xml.encode("utf-8"))
            zf.writestr("02_tally_expenses_contra.xml", exp_contra_xml.encode("utf-8"))
            zf.writestr("03_vouchers_register.csv", _rows_to_csv_bytes(v_head, v_rows))
            zf.writestr("04_customer_balances_aging.csv", _rows_to_csv_bytes(aging_head, aging_rows))
            zf.writestr(
                "05_pnl_summary.csv",
                _rows_to_csv_bytes(["Metric", "Value"], pnl_rows),
            )
            zf.writestr(
                "06_staff_monthly_summary.csv",
                _rows_to_csv_bytes(staff_head, staff_rows),
            )

        mem.seek(0)
        filename = f"PumpLedger_CA_Pack_{month_str}.zip"
        return filename, mem.getvalue()
