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
  const upperFuel = fuelLabel.toUpperCase();
  const barGradient = isLow
    ? "from-rose-700 via-rose-600 to-red-400"
    : upperFuel.includes("HSD") || upperFuel.includes("DIESEL")
      ? "from-amber-700 via-amber-500 to-yellow-300"
      : upperFuel.includes("XP") || upperFuel.includes("SPEED")
        ? "from-violet-700 via-purple-500 to-fuchsia-300"
        : upperFuel.includes("MS") || upperFuel.includes("PETROL")
          ? "from-blue-700 via-blue-500 to-sky-300"
          : pct <= 40
            ? "from-amber-600 via-amber-500 to-yellow-300"
            : "from-emerald-700 via-emerald-500 to-teal-300";

  return (
    <div
      className={cn(
        "rounded-[14px] border border-[#D1D5DB] bg-white p-4 flex flex-col gap-3 shadow-2xs",
        className
      )}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-bold text-[#111827] truncate">{name}</h3>
        <span className="rounded-full bg-[#FFF7ED] px-2.5 py-0.5 text-xs font-semibold text-[#C2410C] shrink-0">
          {fuelLabel}
        </span>
      </div>

      {/* Animated Cutaway Tank Cylinder (reuses .animate-wave-drift from index.css) */}
      <div
        className={cn(
          "relative h-24 w-full overflow-hidden rounded-2xl border bg-slate-100",
          isLow ? "border-rose-400" : "border-[#D1D5DB]"
        )}
        aria-label={`${name} fill ${pct}%`}
      >
        {/* Subtle level ticks */}
        <div className="pointer-events-none absolute inset-x-0 top-1/4 border-t border-dashed border-slate-400/35" />
        <div className="pointer-events-none absolute inset-x-0 top-2/4 border-t border-dashed border-slate-400/35" />
        <div className="pointer-events-none absolute inset-x-0 top-3/4 border-t border-dashed border-slate-400/35" />

        {/* Liquid fill with drifting wave crest */}
        <div
          className={cn(
            "absolute bottom-0 left-0 right-0 bg-gradient-to-t opacity-90 transition-all duration-700 ease-out",
            barGradient
          )}
          style={{ height: `${pct}%` }}
        >
          {pct > 0 && pct < 100 && (
            <>
              <div className="animate-wave-drift absolute -top-2 left-0 w-[140%] h-4 rounded-[100%] bg-white/35" />
              <div
                className="animate-wave-drift absolute -top-1.5 -left-1/4 w-[140%] h-3 rounded-[100%] bg-white/20"
                style={{ animationDelay: "-3s" }}
              />
            </>
          )}
        </div>

        {/* Overlay readout */}
        <div className="relative z-10 flex h-full flex-col items-center justify-center text-center drop-shadow-xs">
          <span
            className={cn(
              "text-2xl font-black tabular-nums",
              isLow ? "text-[#B91C1C] animate-pulse" : "text-[#111827]"
            )}
          >
            {currentLiters === null ? "—" : `${pct}%`}
          </span>
          <span className="text-xs font-bold text-[#111827]/90 tabular-nums">
            <MoneyText value={currentLiters} unit="L" size="sm" /> /{" "}
            {safeCap.toLocaleString("en-IN")} L
          </span>
        </div>
      </div>

      {/* Details & Action */}
      <div className="flex flex-col gap-2">
        <div className="text-sm text-[#4B5563] space-y-0.5">
          {daysRemaining !== null && daysRemaining !== undefined && (
            <p className={isLow ? "font-semibold text-[#B91C1C]" : ""}>
              approx. {Number(daysRemaining).toFixed(1)} days of stock
            </p>
          )}
          {lastDipTime && (
            <p className="text-xs text-[#4B5563]">Last dip: {lastDipTime}</p>
          )}
        </div>

        {onOrder && (
          <button
            type="button"
            onClick={onOrder}
            className="min-h-[48px] w-full rounded-[12px] border border-[#C2410C] bg-[#FFF7ED] px-3 text-sm font-bold text-[#C2410C] hover:bg-[#FFEDD5] transition cursor-pointer"
          >
            Order Fuel
          </button>
        )}
      </div>
    </div>
  );
}
