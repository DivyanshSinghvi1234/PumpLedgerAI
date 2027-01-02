import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { PaymentModeBadge } from "@/components/common/PaymentModeBadge";
import { formatCurrency, formatDateDDMMYYYY } from "@/lib/utils";
import type { Payment } from "../types/payment";

interface Props {
  payments: Payment[];
  interestByPaymentKey?: Map<string, number>;
  canManage?: boolean;
  onEdit?(payment: Payment): void;
  onDelete(payment: Payment): void;
}

export default function PaymentTable({
  payments,
  interestByPaymentKey,
  canManage = true,
  onEdit,
  onDelete,
}: Props) {
  const getInterest = (p: Payment) =>
    interestByPaymentKey?.get(`${p.payment_date}__${(p.customer_name || "").trim().toLowerCase()}`) ?? 0;
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (payments.length === 0) {
    return (
      <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-8 text-center text-sm text-[#4B5563]">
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
            <div key={payment.uuid} className="rounded-[14px] border border-[#D1D5DB] bg-white p-3.5 space-y-2">
              <button
                type="button"
                onClick={() => setExpandedId(isExpanded ? null : payment.uuid)}
                className="w-full text-left flex items-center justify-between gap-3 min-h-[44px] cursor-pointer"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[#111827]">
                    {payment.customer_name}
                  </p>
                  <div className="mt-1 flex items-center gap-2 text-xs text-[#4B5563] tabular-nums">
                    <span>{formatDateDDMMYYYY(payment.payment_date)}</span>
                    <PaymentModeBadge mode={payment.payment_mode} />
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <span className="block text-sm font-bold text-[#15803D] tabular-nums">
                      +{formatCurrency(payment.amount)}
                    </span>
                    {getInterest(payment) > 0 && (
                      <span className="block text-[11px] font-semibold text-[#92400E] tabular-nums">
                        +{formatCurrency(getInterest(payment))} int.
                      </span>
                    )}
                  </div>
                  {isExpanded ? (
                    <ChevronUp className="h-4 w-4 text-[#4B5563]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-[#4B5563]" />
                  )}
                </div>
              </button>

              {isExpanded && (
                <div className="pt-2.5 border-t border-[#E5E7EB] flex items-center justify-between gap-3 text-xs">
                  <span className="text-[#4B5563]">
                    Ref: <strong className="text-[#111827]">{payment.reference_number ?? "—"}</strong>
                  </span>
                  {canManage && (
                    <div className="flex items-center gap-2">
                      {onEdit && (
                        <button
                          type="button"
                          onClick={() => onEdit(payment)}
                          className="rounded-xl border border-[#D1D5DB] bg-white px-3 min-h-[44px] text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB] cursor-pointer"
                        >
                          Edit
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDelete(payment)}
                        className="rounded-xl border border-[#D1D5DB] bg-white px-3 min-h-[44px] text-xs font-semibold text-[#B91C1C] hover:bg-[#FEE2E2]/40 cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Desktop Table (>= 768px) */}
      <div className="hidden md:block overflow-x-auto rounded-[14px] border border-[#D1D5DB] bg-white">
        <table className="min-w-full">
          <thead className="bg-[#F9FAFB]">
            <tr className="border-b border-[#E5E7EB] text-xs text-[#4B5563]">
              <th className="px-4 py-3 text-left font-medium">Date</th>
              <th className="px-4 py-3 text-left font-medium">Customer</th>
              <th className="px-4 py-3 text-right font-medium">Amount</th>
              <th className="px-4 py-3 text-left font-medium">Mode</th>
              <th className="px-4 py-3 text-left font-medium">Reference</th>
              {canManage && (
                <th className="px-4 py-3 text-center font-medium">Actions</th>
              )}
            </tr>
          </thead>

          <tbody>
            {payments.map((payment) => (
              <tr
                key={payment.uuid}
                className="border-t border-[#E5E7EB] hover:bg-[#F9FAFB]/70"
              >
                <td className="px-4 py-3 text-sm tabular-nums text-[#111827] whitespace-nowrap">
                  {formatDateDDMMYYYY(payment.payment_date)}
                </td>

                <td className="px-4 py-3 text-sm font-medium text-[#111827]">
                  {payment.customer_name}
                </td>

                <td className="px-4 py-3 text-right text-sm font-semibold text-[#15803D] tabular-nums whitespace-nowrap">
                  <div>+{formatCurrency(payment.amount)}</div>
                  {getInterest(payment) > 0 && (
                    <div className="text-[11px] font-semibold text-[#92400E]">
                      +{formatCurrency(getInterest(payment))} int.
                    </div>
                  )}
                </td>

                <td className="px-4 py-3">
                  <PaymentModeBadge mode={payment.payment_mode} />
                </td>

                <td className="px-4 py-3 text-sm text-[#4B5563]">
                  {payment.reference_number ?? "—"}
                </td>

                {canManage && (
                  <td className="px-4 py-3 text-center whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      {onEdit && (
                        <button
                          type="button"
                          onClick={() => onEdit(payment)}
                          className="rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB] cursor-pointer"
                        >
                          Edit
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDelete(payment)}
                        className="rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEE2E2]/40 cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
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
