from __future__ import annotations

import random
from datetime import date, datetime
from sqlalchemy import select, desc
from sqlalchemy.orm import Session

from app.models.purchase_indent import PurchaseIndent, OMCCompany, IndentStatus
from app.models.fuel_tank import FuelTank
from app.core.enums import FuelType, PaymentMode
from app.services.fuel_tank_service import FuelTankService
from app.services.audit_log_service import AuditLogService


class PurchaseIndentService:

    def __init__(self):
        self.audit_service = AuditLogService()
        self.tank_service = FuelTankService()

    def generate_indent_number(self, db: Session) -> str:
        date_str = datetime.now().strftime("%Y%m%d")
        for _ in range(15):
            candidate = f"IND-{date_str}-{random.randint(1000, 9999)}"
            exists = db.scalar(
                select(PurchaseIndent.id).where(PurchaseIndent.indent_number == candidate)
            )
            if exists is None:
                return candidate
        return f"IND-{date_str}-{random.randint(100000, 999999)}"

    def create_indent(
        self,
        db: Session,
        omc_company: OMCCompany,
        terminal_name: str,
        fuel_type: FuelType,
        ordered_liters: float,
        expected_delivery_date: date,
        procurement_cost_per_liter: float | None = None,
        payment_mode: str = "CREDIT",
        bank_account_uuid: str | None = None,
        remarks: str | None = None,
        pump_id: int | None = None,
        actor_id: int | None = None,
    ) -> PurchaseIndent:
        if ordered_liters <= 0:
            raise ValueError("Ordered volume must be greater than zero.")

        if not pump_id:
            from app.database.scoping import active_pump_id
            from app.models.pump import Pump

            pump_id = active_pump_id.get()
            if not pump_id:
                p = db.scalars(select(Pump).where(Pump.is_active.is_(True))).first()
                if p:
                    pump_id = p.id

        indent_num = self.generate_indent_number(db)
        indent = PurchaseIndent(
            indent_number=indent_num,
            omc_company=omc_company,
            terminal_name=terminal_name.strip(),
            fuel_type=fuel_type,
            ordered_liters=ordered_liters,
            expected_delivery_date=expected_delivery_date,
            procurement_cost_per_liter=procurement_cost_per_liter,
            payment_mode=payment_mode or "CREDIT",
            bank_account_uuid=bank_account_uuid,
            remarks=remarks.strip() if remarks else None,
            status=IndentStatus.INDENTED,
            pump_id=pump_id,
        )
        db.add(indent)
        db.flush()

        # Optional pre-payment at indent placement (RTGS/NEFT/UPI/BPCL Dealer Account)
        if (
            indent.payment_mode in ("BANK", "UPI", "BPCL")
            and procurement_cost_per_liter
            and procurement_cost_per_liter > 0
        ):
            from decimal import Decimal
            from app.services.bank_account_service import BankAccountService

            ba_svc = BankAccountService()
            target_bank_uuid = indent.bank_account_uuid
            if not target_bank_uuid and indent.payment_mode == "BPCL":
                bpcl_acc = ba_svc.resolve_bpcl_account(db, pump_id)
                if bpcl_acc is not None:
                    target_bank_uuid = bpcl_acc.uuid
                    indent.bank_account_uuid = bpcl_acc.uuid

            prepay_amt = Decimal(str(round(ordered_liters * procurement_cost_per_liter, 2)))
            if target_bank_uuid and prepay_amt > Decimal("0.00"):
                ba_svc.sync_from_entity(
                    db,
                    bank_account_uuid=target_bank_uuid,
                    amount=prepay_amt,
                    transaction_type="EXPENSE",
                    transaction_date=date.today(),
                    reference_number=f"IND-{indent.id}",
                    remarks=f"OMC Indent Pre-Payment #{indent_num} ({omc_company.value} · {ordered_liters}L)",
                    pump_id=pump_id or 1,
                )


        self.audit_service.log_action(
            db,
            action="Created OMC Purchase Indent",
            target_table="purchase_indents",
            target_id=str(indent.id),
            actor_id=actor_id,
            new_values={
                "indent_number": indent_num,
                "omc_company": omc_company.value,
                "fuel_type": fuel_type.value,
                "ordered_liters": str(ordered_liters),
            }
        )
        return indent

    def list_indents(self, db: Session, status: IndentStatus | None = None) -> list[dict]:
        stmt = select(PurchaseIndent).where(PurchaseIndent.is_active.is_(True))
        if status:
            stmt = stmt.where(PurchaseIndent.status == status)
        stmt = stmt.order_by(desc(PurchaseIndent.expected_delivery_date), desc(PurchaseIndent.created_at))

        indents = db.scalars(stmt).all()
        results = []
        for ind in indents:
            tank_name = None
            if ind.decanted_tank_id:
                tank = db.get(FuelTank, ind.decanted_tank_id)
                if tank:
                    tank_name = tank.name

            results.append({
                "id": ind.id,
                "uuid": ind.uuid,
                "indent_number": ind.indent_number,
                "omc_company": ind.omc_company,
                "terminal_name": ind.terminal_name,
                "fuel_type": ind.fuel_type,
                "ordered_liters": ind.ordered_liters,
                "tank_truck_number": ind.tank_truck_number,
                "expected_delivery_date": ind.expected_delivery_date,
                "actual_delivery_date": ind.actual_delivery_date,
                "status": ind.status,
                "decanted_tank_id": ind.decanted_tank_id,
                "decanted_tank_name": tank_name,
                "density_at_15c": ind.density_at_15c,
                "procurement_cost_per_liter": ind.procurement_cost_per_liter,
                "total_invoice_amount": ind.total_invoice_amount,
                "invoice_number": ind.invoice_number,
                "payment_mode": ind.payment_mode,
                "bank_account_uuid": ind.bank_account_uuid,
                "remarks": ind.remarks,
                "created_at": ind.created_at,
                "updated_at": ind.updated_at,
            })
        return results

    def update_indent_status(
        self,
        db: Session,
        indent_uuid: str,
        status: IndentStatus,
        tank_truck_number: str | None = None,
        actual_delivery_date: date | None = None,
        decanted_tank_uuid: str | None = None,
        splits: list[dict] | None = None,
        density_at_15c: float | None = None,
        invoice_number: str | None = None,
        total_invoice_amount: float | None = None,
        payment_mode: str = "CREDIT",
        bank_account_uuid: str | None = None,
        remarks: str | None = None,
        actor_id: int | None = None,
    ) -> PurchaseIndent:
        indent = db.scalar(select(PurchaseIndent).where(PurchaseIndent.uuid == indent_uuid))
        if not indent:
            raise ValueError(f"Purchase indent '{indent_uuid}' not found.")

        old_status = indent.status
        indent.status = status

        if tank_truck_number is not None:
            indent.tank_truck_number = tank_truck_number.strip()
        if actual_delivery_date is not None:
            indent.actual_delivery_date = actual_delivery_date
        if density_at_15c is not None:
            indent.density_at_15c = density_at_15c
        if invoice_number is not None:
            indent.invoice_number = invoice_number.strip()
        if total_invoice_amount is not None:
            indent.total_invoice_amount = total_invoice_amount
        indent.payment_mode = payment_mode or "CREDIT"
        if bank_account_uuid is not None:
            indent.bank_account_uuid = bank_account_uuid
        if remarks is not None:
            indent.remarks = remarks.strip()

        # If transitioning to DELIVERED, transfer fuel into 1 tank or split across 2+ tanks.
        if status == IndentStatus.DELIVERED and old_status != IndentStatus.DELIVERED:
            raw_splits = [
                {"tank_uuid": s["tank_uuid"], "liters": float(s["liters"])}
                for s in (splits or [])
                if s and s.get("tank_uuid") and float(s.get("liters", 0)) > 0
            ]
            if not raw_splits:
                if not decanted_tank_uuid:
                    raise ValueError("Select a destination fuel tank to transfer this delivery.")
                raw_splits = [{"tank_uuid": decanted_tank_uuid, "liters": float(indent.ordered_liters)}]
            else:
                split_total = sum(s["liters"] for s in raw_splits)
                if abs(split_total - float(indent.ordered_liters)) > 0.5:
                    raise ValueError(
                        f"Split liters ({split_total:g} L) must equal ordered volume ({float(indent.ordered_liters):g} L)."
                    )

            # Validate every destination tank (and disallow duplicate tanks) before committing any delivery.
            seen_tanks: set[str] = set()
            resolved_splits: list[tuple[FuelTank, float]] = []
            for s in raw_splits:
                if s["tank_uuid"] in seen_tanks:
                    raise ValueError("Cannot select the same tank twice in a split transfer.")
                seen_tanks.add(s["tank_uuid"])
                tank = db.scalar(select(FuelTank).where(FuelTank.uuid == s["tank_uuid"]))
                if not tank:
                    raise ValueError(f"Destination tank '{s['tank_uuid']}' not found.")
                if float(tank.current_stock_liters) + s["liters"] > float(tank.capacity_liters):
                    free = max(0.0, float(tank.capacity_liters) - float(tank.current_stock_liters))
                    raise ValueError(
                        f"{tank.name} only has {free:,.1f} L free space (capacity {float(tank.capacity_liters):,.0f} L); cannot add {s['liters']:,.1f} L."
                    )
                resolved_splits.append((tank, s["liters"]))

            indent.decanted_tank_id = resolved_splits[0][0].id
            if not indent.actual_delivery_date:
                indent.actual_delivery_date = date.today()

            landed_rate = indent.procurement_cost_per_liter
            if indent.total_invoice_amount and indent.ordered_liters > 0:
                landed_rate = round(float(indent.total_invoice_amount) / float(indent.ordered_liters), 4)
                indent.procurement_cost_per_liter = landed_rate

            try:
                pay_mode_enum = PaymentMode(indent.payment_mode)
            except ValueError:
                pay_mode_enum = PaymentMode.CREDIT

            # create_delivery updates tank.avg_cost_per_liter and stock (no duplicate update here).
            for idx, (tank, qty) in enumerate(resolved_splits):
                inv_ref = indent.invoice_number or indent.indent_number
                if len(resolved_splits) > 1:
                    inv_ref = f"{inv_ref}-{idx + 1}"
                self.tank_service.create_delivery(
                    db=db,
                    tank_uuid=tank.uuid,
                    delivery_date=indent.actual_delivery_date,
                    invoice_number=inv_ref,
                    quantity_liters=qty,
                    density=indent.density_at_15c,
                    supplier_name=indent.omc_company.value,
                    remarks=f"Transferred from Indent #{indent.indent_number}"
                    + (f" (TT #{indent.tank_truck_number})" if indent.tank_truck_number else "")
                    + (f" [Split {qty:g}L]" if len(resolved_splits) > 1 else ""),
                    procurement_rate=landed_rate,
                    payment_mode=pay_mode_enum,
                    ignore_capacity=False,
                )

            # Auto-debit BankAccount if paid by BANK / UPI and bank_account_uuid is provided
            invoice_total = float(indent.total_invoice_amount or 0.0)
            if invoice_total <= 0 and landed_rate:
                invoice_total = round(landed_rate * float(indent.ordered_liters), 2)

            if indent.payment_mode in ("BANK", "UPI", "BPCL") and invoice_total > 0:
                from decimal import Decimal
                from app.models.bank_account import BankAccount, BankTransaction
                from app.services.bank_account_service import BankAccountService

                ba_svc = BankAccountService()
                target_bank_uuid = indent.bank_account_uuid
                if not target_bank_uuid and indent.payment_mode == "BPCL":
                    bpcl_acc = ba_svc.resolve_bpcl_account(db, indent.pump_id)
                    if bpcl_acc is not None:
                        target_bank_uuid = bpcl_acc.uuid
                        indent.bank_account_uuid = bpcl_acc.uuid

                already_prepaid = db.scalar(
                    select(BankTransaction.id).where(BankTransaction.reference_number == f"IND-{indent.id}")
                )
                if already_prepaid is None and target_bank_uuid:
                    ba = db.scalars(
                        select(BankAccount).where(BankAccount.uuid == target_bank_uuid)
                    ).first()
                    if ba is not None:
                        ba_svc.adjust_bank_balance(
                            db,
                            bank_account_id=ba.id,
                            amount=Decimal(str(invoice_total)).quantize(Decimal("0.01")),
                            transaction_type="EXPENSE",
                            transaction_date=indent.actual_delivery_date,
                            reference_number=indent.invoice_number or indent.indent_number,
                            remarks=f"Tanker Delivery {indent.omc_company.value} ({indent.ordered_liters}L)",
                            pump_id=ba.pump_id,
                        )

        db.flush()
        self.audit_service.log_action(
            db,
            action="Updated OMC Purchase Indent Status",
            target_table="purchase_indents",
            target_id=str(indent.id),
            actor_id=actor_id,
            old_values={"status": old_status.value},
            new_values={"status": status.value},
        )
        return indent

    def delete_indent(self, db: Session, indent_uuid: str, actor_id: int | None = None) -> None:
        indent = db.scalar(select(PurchaseIndent).where(PurchaseIndent.uuid == indent_uuid))
        if not indent:
            raise ValueError(f"Purchase indent '{indent_uuid}' not found.")

        from app.services.bank_account_service import BankAccountService
        BankAccountService().reverse_by_reference(db, f"IND-{indent.id}")

        indent.is_active = False
        indent.status = IndentStatus.CANCELLED
        db.flush()

        self.audit_service.log_action(
            db,
            action="Cancelled OMC Purchase Indent",
            target_table="purchase_indents",
            target_id=str(indent.id),
            actor_id=actor_id,
        )
