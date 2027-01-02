from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from typing import Sequence

from sqlalchemy import select, func
from sqlalchemy.orm import Session

from app.models.bank_account import BankAccount, BankTransaction, UpiAccount
from app.models.pump import Pump
from app.models.voucher import Voucher
from app.models.payment import Payment
from app.models.income import CASH_ADJUSTMENT_CATEGORY, Income, is_cash_adjustment
from app.schemas.bank_account import (
    BankAccountCreate,
    BankAccountUpdate,
    CashDepositRequest,
    UpiAccountCreate,
    UpiAccountUpdate,
)
from app.services.audit_log_service import AuditLogService
from app.core.enums import IncomeKind, PaymentMode


class BankAccountNotFoundError(Exception):
    pass


class BankAccountService:

    def __init__(self):
        self.audit_service = AuditLogService()

    def get_by_uuid(self, db: Session, uuid: str) -> BankAccount:
        account = db.scalars(
            select(BankAccount).where(BankAccount.uuid == uuid)
        ).first()
        if not account:
            raise BankAccountNotFoundError(f"Bank Account with UUID '{uuid}' not found.")
        return account

    def create_bank_account(
        self,
        db: Session,
        data: BankAccountCreate,
        pump_id: int,
        actor_id: int | None = None,
    ) -> BankAccount:
        account = BankAccount(
            account_name=data.account_name.strip(),
            bank_name=data.bank_name.strip(),
            account_number=data.account_number.strip() if data.account_number else None,
            ifsc_code=data.ifsc_code.strip() if data.ifsc_code else None,

            account_type=data.account_type,
            opening_balance=data.opening_balance,
            current_balance=data.opening_balance,
            pump_id=pump_id,
        )
        db.add(account)
        db.flush()

        if data.opening_balance > Decimal("0.00"):
            txn = BankTransaction(
                bank_account_id=account.id,
                transaction_type="OPENING_BALANCE",
                amount=data.opening_balance,
                transaction_date=date.today(),
                remarks="Initial Bank Account Opening Balance",
                pump_id=pump_id,
            )
            db.add(txn)

        self.audit_service.log_action(
            db,
            action="Created Bank Account",
            target_table="bank_accounts",
            target_id=str(account.uuid),
            actor_id=actor_id,
            new_values={
                "bank_name": account.bank_name,
                "account_number": account.account_number,
                "opening_balance": str(account.opening_balance),
            },
        )
        return account

    def list_bank_accounts(self, db: Session, pump_id: int) -> Sequence[BankAccount]:
        return db.scalars(
            select(BankAccount)
            .where(BankAccount.pump_id == pump_id, BankAccount.is_active.is_(True))
            .order_by(BankAccount.bank_name, BankAccount.account_name)
        ).all()

    def resolve_bpcl_account(self, db: Session, pump_id: int | None) -> BankAccount | None:
        """Return active BPCL / OMC dealer wallet account for this pump, if configured."""
        stmt = select(BankAccount).where(
            BankAccount.is_active.is_(True),
            BankAccount.account_type == "OMC_WALLET",
        )
        if pump_id is not None:
            stmt = stmt.where(BankAccount.pump_id == pump_id)
        return db.scalars(stmt.order_by(BankAccount.id.asc())).first()

    def deposit_cash_to_bank(
        self,
        db: Session,
        data: CashDepositRequest,
        pump_id: int,
        actor_id: int | None = None,
    ) -> BankTransaction:
        account = self.get_by_uuid(db, data.bank_account_uuid)

        # Increase bank balance
        account.current_balance = account.current_balance + data.amount

        # Record Bank Transaction
        txn = BankTransaction(
            bank_account_id=account.id,
            transaction_type="DEPOSIT",
            amount=data.amount,
            transaction_date=data.deposit_date,
            reference_number=data.reference_number,
            remarks=data.remarks or f"Cash deposit into {account.bank_name} ({account.account_name})",
            pump_id=pump_id,
        )
        db.add(txn)
        db.flush()

        self.audit_service.log_action(
            db,
            action="Deposited Cash to Bank Account",
            target_table="bank_accounts",
            target_id=str(account.uuid),
            actor_id=actor_id,
            new_values={
                "amount": str(data.amount),
                "new_bank_balance": str(account.current_balance),
                "reference_number": data.reference_number,
            },
        )

        return txn

    def adjust_bank_balance(
        self,
        db: Session,
        bank_account_id: int,
        amount: Decimal,
        transaction_type: str,
        transaction_date: date,
        reference_number: str | None = None,
        remarks: str | None = None,
        pump_id: int | None = None,
    ) -> BankTransaction:
        account = db.get(BankAccount, bank_account_id)
        if not account:
            raise BankAccountNotFoundError(f"Bank Account with ID {bank_account_id} not found.")

        if transaction_type in ("INCOME", "DEPOSIT"):
            account.current_balance = account.current_balance + amount
        elif transaction_type in ("EXPENSE", "WITHDRAWAL"):
            account.current_balance = account.current_balance - amount

        txn = BankTransaction(
            bank_account_id=account.id,
            transaction_type=transaction_type,
            amount=amount,
            transaction_date=transaction_date,
            reference_number=reference_number,
            remarks=remarks,
            pump_id=pump_id or account.pump_id,
        )
        db.add(txn)
        db.flush()
        return txn

    def sync_from_entity(
        self,
        db: Session,
        *,
        bank_account_uuid: str | object | None,
        amount: Decimal,
        transaction_type: str,
        transaction_date: date,
        reference_number: str,
        remarks: str,
        pump_id: int | None = None,
    ) -> BankAccount | None:
        """Credit or debit a specific BankAccount (e.g. HDFC vs SBI) from a Payment,
        Voucher, Income, or TankerDelivery and record a traceable BankTransaction.
        Enforces idempotency on deterministic reference_number (VCH-, PAY-, DEL-, IND-, INC-)."""
        if not bank_account_uuid or amount <= Decimal("0.00"):
            return None
        acc = db.scalars(
            select(BankAccount).where(
                BankAccount.uuid == str(bank_account_uuid),
                BankAccount.is_active.is_(True),
            )
        ).first()
        if acc is None:
            return None

        if reference_number:
            existing_txn = db.scalars(
                select(BankTransaction).where(
                    BankTransaction.reference_number == reference_number
                )
            ).first()
            if existing_txn is not None:
                if (
                    existing_txn.bank_account_id == acc.id
                    and Decimal(str(existing_txn.amount)) == Decimal(str(amount))
                    and existing_txn.transaction_type == transaction_type
                ):
                    return acc
                self.reverse_by_reference(db, reference_number)

        self.adjust_bank_balance(
            db,
            bank_account_id=acc.id,
            amount=amount,
            transaction_type=transaction_type,
            transaction_date=transaction_date,
            reference_number=reference_number,
            remarks=remarks,
            pump_id=pump_id or acc.pump_id,
        )
        return acc

    def reverse_by_reference(self, db: Session, reference_number: str) -> None:
        """Reverse BankAccount balance and delete BankTransactions matching reference_number."""
        if not reference_number:
            return
        txns = list(
            db.scalars(
                select(BankTransaction).where(
                    BankTransaction.reference_number == reference_number
                )
            ).all()
        )
        for txn in txns:
            if txn.bank_account_id:
                acc = db.get(BankAccount, txn.bank_account_id)
                if acc is not None:
                    if txn.transaction_type in ("INCOME", "DEPOSIT", "TRANSFER_IN"):
                        acc.current_balance = acc.current_balance - txn.amount
                    elif txn.transaction_type in ("EXPENSE", "WITHDRAWAL", "TRANSFER_OUT", "CASH_WITHDRAWAL"):
                        acc.current_balance = acc.current_balance + txn.amount
            db.delete(txn)

    def transfer_between_accounts(
        self,
        db: Session,
        *,
        from_bank_account_uuid: str,
        to_bank_account_uuid: str,
        amount: Decimal,
        transfer_date: date,
        pump_id: int,
        reference_number: str | None = None,
        remarks: str | None = None,
        actor_id: int | None = None,
    ) -> tuple[BankTransaction, BankTransaction]:
        """Transfer funds between two bank accounts (e.g. SBI -> HDFC) without affecting P&L."""
        if from_bank_account_uuid == to_bank_account_uuid:
            raise ValueError("Source and destination bank accounts must be different.")
        if amount <= Decimal("0.00"):
            raise ValueError("Transfer amount must be greater than zero.")

        from_acc = self.get_by_uuid(db, from_bank_account_uuid)
        to_acc = self.get_by_uuid(db, to_bank_account_uuid)

        from_acc.current_balance = from_acc.current_balance - amount
        to_acc.current_balance = to_acc.current_balance + amount

        out_txn = BankTransaction(
            bank_account_id=from_acc.id,
            transaction_type="TRANSFER_OUT",
            amount=amount,
            transaction_date=transfer_date,
            reference_number=reference_number,
            remarks=remarks or f"Transfer to {to_acc.bank_name} ({to_acc.account_name})",
            pump_id=pump_id,
        )
        in_txn = BankTransaction(
            bank_account_id=to_acc.id,
            transaction_type="TRANSFER_IN",
            amount=amount,
            transaction_date=transfer_date,
            reference_number=reference_number,
            remarks=remarks or f"Transfer from {from_acc.bank_name} ({from_acc.account_name})",
            pump_id=pump_id,
        )
        db.add(out_txn)
        db.add(in_txn)
        db.flush()

        self.audit_service.log_action(
            db,
            action="Bank-to-Bank Transfer",
            target_table="bank_accounts",
            target_id=str(from_acc.uuid),
            actor_id=actor_id,
            new_values={
                "from": from_acc.account_name,
                "to": to_acc.account_name,
                "amount": str(amount),
            },
        )
        return out_txn, in_txn

    def withdraw_bank_to_cash(
        self,
        db: Session,
        *,
        bank_account_uuid: str,
        amount: Decimal,
        withdrawal_date: date,
        pump_id: int,
        reference_number: str | None = None,
        remarks: str | None = None,
        actor_id: int | None = None,
    ) -> BankTransaction:
        """Withdraw cash from a bank account into Forecourt Cash-in-Hand without affecting P&L."""
        if amount <= Decimal("0.00"):
            raise ValueError("Withdrawal amount must be greater than zero.")
        acc = self.get_by_uuid(db, bank_account_uuid)
        acc.current_balance = acc.current_balance - amount

        txn = BankTransaction(
            bank_account_id=acc.id,
            transaction_type="CASH_WITHDRAWAL",
            amount=amount,
            transaction_date=withdrawal_date,
            reference_number=reference_number,
            remarks=remarks or f"Cash withdrawn to Forecourt Drawer from {acc.bank_name} ({acc.account_name})",
            pump_id=pump_id,
        )
        db.add(txn)
        db.flush()

        self.audit_service.log_action(
            db,
            action="Withdrew Cash from Bank",
            target_table="bank_accounts",
            target_id=str(acc.uuid),
            actor_id=actor_id,
            new_values={
                "amount": str(amount),
                "new_bank_balance": str(acc.current_balance),
            },
        )
        return txn

    def update_bank_account(
        self,
        db: Session,
        uuid: str,
        data: BankAccountUpdate,
        actor_id: int | None = None,
    ) -> BankAccount:
        acc = self.get_by_uuid(db, uuid)
        for field, val in data.model_dump(exclude_unset=True).items():
            if isinstance(val, str):
                val = val.strip()
            setattr(acc, field, val)
        db.commit()
        db.refresh(acc)
        self.audit_service.log_action(
            db,
            action="Updated Bank Account",
            target_table="bank_accounts",
            target_id=str(acc.uuid),
            actor_id=actor_id,
            new_values={
                "account_name": acc.account_name,
                "bank_name": acc.bank_name,
                "account_type": acc.account_type,
            },
        )
        return acc

    def reconcile_csv(
        self,
        db: Session,
        bank_account_uuid: str,
        csv_text: str,
    ) -> dict:
        """Parse a bank statement CSV and match rows against recorded BankTransactions."""
        import csv
        import io
        from datetime import datetime, timedelta

        acc = self.get_by_uuid(db, bank_account_uuid)
        txns = list(
            db.scalars(
                select(BankTransaction)
                .where(BankTransaction.bank_account_id == acc.id)
                .order_by(BankTransaction.transaction_date.desc())
            ).all()
        )
        used_txn_ids: set[int] = set()

        def _parse_date(raw: str) -> date | None:
            s = (raw or "").strip()
            for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%d-%b-%Y", "%m/%d/%Y"):
                try:
                    return datetime.strptime(s, fmt).date()
                except ValueError:
                    continue
            return None

        def _parse_num(raw: str | None) -> Decimal:
            if not raw:
                return Decimal("0.00")
            cleaned = raw.replace(",", "").replace("₹", "").strip()
            if not cleaned or cleaned == "-":
                return Decimal("0.00")
            try:
                return abs(Decimal(cleaned)).quantize(Decimal("0.01"))
            except Exception:
                return Decimal("0.00")

        reader = csv.DictReader(io.StringIO(csv_text.strip()))
        matched: list[dict] = []
        unmatched_credits: list[dict] = []
        unmatched_debits: list[dict] = []

        for row in reader:
            norm = {str(k).strip().lower(): (v or "").strip() for k, v in row.items() if k}
            txn_date = _parse_date(
                norm.get("date")
                or norm.get("txn date")
                or norm.get("transaction date")
                or norm.get("value date")
                or ""
            )
            desc = (
                norm.get("description")
                or norm.get("narration")
                or norm.get("particulars")
                or norm.get("remarks")
                or "Bank Entry"
            )
            ref = norm.get("ref") or norm.get("reference") or norm.get("chq/ref no") or norm.get("utr") or ""
            credit_amt = _parse_num(norm.get("credit") or norm.get("deposit") or norm.get("cr"))
            debit_amt = _parse_num(norm.get("debit") or norm.get("withdrawal") or norm.get("dr"))

            if credit_amt <= Decimal("0.00") and debit_amt <= Decimal("0.00"):
                # Fallback if single "amount" + "type" column
                amt = _parse_num(norm.get("amount"))
                t_type = (norm.get("type") or "").upper()
                if "CR" in t_type or "CREDIT" in t_type or "DEP" in t_type:
                    credit_amt = amt
                elif amt > 0:
                    debit_amt = amt

            if credit_amt <= Decimal("0.00") and debit_amt <= Decimal("0.00"):
                continue

            is_credit = credit_amt > Decimal("0.00")
            target_amt = credit_amt if is_credit else debit_amt
            expected_types = {"INCOME", "DEPOSIT", "TRANSFER_IN", "OPENING_BALANCE"} if is_credit else {"EXPENSE", "WITHDRAWAL", "TRANSFER_OUT", "CASH_WITHDRAWAL"}

            match_txn = None
            for t in txns:
                if t.id in used_txn_ids or t.transaction_type not in expected_types:
                    continue
                if abs(t.amount - target_amt) <= Decimal("2.00"):
                    if txn_date is None or abs((t.transaction_date - txn_date).days) <= 3:
                        match_txn = t
                        break

            item = {
                "date": txn_date.isoformat() if txn_date else "",
                "description": desc,
                "reference": ref,
                "amount": float(target_amt),
                "kind": "CREDIT" if is_credit else "DEBIT",
            }
            if match_txn is not None:
                used_txn_ids.add(match_txn.id)
                item["matched_txn_uuid"] = str(match_txn.uuid)
                item["matched_remarks"] = match_txn.remarks
                matched.append(item)
            elif is_credit:
                unmatched_credits.append(item)
            else:
                unmatched_debits.append(item)

        return {
            "bank_account_uuid": str(acc.uuid),
            "account_name": acc.account_name,
            "matched_count": len(matched),
            "unmatched_credits_count": len(unmatched_credits),
            "unmatched_debits_count": len(unmatched_debits),
            "matched": matched,
            "unmatched_credits": unmatched_credits,
            "unmatched_debits": unmatched_debits,
        }

    def reverse_transaction_by_uuid(
        self,
        db: Session,
        txn_uuid: str,
        actor_id: int | None = None,
    ) -> None:
        txn = db.scalar(select(BankTransaction).where(BankTransaction.uuid == txn_uuid))
        if txn is None:
            raise BankAccountNotFoundError(f"Bank transaction '{txn_uuid}' not found.")
        if txn.transaction_type == "DEPOSIT":
            from app.services.day_closing_service import DayClosingService

            DayClosingService.ensure_day_open(db, txn.transaction_date)
        if txn.bank_account_id:
            acc = db.get(BankAccount, txn.bank_account_id)
            if acc is not None:
                if txn.transaction_type in ("INCOME", "DEPOSIT", "TRANSFER_IN"):
                    acc.current_balance = acc.current_balance - txn.amount
                elif txn.transaction_type in ("EXPENSE", "WITHDRAWAL", "TRANSFER_OUT", "CASH_WITHDRAWAL"):
                    acc.current_balance = acc.current_balance + txn.amount
        db.delete(txn)
        db.commit()
        self.audit_service.log_action(
            db,
            action="Reversed Bank Transaction",
            target_table="bank_transactions",
            target_id=txn_uuid,
            actor_id=actor_id,
            old_values={
                "transaction_type": txn.transaction_type,
                "amount": str(txn.amount),
                "remarks": txn.remarks,
            },
        )

    def update_deposit_transaction(
        self,
        db: Session,
        txn_uuid: str,
        *,
        bank_account_uuid: str | None = None,
        amount: Decimal | None = None,
        deposit_date: date | None = None,
        reference_number: str | None = None,
        remarks: str | None = None,
        actor_id: int | None = None,
    ) -> BankTransaction:
        """Atomically edit a CASH DEPOSIT transaction and update old/new bank balances."""
        txn = db.scalar(select(BankTransaction).where(BankTransaction.uuid == txn_uuid))
        if txn is None:
            raise BankAccountNotFoundError(f"Bank transaction '{txn_uuid}' not found.")
        if txn.transaction_type != "DEPOSIT":
            raise ValueError("Only cash deposit transactions can be edited here.")

        from app.services.day_closing_service import DayClosingService

        DayClosingService.ensure_day_open(db, txn.transaction_date)
        if deposit_date is not None and deposit_date != txn.transaction_date:
            DayClosingService.ensure_day_open(db, deposit_date)

        old_values = {
            "bank_account_id": txn.bank_account_id,
            "amount": str(txn.amount),
            "transaction_date": str(txn.transaction_date),
            "reference_number": txn.reference_number,
            "remarks": txn.remarks,
        }

        new_amount = txn.amount if amount is None else Decimal(str(amount)).quantize(Decimal("0.01"))
        if new_amount <= Decimal("0.00"):
            raise ValueError("Deposit amount must be greater than zero.")

        old_acc = db.get(BankAccount, txn.bank_account_id) if txn.bank_account_id else None
        new_acc = self.get_by_uuid(db, bank_account_uuid) if bank_account_uuid else old_acc
        if new_acc is None:
            raise ValueError("Select a valid bank account.")

        if old_acc is not None:
            old_acc.current_balance = old_acc.current_balance - txn.amount
        new_acc.current_balance = new_acc.current_balance + new_amount

        txn.bank_account_id = new_acc.id
        txn.amount = new_amount
        if deposit_date is not None:
            txn.transaction_date = deposit_date
        if reference_number is not None:
            txn.reference_number = reference_number.strip() or None
        if remarks is not None:
            txn.remarks = remarks.strip() or None

        db.flush()
        self.audit_service.log_action(
            db,
            action="Updated Cash Deposit",
            target_table="bank_transactions",
            target_id=txn_uuid,
            actor_id=actor_id,
            old_values=old_values,
            new_values={
                "bank_account_id": txn.bank_account_id,
                "amount": str(txn.amount),
                "transaction_date": str(txn.transaction_date),
                "reference_number": txn.reference_number,
                "remarks": txn.remarks,
            },
        )
        db.commit()
        db.refresh(txn)
        return txn

    def _cash_component_totals(
        self,
        db: Session,
        pump_id: int,
        *,
        on_date: date | None = None,
        as_of: date | None = None,
    ) -> dict[str, Decimal]:
        """Sum each cash-affecting component either for one day (`on_date`) or cumulatively (`as_of`)."""
        v_filters = [Voucher.pump_id == pump_id, Voucher.is_active.is_(True)]
        p_filters = [Payment.pump_id == pump_id, Payment.is_active.is_(True)]
        i_filters = [Income.pump_id == pump_id, Income.is_active.is_(True)]
        bt_filters = [BankTransaction.pump_id == pump_id]
        if on_date is not None:
            v_filters.append(Voucher.invoice_date == on_date)
            p_filters.append(Payment.payment_date == on_date)
            i_filters.append(Income.income_date == on_date)
            bt_filters.append(BankTransaction.transaction_date == on_date)
        elif as_of is not None:
            v_filters.append(Voucher.invoice_date <= as_of)
            p_filters.append(Payment.payment_date <= as_of)
            i_filters.append(Income.income_date <= as_of)
            bt_filters.append(BankTransaction.transaction_date <= as_of)

        def _sum(stmt) -> Decimal:
            val = db.scalar(stmt) or Decimal("0.00")
            return Decimal(str(val)).quantize(Decimal("0.01"))

        cash_vouchers = _sum(
            select(func.coalesce(func.sum(Voucher.total_amount), Decimal("0.00")))
            .where(*v_filters, Voucher.payment_mode == PaymentMode.CASH)
        )
        split_cash = _sum(
            select(func.coalesce(func.sum(Voucher.cash_amount), Decimal("0.00")))
            .where(*v_filters, Voucher.payment_mode == PaymentMode.SPLIT)
        )
        cash_payments = _sum(
            select(func.coalesce(func.sum(Payment.amount), Decimal("0.00")))
            .where(*p_filters, Payment.payment_mode == PaymentMode.CASH)
        )
        split_cash_payments = _sum(
            select(func.coalesce(func.sum(func.coalesce(Payment.cash_amount, Decimal("0.00"))), Decimal("0.00")))
            .where(*p_filters, Payment.payment_mode == PaymentMode.SPLIT)
        )
        cash_income = _sum(
            select(func.coalesce(func.sum(Income.amount), Decimal("0.00")))
            .where(
                *i_filters,
                Income.payment_mode == PaymentMode.CASH,
                Income.kind == IncomeKind.INCOME,
                ~is_cash_adjustment(),
            )
        )
        cash_expenses = _sum(
            select(func.coalesce(func.sum(Income.amount), Decimal("0.00")))
            .where(
                *i_filters,
                Income.payment_mode == PaymentMode.CASH,
                Income.kind == IncomeKind.EXPENSE,
                ~is_cash_adjustment(),
            )
        )
        adj_in = _sum(
            select(func.coalesce(func.sum(Income.amount), Decimal("0.00")))
            .where(
                *i_filters,
                Income.payment_mode == PaymentMode.CASH,
                Income.kind == IncomeKind.INCOME,
                is_cash_adjustment(),
            )
        )
        adj_out = _sum(
            select(func.coalesce(func.sum(Income.amount), Decimal("0.00")))
            .where(
                *i_filters,
                Income.payment_mode == PaymentMode.CASH,
                Income.kind == IncomeKind.EXPENSE,
                is_cash_adjustment(),
            )
        )
        cash_deposits_to_bank = _sum(
            select(func.coalesce(func.sum(BankTransaction.amount), Decimal("0.00")))
            .where(*bt_filters, BankTransaction.transaction_type == "DEPOSIT")
        )
        cash_withdrawals_from_bank = _sum(
            select(func.coalesce(func.sum(BankTransaction.amount), Decimal("0.00")))
            .where(*bt_filters, BankTransaction.transaction_type == "CASH_WITHDRAWAL")
        )
        cash_adjustment = (adj_in - adj_out).quantize(Decimal("0.01"))
        net = (
            cash_vouchers
            + split_cash
            + cash_payments
            + split_cash_payments
            + cash_income
            + cash_withdrawals_from_bank
            - cash_expenses
            - cash_deposits_to_bank
            + cash_adjustment
        ).quantize(Decimal("0.01"))
        return {
            "cash_vouchers": cash_vouchers,
            "split_cash": split_cash,
            "cash_payments": cash_payments,
            "split_cash_payments": split_cash_payments,
            "cash_income": cash_income,
            "cash_withdrawals": cash_withdrawals_from_bank,
            "cash_expenses": cash_expenses,
            "cash_deposits_to_bank": cash_deposits_to_bank,
            "cash_adjustment": cash_adjustment,
            "net": net,
        }

    def _raw_cash_available(
        self,
        db: Session,
        pump_id: int,
        as_of: date | None = None,
    ) -> Decimal:
        """Return unclamped cumulative cash balance (optionally up to `as_of`)."""
        return self._cash_component_totals(db, pump_id, as_of=as_of)["net"]

    def get_cash_breakdown(
        self,
        db: Session,
        pump_id: int,
        as_of: date,
    ) -> dict:
        """Explain exact Cash Available on `as_of` and flag entries created after the last manual adjustment."""
        prev_day = as_of - timedelta(days=1)
        prev_raw = self._raw_cash_available(db, pump_id, as_of=prev_day)
        day_parts = self._cash_component_totals(db, pump_id, on_date=as_of)
        raw_total = (prev_raw + day_parts["net"]).quantize(Decimal("0.01"))
        clamped_total = raw_total if raw_total >= Decimal("0.00") else Decimal("0.00")

        latest_adj = db.scalar(
            select(Income)
            .where(
                Income.pump_id == pump_id,
                Income.income_date == as_of,
                Income.is_active.is_(True),
                is_cash_adjustment(),
            )
            .order_by(Income.created_at.desc(), Income.id.desc())
            .limit(1)
        )

        changed_after: list[dict] = []
        if latest_adj is not None and latest_adj.created_at is not None:
            cutoff = latest_adj.created_at
            for v in db.scalars(
                select(Voucher)
                .where(
                    Voucher.pump_id == pump_id,
                    Voucher.is_active.is_(True),
                    Voucher.invoice_date <= as_of,
                    Voucher.payment_mode.in_([PaymentMode.CASH, PaymentMode.SPLIT]),
                    Voucher.created_at > cutoff,
                )
                .order_by(Voucher.created_at.desc())
                .limit(15)
            ).all():
                amt = v.total_amount if v.payment_mode == PaymentMode.CASH else (v.cash_amount or Decimal("0.00"))
                if amt > 0:
                    changed_after.append({
                        "kind": "VOUCHER",
                        "date": v.invoice_date.isoformat(),
                        "label": f"#{v.invoice_number} {v.customer_name or 'Cash Sale'}",
                        "amount": float(amt),
                        "effect": "+",
                    })
            for p in db.scalars(
                select(Payment)
                .where(
                    Payment.pump_id == pump_id,
                    Payment.is_active.is_(True),
                    Payment.payment_date <= as_of,
                    Payment.payment_mode.in_([PaymentMode.CASH, PaymentMode.SPLIT]),
                    Payment.created_at > cutoff,
                )
                .order_by(Payment.created_at.desc())
                .limit(15)
            ).all():
                amt = p.amount if p.payment_mode == PaymentMode.CASH else (p.cash_amount or Decimal("0.00"))
                if amt > 0:
                    changed_after.append({
                        "kind": "PAYMENT",
                        "date": p.payment_date.isoformat(),
                        "label": f"Jama: {p.customer.name if p.customer else 'Customer'}",
                        "amount": float(amt),
                        "effect": "+",
                    })
            for inc in db.scalars(
                select(Income)
                .where(
                    Income.pump_id == pump_id,
                    Income.is_active.is_(True),
                    Income.income_date <= as_of,
                    Income.payment_mode == PaymentMode.CASH,
                    ~is_cash_adjustment(),
                    Income.created_at > cutoff,
                )
                .order_by(Income.created_at.desc())
                .limit(15)
            ).all():
                changed_after.append({
                    "kind": inc.kind.value if hasattr(inc.kind, "value") else str(inc.kind),
                    "date": inc.income_date.isoformat(),
                    "label": inc.description,
                    "amount": float(inc.amount),
                    "effect": "+" if inc.kind == IncomeKind.INCOME else "-",
                })
            for bt in db.scalars(
                select(BankTransaction)
                .where(
                    BankTransaction.pump_id == pump_id,
                    BankTransaction.transaction_date <= as_of,
                    BankTransaction.transaction_type.in_(["DEPOSIT", "CASH_WITHDRAWAL"]),
                    BankTransaction.created_at > cutoff,
                )
                .order_by(BankTransaction.created_at.desc())
                .limit(10)
            ).all():
                changed_after.append({
                    "kind": bt.transaction_type,
                    "date": bt.transaction_date.isoformat(),
                    "label": bt.remarks or bt.transaction_type,
                    "amount": float(bt.amount),
                    "effect": "+" if bt.transaction_type == "CASH_WITHDRAWAL" else "-",
                })

        return {
            "as_of": as_of.isoformat(),
            "prev_cash_available": float(prev_raw),
            **{k: float(v) for k, v in day_parts.items()},
            "raw_total": float(raw_total),
            "total_cash_available": float(clamped_total),
            "last_adjustment": (
                {
                    "description": latest_adj.description,
                    "delta": float(latest_adj.amount if latest_adj.kind == IncomeKind.INCOME else -latest_adj.amount),
                    "created_at": latest_adj.created_at.isoformat() if latest_adj.created_at else None,
                }
                if latest_adj is not None
                else None
            ),
            "changed_after_adjustment": changed_after,
        }

    def get_liquid_funds_summary(
        self,
        db: Session,
        pump_id: int,
        as_of: date | None = None,
    ) -> dict:
        accounts = self.list_bank_accounts(db, pump_id)
        total_bank_balance = sum((a.current_balance for a in accounts), Decimal("0.00"))

        raw_cash = self._raw_cash_available(db, pump_id, as_of=as_of)
        total_cash_available = raw_cash if raw_cash >= Decimal("0.00") else Decimal("0.00")
        total_liquid_funds = total_cash_available + total_bank_balance

        return {
            "total_cash_available": total_cash_available,
            "total_bank_balance": total_bank_balance,
            "total_liquid_funds": total_liquid_funds,
            "accounts": accounts,
        }

    def _replace_cash_adjustment_row(
        self,
        db: Session,
        pump_id: int,
        eff_date: date,
        target_amount: Decimal,
        reason: str | None = None,
        actor_id: int | None = None,
    ) -> None:
        """Replace active Cash Adjustment rows on `eff_date` with a single row so
        cumulative cash as of `eff_date` equals `target_amount` exactly."""
        prev_raw = self._raw_cash_available(db, pump_id, as_of=eff_date)

        existing_adjs = list(
            db.scalars(
                select(Income).where(
                    Income.pump_id == pump_id,
                    Income.income_date == eff_date,
                    Income.is_active.is_(True),
                    is_cash_adjustment(),
                )
            ).all()
        )
        for row in existing_adjs:
            row.is_active = False
        if existing_adjs:
            db.flush()

        base_raw = self._raw_cash_available(db, pump_id, as_of=eff_date)
        delta = (target_amount - base_raw).quantize(Decimal("0.01"))

        adj_id = "cleared"
        adj_desc = reason.strip() if reason and reason.strip() else "Opening / manual cash drawer adjustment"
        if delta != Decimal("0.00"):
            adj = Income(
                kind=IncomeKind.INCOME if delta > 0 else IncomeKind.EXPENSE,
                income_date=eff_date,
                amount=abs(delta),
                category=CASH_ADJUSTMENT_CATEGORY,
                description=adj_desc,
                payment_mode=PaymentMode.CASH,
                pump_id=pump_id,
            )
            db.add(adj)
            db.flush()
            adj_id = str(adj.id)

        self.audit_service.log_action(
            db,
            action="Adjusted Cash Available",
            target_table="incomes",
            target_id=adj_id,
            actor_id=actor_id,
            old_values={
                "total_cash_available": str(prev_raw),
                "base_cash_available": str(base_raw),
                "replaced_count": len(existing_adjs),
                "date": str(eff_date),
            },
            new_values={
                "total_cash_available": str(target_amount),
                "delta": str(delta),
                "date": str(eff_date),
                "reason": adj_desc,
            },
        )

    def adjust_cash_available(
        self,
        db: Session,
        pump_id: int,
        target_amount: Decimal,
        reason: str | None = None,
        actor_id: int | None = None,
        adjustment_date: date | None = None,
    ) -> dict:
        """Set Total Cash Available (as of adjustment_date) to target_amount.

        Locks the pump row to prevent double-submit races and replaces any
        existing Cash Adjustment rows on `adjustment_date` instead of stacking.
        """
        if target_amount < Decimal("0.00"):
            raise ValueError("Cash available cannot be negative.")
        eff_date = adjustment_date or date.today()

        from app.services.day_closing_service import DayClosingService

        DayClosingService.ensure_day_open(db, eff_date)

        # Serialize concurrent adjustments for the same pump on PostgreSQL.
        db.scalar(
            select(Pump)
            .where(Pump.id == pump_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )

        self._replace_cash_adjustment_row(
            db,
            pump_id=pump_id,
            eff_date=eff_date,
            target_amount=target_amount,
            reason=reason,
            actor_id=actor_id,
        )
        db.commit()
        return self.get_liquid_funds_summary(db, pump_id, as_of=eff_date)

    def list_transactions(
        self,
        db: Session,
        pump_id: int,
        limit: int = 50,
        on_date: date | None = None,
    ) -> list[dict]:
        stmt = select(BankTransaction).where(BankTransaction.pump_id == pump_id)
        if on_date is not None:
            stmt = stmt.where(BankTransaction.transaction_date == on_date)
        txns = db.scalars(
            stmt.order_by(BankTransaction.transaction_date.desc(), BankTransaction.id.desc())
            .limit(limit)
        ).all()

        res = []
        for t in txns:
            account_name = t.bank_account.bank_name + " (" + t.bank_account.account_name + ")" if t.bank_account else "Forecourt Cash Drawer"
            res.append({
                "uuid": t.uuid,
                "bank_account_uuid": t.bank_account.uuid if t.bank_account else None,
                "bank_account_name": account_name,
                "transaction_type": t.transaction_type,
                "amount": t.amount,
                "transaction_date": t.transaction_date,
                "reference_number": t.reference_number,
                "remarks": t.remarks,
                "created_at": t.created_at,
            })
        return res

    # -----------------------------------
    # UPI Accounts (linked to BankAccount)
    # -----------------------------------

    @staticmethod
    def _serialize_upi(upi: UpiAccount) -> dict:
        return {
            "uuid": upi.uuid,
            "name": upi.name,
            "provider": upi.provider,
            "upi_id": upi.upi_id,
            "bank_account_uuid": upi.bank_account.uuid if upi.bank_account else "",
            "bank_name": upi.bank_account.bank_name if upi.bank_account else "",
            "bank_account_name": upi.bank_account.account_name if upi.bank_account else "",
            "is_active": upi.is_active,
            "created_at": upi.created_at,
        }

    def list_upi_accounts(self, db: Session, pump_id: int) -> list[dict]:
        items = db.scalars(
            select(UpiAccount)
            .where(UpiAccount.pump_id == pump_id, UpiAccount.is_active.is_(True))
            .order_by(UpiAccount.id.asc())
        ).all()
        return [self._serialize_upi(u) for u in items]

    def create_upi_account(
        self,
        db: Session,
        data: UpiAccountCreate,
        pump_id: int,
        actor_id: int | None = None,
    ) -> dict:
        bank = self.get_by_uuid(db, data.bank_account_uuid)
        upi = UpiAccount(
            name=data.name.strip(),
            provider=(data.provider or "PHONEPE").strip().upper(),
            upi_id=data.upi_id.strip() if data.upi_id else None,
            bank_account_id=bank.id,
            pump_id=pump_id,
        )
        db.add(upi)
        db.flush()
        db.refresh(upi)
        self.audit_service.log_action(
            db,
            action="Created UPI Account",
            target_table="upi_accounts",
            target_id=str(upi.id),
            actor_id=actor_id,
            new_values={
                "name": upi.name,
                "provider": upi.provider,
                "upi_id": upi.upi_id,
                "bank_account_uuid": bank.uuid,
            },
        )
        return self._serialize_upi(upi)

    def update_upi_account(
        self,
        db: Session,
        upi_uuid: str,
        data: UpiAccountUpdate,
        actor_id: int | None = None,
    ) -> dict:
        upi = db.scalars(
            select(UpiAccount).where(UpiAccount.uuid == upi_uuid, UpiAccount.is_active.is_(True))
        ).first()
        if upi is None:
            raise BankAccountNotFoundError(f"UPI account {upi_uuid} not found")

        if data.name is not None:
            upi.name = data.name.strip()
        if data.provider is not None:
            upi.provider = data.provider.strip().upper()
        if data.upi_id is not None:
            upi.upi_id = data.upi_id.strip() or None
        if data.bank_account_uuid is not None:
            bank = self.get_by_uuid(db, data.bank_account_uuid)
            upi.bank_account_id = bank.id

        db.flush()
        db.refresh(upi)
        self.audit_service.log_action(
            db,
            action="Updated UPI Account",
            target_table="upi_accounts",
            target_id=str(upi.id),
            actor_id=actor_id,
            new_values={
                "name": upi.name,
                "provider": upi.provider,
                "upi_id": upi.upi_id,
            },
        )
        return self._serialize_upi(upi)

    def delete_upi_account(
        self,
        db: Session,
        upi_uuid: str,
        actor_id: int | None = None,
    ) -> None:
        upi = db.scalars(
            select(UpiAccount).where(UpiAccount.uuid == upi_uuid, UpiAccount.is_active.is_(True))
        ).first()
        if upi is None:
            raise BankAccountNotFoundError(f"UPI account {upi_uuid} not found")
        upi.is_active = False
        db.flush()
        self.audit_service.log_action(
            db,
            action="Deleted UPI Account",
            target_table="upi_accounts",
            target_id=str(upi.id),
            actor_id=actor_id,
            old_values={"name": upi.name, "provider": upi.provider},
        )

    def get_upi_collection_summary(self, db: Session, pump_id: int, on_date: date) -> dict:
        """Aggregate UPI receipts for a given date grouped by UPI handle / linked bank."""
        upi_accounts = db.scalars(
            select(UpiAccount)
            .where(UpiAccount.pump_id == pump_id, UpiAccount.is_active.is_(True))
            .order_by(UpiAccount.id.asc())
        ).all()

        # Bucket key -> {upi_uuid, name, provider, bank_name, bank_account_name, amount, txn_count}
        buckets: dict[str, dict] = {}
        bank_to_upi: dict[int, UpiAccount] = {}
        for u in upi_accounts:
            buckets[u.uuid] = {
                "upi_uuid": u.uuid,
                "name": u.name,
                "provider": u.provider,
                "bank_name": u.bank_account.bank_name if u.bank_account else "",
                "bank_account_name": u.bank_account.account_name if u.bank_account else "",
                "amount": Decimal("0.00"),
                "quantity_liters": Decimal("0.000"),
                "txn_count": 0,
            }
            bank_to_upi.setdefault(u.bank_account_id, u)

        unassigned = {
            "upi_uuid": "unassigned",
            "name": "General / Unassigned UPI",
            "provider": "UPI",
            "bank_name": "",
            "bank_account_name": "",
            "amount": Decimal("0.00"),
            "quantity_liters": Decimal("0.000"),
            "txn_count": 0,
        }

        def _credit(bucket_key: str | None, amt: Decimal, qty: Decimal = Decimal("0.000")) -> None:
            if amt <= Decimal("0.00"):
                return
            target = buckets[bucket_key] if bucket_key and bucket_key in buckets else unassigned
            target["amount"] += amt
            if qty > Decimal("0.000"):
                target["quantity_liters"] += qty
            target["txn_count"] += 1

        # 1. Vouchers (UPI or SPLIT upi_amount)
        vouchers = db.scalars(
            select(Voucher).where(
                Voucher.pump_id == pump_id,
                Voucher.invoice_date == on_date,
                Voucher.is_active.is_(True),
                Voucher.payment_mode.in_([PaymentMode.UPI, PaymentMode.SPLIT]),
            )
        ).all()
        for v in vouchers:
            v_qty = Decimal(str(v.quantity_liters or "0.000"))
            if v.payment_mode == PaymentMode.UPI:
                amt = Decimal(str(v.total_amount or "0.00"))
                qty = v_qty
            else:
                amt = Decimal(str(v.upi_amount or "0.00"))
                total = Decimal(str(v.total_amount or "0.00"))
                qty = (v_qty * (amt / total)) if total > Decimal("0.00") else Decimal("0.000")
            v_rem = (v.remarks or "").strip()
            matched_upi = next(
                (u for u in upi_accounts if v_rem.startswith(f"{u.provider}:{u.name}")),
                None,
            )
            if matched_upi is None and v.bank_account_id:
                matched_upi = bank_to_upi.get(v.bank_account_id)
            _credit(matched_upi.uuid if matched_upi else None, amt, qty)

        # 2. Customer Payments (UPI or SPLIT bank_amount)
        payments = db.scalars(
            select(Payment).where(
                Payment.pump_id == pump_id,
                Payment.payment_date == on_date,
                Payment.is_active.is_(True),
                Payment.payment_mode.in_([PaymentMode.UPI, PaymentMode.SPLIT]),
            )
        ).all()
        for p in payments:
            amt = (
                Decimal(str(p.amount or "0.00"))
                if p.payment_mode == PaymentMode.UPI
                else Decimal(str(p.bank_amount or "0.00"))
            )
            ref = (p.reference_number or "").strip()
            matched_upi = next(
                (u for u in upi_accounts if ref.startswith(f"{u.provider}:{u.name}")),
                None,
            )
            if matched_upi is None and p.bank_account_id:
                matched_upi = bank_to_upi.get(p.bank_account_id)
            _credit(matched_upi.uuid if matched_upi else None, amt)

        # 3. Direct UPI Incomes (kind=INCOME, payment_mode=UPI)
        upi_incomes = db.scalars(
            select(Income).where(
                Income.pump_id == pump_id,
                Income.income_date == on_date,
                Income.is_active.is_(True),
                Income.kind == IncomeKind.INCOME,
                Income.payment_mode == PaymentMode.UPI,
            )
        ).all()
        for inc in upi_incomes:
            amt = Decimal(str(inc.amount or "0.00"))
            matched_upi = bank_to_upi.get(inc.bank_account_id) if inc.bank_account_id else None
            _credit(matched_upi.uuid if matched_upi else None, amt)

        items = [
            {
                **b,
                "amount": float(b["amount"].quantize(Decimal("0.01"))),
                "quantity_liters": float(b["quantity_liters"].quantize(Decimal("0.001"))),
            }
            for b in buckets.values()
        ]
        if unassigned["txn_count"] > 0 or not items:
            items.append(
                {
                    **unassigned,
                    "amount": float(unassigned["amount"].quantize(Decimal("0.01"))),
                    "quantity_liters": float(unassigned["quantity_liters"].quantize(Decimal("0.001"))),
                }
            )

        total_upi = round(sum(i["amount"] for i in items), 2)
        return {
            "date": on_date.isoformat(),
            "total_upi": total_upi,
            "items": items,
        }

    def match_day_closing(
        self,
        db: Session,
        pump_id: int,
        closing_date: date,
        bank_account_uuid: str | None = None,
    ) -> dict:
        """1-Click Match Day Closing: ensures UPI/Card/Cash Deposit from DayClosing
        are idempotently synced to the target or primary bank account."""
        from app.models.day_closing import DayClosing

        closing = db.scalar(
            select(DayClosing).where(
                DayClosing.pump_id == pump_id,
                DayClosing.closing_date == closing_date,
            )
        )
        if closing is None:
            return {"matched": False, "message": f"No Day Closing found for {closing_date}."}

        target_uuid = bank_account_uuid or closing.settlement_bank_account_uuid
        if not target_uuid:
            primary = db.scalars(
                select(BankAccount)
                .where(BankAccount.pump_id == pump_id, BankAccount.is_active.is_(True))
                .order_by(BankAccount.id.asc())
                .limit(1)
            ).first()
            if primary is None:
                return {"matched": False, "message": "No active Bank Account found."}
            target_uuid = str(primary.uuid)

        synced = 0
        digital_total = Decimal(str(closing.upi_sales or 0)) + Decimal(str(closing.card_sales or 0))
        if digital_total > Decimal("0.00"):
            self.sync_from_entity(
                db,
                bank_account_uuid=target_uuid,
                amount=digital_total,
                transaction_type="INCOME",
                transaction_date=closing_date,
                reference_number=f"DAYCLOSE-{closing.id}-DIGITAL",
                remarks=f"Matched Day Closing UPI+Card ({closing_date})",
                pump_id=pump_id,
            )
            synced += 1

        cash_dep = Decimal(str(closing.cash_deposited_to_bank or 0))
        if cash_dep > Decimal("0.00"):
            self.sync_from_entity(
                db,
                bank_account_uuid=target_uuid,
                amount=cash_dep,
                transaction_type="DEPOSIT",
                transaction_date=closing_date,
                reference_number=f"DAYCLOSE-{closing.id}-CASH",
                remarks=f"Matched Day Closing Cash Deposit ({closing_date})",
                pump_id=pump_id,
            )
            synced += 1

        db.commit()
        return {
            "matched": True,
            "closing_date": closing_date.isoformat(),
            "synced_entries": synced,
            "digital_amount": float(digital_total),
            "cash_deposit_amount": float(cash_dep),
        }
