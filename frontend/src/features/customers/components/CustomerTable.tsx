import { useState } from "react";
import { ChevronDown, ChevronUp, MessageCircle, Wallet } from "lucide-react";
import { StatusBadge } from "@/components/common/StatusBadge";
import { getWhatsAppShareUrl } from "@/lib/whatsapp";
import CustomerActions from "./CustomerActions";

import type { Customer } from "../types/customer";

interface Props {
  customers: Customer[];
  onViewLedger(customer: Customer): void;
  onEdit(customer: Customer): void;
  onDelete(customer: Customer): void;
}

export default function CustomerTable({
  customers,
  onViewLedger,
  onEdit,
  onDelete,
}: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  return (
    <>
    {/* Mobile Scannable Fintech Cards (< 768px) */}
    <div className="md:hidden space-y-2.5">
      {customers.map((customer) => {
        const isExpanded = expandedId === customer.uuid;
        const balance = Number(customer.outstanding_balance ?? 0);
        const creditLimit = Number(customer.credit_limit ?? 0);
        const utilPct = creditLimit > 0 ? Math.min(100, Math.round((Math.max(0, balance) / creditLimit) * 100)) : 0;
        const isOverLimit = creditLimit > 0 && balance > creditLimit;

        return (
          <div key={customer.uuid} className="surface-card p-3.5 space-y-2.5">
            <button
              type="button"
              onClick={() => setExpandedId(isExpanded ? null : customer.uuid)}
              className="w-full text-left flex items-center justify-between gap-3 min-h-[44px] cursor-pointer"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="truncate text-sm font-semibold text-ink">
                    {customer.name}
                  </span>
                  <StatusBadge
                    variant={customer.is_active ? (isOverLimit ? "OVERDUE" : "ACTIVE") : "INACTIVE"}
                    label={customer.is_active ? (isOverLimit ? "OVER LIMIT" : "ACTIVE") : "INACTIVE"}
                  />
                </div>
                <p className="mt-0.5 text-xs text-ink-muted font-mono tabular-nums">
                  {customer.customer_code} {customer.mobile ? `• ${customer.mobile}` : ""}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="text-right">
                  <span className="block text-[10px] uppercase tracking-wider text-ink-muted">
                    {balance > 0 ? "Due" : "Balance"}
                  </span>
                  <span
                    className={`font-mono text-sm font-bold tabular-nums ${
                      isOverLimit
                        ? "text-rose-500"
                        : balance > 0
                          ? "text-amber-600 dark:text-amber-400"
                          : "text-ink"
                    }`}
                  >
                    ₹{balance.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
                {isExpanded ? (
                  <ChevronUp className="h-4 w-4 text-ink-muted" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-ink-muted" />
                )}
              </div>
            </button>

            {creditLimit > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px] font-mono text-ink-muted tabular-nums">
                  <span>Credit Limit</span>
                  <span>
                    ₹{balance.toLocaleString("en-IN")} / ₹{creditLimit.toLocaleString("en-IN")} ({utilPct}%)
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                  <div
                    className={`h-full rounded-full transition-all ${
                      utilPct >= 95 ? "bg-rose-500" : utilPct >= 75 ? "bg-amber-500" : "bg-emerald-500"
                    }`}
                    style={{ width: `${utilPct}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => onViewLedger(customer)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-hairline bg-surface-2 min-h-[44px] px-3 text-xs font-semibold text-ink cursor-pointer"
              >
                <Wallet className="h-3.5 w-3.5 text-primary" />
                Ledger / Pay
              </button>
              {customer.mobile && balance > 0 && (
                <a
                  href={getWhatsAppShareUrl(
                    customer.mobile,
                    `Dear ${customer.name}, your current fuel ledger balance is ₹${balance.toLocaleString("en-IN", { minimumFractionDigits: 2 })}. Kindly clear at your earliest convenience.`
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 min-h-[44px] px-3 text-xs font-semibold text-emerald-600 dark:text-emerald-400"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  Remind
                </a>
              )}
            </div>

            {isExpanded && (
              <div className="pt-2.5 border-t border-hairline space-y-2.5 text-xs">
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-ink-muted">
                  <span>GST: <strong className="text-ink font-mono">{customer.gst_number || "—"}</strong></span>
                  <span>Mobile: <strong className="text-ink font-mono">{customer.mobile || "—"}</strong></span>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <CustomerActions
                    onViewLedger={() => onViewLedger(customer)}
                    onEdit={() => onEdit(customer)}
                    onDelete={() => onDelete(customer)}
                  />
                </div>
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
              Code
            </th>

            <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Name
            </th>

            <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Mobile
            </th>

            <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
              GST
            </th>

            <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Outstanding
            </th>

            <th className="px-4 py-3 text-center text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Status
            </th>

            <th className="px-4 py-3 text-center text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Actions
            </th>
          </tr>
        </thead>

        <tbody>
          {customers.map((customer) => (
            <tr
              key={customer.uuid}
              className="border-t border-border"
            >
              <td className="px-4 py-3">
                {customer.customer_code}
              </td>

              <td className="px-4 py-3">
                {customer.name}
              </td>

              <td className="px-4 py-3">
                {customer.mobile}
              </td>

              <td className="px-4 py-3">
                {customer.gst_number}
              </td>

              <td className="px-4 py-3 text-right font-mono tabular-nums">
                ₹
                {Number(
                  customer.outstanding_balance ?? 0
                ).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </td>

              <td className="px-4 py-3 text-center">
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ${
                    customer.is_active
                      ? "badge-success"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {customer.is_active ? "Active" : "Inactive"}
                </span>
              </td>

              <td className="px-4 py-3">
                <CustomerActions
                  onViewLedger={() =>
                    onViewLedger(customer)
                  }
                  onEdit={() =>
                    onEdit(customer)
                  }
                  onDelete={() =>
                    onDelete(customer)
                  }
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}