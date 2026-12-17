import { cn } from "@/lib/utils";
import { MoneyText } from "./MoneyText";

export interface TankGaugeProps {
  name: string;
  fuelLabel: string;
  currentLiters: number | null;
  capacityLiters: number;
  daysRemaining?: number | null;
  lastDipTime?: string | null;
  onOrder?: () => void;
  className?: string;
}

/**
 * Visual vertical fuel tank gauge with stock days remaining and reorder button.
 */
export function TankGauge({
  name,
  fuelLabel,
  currentLiters,
  capacityLiters,
  daysRemaining,
  lastDipTime,
  onOrder,
  className,
}: TankGaugeProps) {
  const safeCap = Math.max(1, Number(capacityLiters ?? 1));
  const safeStock = Math.max(0, Number(currentLiters ?? 0));
  const pct =
    currentLiters === null || currentLiters === undefined
      ? 0
      : Math.min(100, Math.round((safeStock / safeCap) * 100));

  const isLow = currentLiters !== null && pct <= 20;
  const fillColor = isLow
    ? "bg-[#B91C1C]"
    : pct <= 40
      ? "bg-[#F59E0B]"
      : "bg-[#15803D]";

  return (
    <div
      className={cn(
        "rounded-[14px] border border-[#D1D5DB] bg-white p-4 flex items-stretch gap-4 shadow-2xs",
        className
      )}
    >
      {/* Vertical tank tube */}
      <div
        className="relative w-12 shrink-0 rounded-[12px] border border-[#D1D5DB] bg-[#F5F6F8] overflow-hidden flex flex-col justify-end"
        aria-label={`${name} fill ${pct}%`}
      >
        <div
          className={cn("w-full transition-all duration-300", fillColor)}
          style={{ height: `${pct}%` }}
        />
        <span className="absolute inset-0 flex items-center justify-center text-xs font-bold text-[#111827] drop-shadow-2xs tabular-nums">
          {currentLiters === null ? "—" : `${pct}%`}
        </span>
      </div>

      {/* Details */}
      <div className="min-w-0 flex-1 flex flex-col justify-between gap-2">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-[#111827] truncate">{name}</h3>
            <span className="rounded-full bg-[#FFF7ED] px-2.5 py-0.5 text-xs font-semibold text-[#C2410C]">
              {fuelLabel}
            </span>
          </div>

          <div className="mt-1 flex items-baseline gap-1.5">
            <MoneyText value={currentLiters} unit="L" size="kpi" />
            <span className="text-xs text-[#4B5563] tabular-nums">
              / {safeCap.toLocaleString("en-IN")} L
            </span>
          </div>

          <div className="mt-1 text-sm text-[#4B5563] space-y-0.5">
            {daysRemaining !== null && daysRemaining !== undefined && (
              <p className={isLow ? "font-semibold text-[#B91C1C]" : ""}>
                lagbhag {Number(daysRemaining).toFixed(1)} din ka stock
              </p>
            )}
            {lastDipTime && (
              <p className="text-xs text-[#4B5563]">Last dip: {lastDipTime}</p>
            )}
          </div>
        </div>

        {onOrder && (
          <button
            type="button"
            onClick={onOrder}
            className="min-h-[48px] w-full rounded-[12px] border border-[#C2410C] bg-[#FFF7ED] px-3 text-sm font-bold text-[#C2410C] hover:bg-[#FFEDD5] transition cursor-pointer"
          >
            Order karein
          </button>
        )}
      </div>
    </div>
  );
}
