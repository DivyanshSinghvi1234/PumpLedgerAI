import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { PaymentModeBadge } from "@/components/common/PaymentModeBadge";
import type { Payment } from "../types/payment";

interface Props {
  payments: Payment[];
  canManage?: boolean;
  onDelete(payment: Payment): void;
}

export default function PaymentTable({
  payments,
  canManage = true,
  onDelete,
}: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (payments.length === 0) {
    return (
      <div className="rounded-lg border border-border p-12 text-center text-muted-foreground">
        No payments found.
      </div>
    );
  }

  return (
    <>
    {/* Mobile Scannable Cards (< 768px) */}
    <div className="md:hidden space-y-2.5">
      {payments.map((payment) => {
        const isExpanded = expandedId === payment.uuid;
        return (
          <div key={payment.uuid} className="surface-card p-3.5 space-y-2">
            <button
              type="button"
              onClick={() => setExpandedId(isExpanded ? null : payment.uuid)}
              className="w-full text-left flex items-center justify-between gap-3 min-h-[44px] cursor-pointer"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink">
                  {payment.customer_name}
                </p>
                <div className="mt-1 flex items-center gap-2 text-xs text-ink-muted tabular-nums">
                  <span>{payment.payment_date}</span>
                  <PaymentModeBadge mode={payment.payment_mode} />
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  +₹{Number(payment.amount ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                {isExpanded ? (
                  <ChevronUp className="h-4 w-4 text-ink-muted" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-ink-muted" />
                )}
              </div>
            </button>

            {isExpanded && (
              <div className="pt-2.5 border-t border-hairline flex items-center justify-between gap-3 text-xs">
                <span className="text-ink-muted">
                  Ref: <strong className="font-mono text-ink">{payment.reference_number ?? "—"}</strong>
                </span>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => onDelete(payment)}
                    className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 min-h-[44px] text-xs font-semibold text-red-500 cursor-pointer"
                  >
                    Delete
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>

    {/* Desktop Table (>= 768px) */}
    <div className="hidden md:block overflow-x-auto rounded-lg border border-border">
      <table className="min-w-full">
        <thead className="bg-muted">
          <tr>
            <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Date
            </th>

            <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Customer
            </th>

            <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Amount
            </th>

            <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Mode
            </th>

            <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Reference
            </th>

            {canManage && (
              <th className="px-4 py-3 text-center text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Actions
              </th>
            )}
          </tr>
        </thead>

        <tbody>
          {payments.map((payment) => (
            <tr
              key={payment.uuid}
              className="border-t border-border"
            >
              <td className="px-4 py-3">
                {payment.payment_date}
              </td>

              <td className="px-4 py-3 font-medium">
                {payment.customer_name}
              </td>

              <td className="px-4 py-3 text-right font-mono tabular-nums">
                ₹{Number(payment.amount ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </td>

              <td className="px-4 py-3">
                <PaymentModeBadge mode={payment.payment_mode} />
              </td>

              <td className="px-4 py-3">
                {payment.reference_number ?? "-"}
              </td>

              {canManage && (
                <td className="px-4 py-3 text-center">
                  <button
                    onClick={() =>
                      onDelete(payment)
                    }
                    className="rounded-md border border-red-300 px-3 py-1 text-sm text-red-600 hover:bg-red-50"
                  >
                    Delete
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}
