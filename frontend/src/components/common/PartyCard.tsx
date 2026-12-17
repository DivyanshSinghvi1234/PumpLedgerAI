import { MessageCircle, Phone } from "lucide-react";
import { cn } from "@/lib/utils";
import { MoneyText } from "./MoneyText";

export interface PartyCardProps {
  name: string;
  phone?: string | null;
  balance: number | null;
  creditLimit?: number | null;
  overdueDays?: number | null;
  onGiveCredit?: () => void;
  onReceivePayment?: () => void;
  whatsappHref?: string;
  onOpenDetail?: () => void;
  className?: string;
}

/**
 * Khata-style credit party card: name, phone, overdue age, large ₹ baaki, limit bar, and quick actions.
 */
export function PartyCard({
  name,
  phone,
  balance,
  creditLimit,
  overdueDays,
  onGiveCredit,
  onReceivePayment,
  whatsappHref,
  onOpenDetail,
  className,
}: PartyCardProps) {
  const safeBalance = Number(balance ?? 0);
  const isAdvance = safeBalance < 0;
  const displayAmount = Math.abs(safeBalance);
  const safeLimit = Number(creditLimit ?? 0);
  const limitPct =
    safeLimit > 0 ? Math.min(100, Math.max(0, Math.round((Math.max(0, safeBalance) / safeLimit) * 100))) : 0;
  const overLimit = safeLimit > 0 && safeBalance > safeLimit;
  const isOverdue = overdueDays !== null && overdueDays !== undefined && overdueDays > 0;

  return (
    <div
      className={cn(
        "rounded-[14px] border border-[#D1D5DB] bg-white p-4 shadow-2xs space-y-3",
        className
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {onOpenDetail ? (
            <button
              type="button"
              onClick={onOpenDetail}
              className="text-left text-lg font-bold text-[#111827] hover:text-[#C2410C] truncate block cursor-pointer"
            >
              {name}
            </button>
          ) : (
            <h3 className="text-lg font-bold text-[#111827] truncate">{name}</h3>
          )}

          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[#4B5563]">
            {phone && (
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Phone size={13} aria-hidden="true" />
                {phone}
              </span>
            )}
            {overdueDays !== null && overdueDays !== undefined && overdueDays > 0 && (
              <span
                className={cn(
                  "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
                  overdueDays >= 30
                    ? "bg-[#FEE2E2] text-[#B91C1C]"
                    : "bg-[#FEF3C7] text-[#92400E]"
                )}
              >
                {overdueDays}d overdue
              </span>
            )}
          </div>
        </div>

        <div className="text-right shrink-0">
          <p className="text-xs font-medium text-[#4B5563]">
            {isAdvance ? "Advance" : "Due"}
          </p>
          <MoneyText
            value={displayAmount}
            size="kpi"
            className={!isAdvance && (isOverdue || overLimit) ? "text-[#B91C1C]" : "text-[#111827]"}
          />
        </div>
      </div>

      {safeLimit > 0 && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs text-[#4B5563]">
            <span>Limit: <MoneyText value={safeLimit} size="sm" /></span>
            <span className={overLimit ? "font-bold text-[#B91C1C]" : ""}>
              {overLimit ? "⛔ Over limit" : `${limitPct}%`}
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-[#F3F4F6] overflow-hidden">
            <div
              className={cn(
                "h-full rounded-full transition-all",
                overLimit ? "bg-[#B91C1C]" : limitPct >= 80 ? "bg-[#F59E0B]" : "bg-[#15803D]"
              )}
              style={{ width: `${limitPct}%` }}
            />
          </div>
        </div>
      )}

      {(onGiveCredit || onReceivePayment || whatsappHref) && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {onGiveCredit && (
            <button
              type="button"
              onClick={onGiveCredit}
              className="flex-1 min-h-[48px] rounded-[12px] bg-[#FEE2E2] text-[#B91C1C] border border-[#B91C1C]/25 px-3 text-sm font-bold hover:bg-[#FECACA] transition cursor-pointer"
            >
              Give Credit
            </button>
          )}
          {onReceivePayment && (
            <button
              type="button"
              onClick={onReceivePayment}
              className="flex-1 min-h-[48px] rounded-[12px] bg-[#15803D] text-white px-3 text-sm font-bold hover:bg-[#166534] transition cursor-pointer"
            >
              Receive Payment
            </button>
          )}
          {whatsappHref && (
            <a
              href={whatsappHref}
              target="_blank"
              rel="noreferrer"
              aria-label={`WhatsApp reminder for ${name}`}
              className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-[12px] border border-[#D1D5DB] bg-white text-[#111827] px-3 text-sm font-bold hover:bg-[#F9FAFB] transition"
            >
              <MessageCircle size={18} aria-hidden="true" />
            </a>
          )}
        </div>
      )}
    </div>
  );
}
