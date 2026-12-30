import { useState } from "react";
import { ChevronDown, ChevronUp, ImageIcon } from "lucide-react";

import type { Voucher } from "@/types/voucher";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { VoucherPaymentStatusBadge } from "./VoucherStatusBadge";
import { PaymentModeBadge } from "@/components/common/PaymentModeBadge";
import VoucherActions from "./VoucherActions";
import InvoiceImageDialog from "./InvoiceImageDialog";
import { invoiceImageUrl } from "../utils/invoiceImage";
import { formatCurrency } from "@/lib/utils";

interface Props {
  vouchers: Voucher[];
  canManage?: boolean;
  onEdit(voucher: Voucher): void;
  onDelete(voucher: Voucher): void;
  onSettle?(voucher: Voucher): void;
  onRepeat?(voucher: Voucher): void;
}

export default function VoucherTable({
  vouchers,
  canManage = true,
  onEdit,
  onDelete,
  onSettle,
  onRepeat,
}: Props) {

  const [imageVoucher, setImageVoucher] =
    useState<Voucher | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (vouchers.length === 0) {
    return (
      <div className="rounded-lg border border-border p-12 text-center text-muted-foreground">
        No vouchers found.
      </div>
    );
  }

  return (
    <>
    {/* Mobile Scannable Cards (< 768px) */}
    <div className="md:hidden space-y-3">
      {vouchers.map((voucher) => {
        const isExpanded = expandedId === voucher.uuid;
        return (
          <div
            key={voucher.uuid}
            className="surface-card p-3.5 space-y-2.5"
          >
            <button
              type="button"
              onClick={() => setExpandedId(isExpanded ? null : voucher.uuid)}
              className="w-full text-left flex items-start justify-between gap-3 min-h-[44px] cursor-pointer"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-xs font-bold text-ink">
                    #{voucher.invoice_number}
                  </span>
                  <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
                    {voucher.fuel_type}
                  </span>
                  {voucher.is_amount_mismatch && (
                    <span className="badge-warning rounded-full px-2 py-0.5 text-[10px] font-bold">
                      MISMATCH
                    </span>
                  )}
                </div>
                <p className="mt-1 truncate text-sm font-semibold text-ink">
                  {voucher.customer_name}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted tabular-nums">
                  <span>{Number(voucher.quantity_liters ?? 0).toFixed(2)} L</span>
                  <span>•</span>
                  <PaymentModeBadge mode={voucher.payment_mode} />
                  {voucher.vehicle_number && (
                    <span className="font-mono text-ink">• {voucher.vehicle_number}</span>
                  )}
                </div>
              </div>

              <div className="flex flex-col items-end gap-1 shrink-0">
                <span className="font-mono text-base font-bold text-ink tabular-nums">
                  {formatCurrency(Number(voucher.total_amount ?? 0))}
                </span>
                <div className="flex items-center gap-1.5">
                  <VoucherPaymentStatusBadge status={voucher.payment_status} />
                  {isExpanded ? (
                    <ChevronUp className="h-4 w-4 text-ink-muted" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-ink-muted" />
                  )}
                </div>
              </div>
            </button>

            {isExpanded && (
              <div className="pt-2.5 border-t border-hairline space-y-2.5 text-xs">
                <div className="grid grid-cols-2 gap-2 rounded-lg bg-surface-2/60 p-2.5">
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-ink-muted">Balance Due</span>
                    <p className="font-mono font-semibold text-ink tabular-nums">
                      {formatCurrency(Number(voucher.balance_due ?? 0))}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-ink-muted">Recorded</span>
                    <p className="text-ink tabular-nums">
                      {voucher.created_at
                        ? new Date(voucher.created_at).toLocaleString("en-GB", {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })
                        : "—"}
                    </p>
                  </div>
                </div>

                {voucher.payment_mode === "SPLIT" && (
                  <p className="text-[11px] text-ink-muted tabular-nums">
                    Cash: ₹{Number(voucher.cash_amount ?? 0).toFixed(0)} · UPI: ₹{Number(voucher.upi_amount ?? 0).toFixed(0)} · Card: ₹{Number(voucher.card_amount ?? 0).toFixed(0)} · Credit: ₹{Number(voucher.credit_amount ?? 0).toFixed(0)}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {voucher.image_path && (
                    <button
                      type="button"
                      onClick={() => setImageVoucher(voucher)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-surface-2 px-3 min-h-[44px] text-xs font-semibold text-ink cursor-pointer"
                    >
                      <ImageIcon className="h-4 w-4 text-fuel-amber" />
                      View Slip
                    </button>
                  )}
                  {canManage && onSettle && voucher.payment_status !== "PAID" && (
                    <button
                      type="button"
                      onClick={() => onSettle(voucher)}
                      className="inline-flex items-center justify-center rounded-lg text-xs font-semibold border border-emerald-500/30 bg-emerald-500/10 text-emerald-500 px-3 min-h-[44px] cursor-pointer"
                    >
                      Settle
                    </button>
                  )}
                  {voucher.customer_mobile && (
                    <a
                      href={`https://wa.me/${voucher.customer_mobile.replace(/[^0-9]/g, "")}?text=${encodeURIComponent(
                        `Dear Customer, here is your bill details:\nInvoice No: ${voucher.invoice_number}\nDate: ${voucher.invoice_date}\nAmount: ₹${voucher.total_amount}\nBalance Due: ₹${voucher.balance_due}\nThank you for your business!`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center rounded-lg text-xs font-semibold border border-green-500/30 bg-green-500/10 text-green-600 dark:text-green-400 px-3 min-h-[44px]"
                    >
                      WhatsApp
                    </a>
                  )}
                  {canManage && onRepeat && (
                    <button
                      type="button"
                      onClick={() => onRepeat(voucher)}
                      className="inline-flex items-center justify-center rounded-lg text-xs font-semibold border border-hairline bg-surface-2 text-ink-muted px-3 min-h-[44px] cursor-pointer"
                    >
                      Repeat
                    </button>
                  )}
                  <div className="ml-auto">
                    <VoucherActions
                      voucherId={voucher.uuid}
                      canManage={canManage}
                      onEdit={() => onEdit(voucher)}
                      onDelete={() => onDelete(voucher)}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>

    {/* Desktop Table (>= 768px) */}
    <div className="hidden md:block">
    <Table>

      <TableHeader>

        <TableRow>

          <TableHead>Invoice</TableHead>

          <TableHead>Customer</TableHead>

          <TableHead>Vehicle</TableHead>

          <TableHead>Fuel</TableHead>

          <TableHead>Amount</TableHead>

          <TableHead>Status</TableHead>

          <TableHead className="text-nowrap">Bill Date / Saved</TableHead>

          <TableHead className="w-20">
            Actions
          </TableHead>

        </TableRow>

      </TableHeader>

      <TableBody>
        {vouchers.map((voucher) => (
          <TableRow key={voucher.uuid} className="border-hairline pl-row transition-colors">
            <TableCell className="text-sm font-medium text-ink">
              <div className="flex items-center gap-2">
                <span>{voucher.invoice_number}</span>
                {voucher.image_path && (
                  <button
                    type="button"
                    title="View invoice image"
                    onClick={() => setImageVoucher(voucher)}
                    className="text-ink-subtle hover:text-fuel-amber transition cursor-pointer"
                  >
                    <ImageIcon size={14} />
                  </button>
                )}
              </div>
            </TableCell>

            <TableCell className="text-sm text-ink-muted">
              {voucher.customer_name ?? "—"}
            </TableCell>

            <TableCell className="text-sm text-ink-muted">
              {voucher.vehicle_number ?? "—"}
            </TableCell>

            <TableCell>
              <span className="inline-flex items-center gap-1.5 text-sm text-ink-muted">
                <span className={`h-1.5 w-1.5 rounded-full ${
                  voucher.fuel_type === "PETROL" ? "bg-petrol-blue" :
                  voucher.fuel_type === "DIESEL" ? "bg-diesel-amber" :
                  "bg-lube-emerald"
                }`} />
                {voucher.fuel_type}
              </span>
            </TableCell>

            <TableCell className="text-sm font-semibold text-ink font-mono pl-numeric">
              <div className="flex flex-col">
                <span>{formatCurrency(voucher.total_amount)}</span>
                <span className="text-[10px] text-slate-500 font-sans font-normal mt-0.5">
                  {voucher.payment_mode === "SPLIT" ? (
                    <span title={`Cash: ₹${voucher.cash_amount || 0}, UPI: ₹${voucher.upi_amount || 0}, Card: ₹${voucher.card_amount || 0}, Credit: ₹${voucher.credit_amount || 0}`}>
                      Split Mode
                    </span>
                  ) : (
                    voucher.payment_mode
                  )}
                </span>
                {voucher.is_amount_mismatch && (
                  <span className="text-[10px] text-amber-500 font-semibold uppercase tracking-wider mt-0.5" title="Quantity * Rate does not match Total Amount">
                    ⚠️ Mismatch
                  </span>
                )}
              </div>
            </TableCell>

            <TableCell>
              <VoucherPaymentStatusBadge status={voucher.payment_status} />
            </TableCell>

            <TableCell className="text-xs text-ink-muted whitespace-nowrap">
              {(() => {
                const savedLocalDate = voucher.created_at
                  ? (() => {
                      const d = new Date(voucher.created_at);
                      const y = d.getFullYear();
                      const m = String(d.getMonth() + 1).padStart(2, "0");
                      const day = String(d.getDate()).padStart(2, "0");
                      return `${y}-${m}-${day}`;
                    })()
                  : null;
                const dateDiffers =
                  Boolean(voucher.invoice_date) &&
                  Boolean(savedLocalDate) &&
                  voucher.invoice_date !== savedLocalDate;
                return (
                  <div className="flex flex-col">
                    <span
                      className={`font-semibold font-mono ${
                        dateDiffers ? "text-amber-600 dark:text-amber-400" : "text-ink"
                      }`}
                      title={
                        dateDiffers
                          ? "Bill date differs from the day this slip was saved"
                          : undefined
                      }
                    >
                      {dateDiffers ? "⚠️ " : ""}
                      {voucher.invoice_date
                        ? voucher.invoice_date.split("-").reverse().join("-")
                        : "—"}
                    </span>
                    <span className="text-[10px] text-ink-subtle">
                      Saved:{" "}
                      {voucher.created_at
                        ? new Date(voucher.created_at).toLocaleString("en-GB", {
                            dateStyle: "short",
                            timeStyle: "short",
                          })
                        : "—"}
                    </span>
                  </div>
                );
              })()}
            </TableCell>

            <TableCell>
              <div className="flex items-center gap-2">
                {canManage && onSettle && voucher.payment_status !== "PAID" && (
                  <button
                    type="button"
                    onClick={() => onSettle(voucher)}
                    className="inline-flex items-center justify-center rounded-lg text-xs font-semibold border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 h-8 px-2.5 transition-colors cursor-pointer"
                    title="Settle this voucher now"
                  >
                    Settle
                  </button>
                )}
                {voucher.customer_mobile && (
                  <a
                    href={`https://wa.me/${voucher.customer_mobile.replace(/[^0-9]/g, "")}?text=${encodeURIComponent(
                      `Dear Customer, here is your bill details:\nInvoice No: ${voucher.invoice_number}\nDate: ${voucher.invoice_date}\nAmount: ₹${voucher.total_amount}\nBalance Due: ₹${voucher.balance_due}\nThank you for your business!`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center rounded-lg text-xs font-semibold border border-green-200 bg-green-50 text-green-700 hover:bg-green-100 hover:text-green-800 h-8 px-2.5 transition-colors cursor-pointer"
                    title="Send WhatsApp Billing Link"
                  >
                    WhatsApp
                  </a>
                )}
                {canManage && onRepeat && (
                  <button
                    type="button"
                    onClick={() => onRepeat(voucher)}
                    className="inline-flex items-center justify-center rounded-lg text-xs font-semibold border border-hairline bg-surface-2 text-ink-muted hover:text-ink h-8 px-2 transition-colors cursor-pointer"
                    title="Repeat / Clone this voucher"
                  >
                    Repeat
                  </button>
                )}
                <VoucherActions
                  voucherId={voucher.uuid}
                  canManage={canManage}
                  onEdit={() => onEdit(voucher)}
                  onDelete={() => onDelete(voucher)}
                />
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>

    </Table>
    </div>

    <InvoiceImageDialog
      open={Boolean(imageVoucher)}
      onOpenChange={(o) => !o && setImageVoucher(null)}
      imageUrl={invoiceImageUrl(imageVoucher?.image_path)}
      invoiceNumber={imageVoucher?.invoice_number}
    />
    </>
  );
}