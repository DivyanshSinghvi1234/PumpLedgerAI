from __future__ import annotations

from datetime import date
from decimal import Decimal

from sqlalchemy import (
    Date,
    Enum as SqlEnum,
    ForeignKey,
    Numeric,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.enums import PaymentMode, TallyStatus
from app.database.base import Base
from app.database.mixins import (
    ActiveMixin,
    IDMixin,
    TimestampMixin,
    UUIDMixin,
    PumpScopedMixin,
)


class Payment(
    Base,
    IDMixin,
    UUIDMixin,
    TimestampMixin,
    ActiveMixin,
    PumpScopedMixin,
):
    __tablename__ = "payments"

    __table_args__ = (
        UniqueConstraint(
            "pump_id",
            "idempotency_key",
            name="uq_payment_pump_idempotency",
        ),
    )

    # ======================================================
    # Customer Reference
    # ======================================================

    customer_id: Mapped[int] = mapped_column(
        ForeignKey("customers.id"),
        nullable=False,
        index=True,
    )

    customer = relationship(
        "Customer",
        back_populates="payments",
    )

    settlements = relationship(
        "VoucherSettlement",
        back_populates="payment",
        cascade="all, delete-orphan",
    )

    # ======================================================
    # Payment Details
    # ======================================================

    amount: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
    )

    payment_mode: Mapped[PaymentMode] = mapped_column(
        SqlEnum(PaymentMode),
        nullable=False,
    )

    cash_amount: Mapped[Decimal | None] = mapped_column(
        Numeric(12, 2),
        nullable=True,
    )

    bank_amount: Mapped[Decimal | None] = mapped_column(
        Numeric(12, 2),
        nullable=True,
    )

    payment_date: Mapped[date] = mapped_column(
        Date,
        nullable=False,
        index=True,
    )

    bank_account_id: Mapped[int | None] = mapped_column(
        ForeignKey("bank_accounts.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    bank_account = relationship("BankAccount")

    employee_id: Mapped[int | None] = mapped_column(
        ForeignKey("employees.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    employee = relationship("Employee")

    # Optional external reference (UPI txn id, cheque number, etc.)
    reference_number: Mapped[str | None] = mapped_column(
        String(50),
        nullable=True,
    )


    remarks: Mapped[str | None] = mapped_column(
        String(500),
        nullable=True,
    )

    tally_status: Mapped[TallyStatus] = mapped_column(
        SqlEnum(TallyStatus),
        default=TallyStatus.PENDING,
        nullable=False,
    )

    idempotency_key: Mapped[str | None] = mapped_column(
        String(64),
        nullable=True,
        index=True,
    )

    def __repr__(self) -> str:
        return (
            f"<Payment("
            f"amount={self.amount}, "
            f"mode='{self.payment_mode}'"
            f")>"
        )
