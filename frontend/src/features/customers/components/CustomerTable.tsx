import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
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
    {/* Mobile Scannable Cards (< 768px) */}
    <div className="md:hidden space-y-2.5">
      {customers.map((customer) => {
        const isExpanded = expandedId === customer.uuid;
        const balance = Number(customer.outstanding_balance ?? 0);
        return (
          <div key={customer.uuid} className="surface-card p-3.5 space-y-2">
            <button
              type="button"
              onClick={() => setExpandedId(isExpanded ? null : customer.uuid)}
              className="w-full text-left flex items-center justify-between gap-3 min-h-[44px] cursor-pointer"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-semibold text-ink">
                    {customer.name}
                  </span>
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                      customer.is_active
                        ? "badge-success"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {customer.is_active ? "Active" : "Inactive"}
                  </span>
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
                      balance > 0 ? "text-amber-600 dark:text-amber-400" : "text-ink"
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