import { cn, formatCurrency, formatWholeCurrency } from "@/lib/utils";

export interface MoneyTextProps {
  value: number | null | undefined;
  unit?: "INR" | "L";
  decimals?: boolean;
  isLoading?: boolean;
  isError?: boolean;
  colorBySign?: boolean;
  size?: "sm" | "md" | "kpi" | "closing";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<MoneyTextProps["size"]>, string> = {
  sm: "text-sm font-medium",
  md: "text-base font-semibold",
  kpi: "text-[28px] leading-tight font-bold",
  closing: "text-[36px] leading-tight font-bold",
};

/**
 * Displays money (en-IN INR) or litres (L) with tabular-nums and distinct loading/error/zero states.
 * Never renders ₹0 when data failed to load.
 */
export function MoneyText({
  value,
  unit = "INR",
  decimals = false,
  isLoading = false,
  isError = false,
  colorBySign = false,
  size = "md",
  className,
}: MoneyTextProps) {
  if (isLoading && (value === null || value === undefined)) {
    return (
      <span
        aria-busy="true"
        className={cn(
          "inline-block rounded bg-[#E5E7EB]/80 text-transparent animate-pulse select-none tabular-nums",
          SIZE_CLASSES[size],
          className
        )}
      >
        ₹00,000
      </span>
    );
  }

  if (isError || value === null || value === undefined || Number.isNaN(Number(value))) {
    return (
      <span
        className={cn(
          "tabular-nums text-[#4B5563]",
          SIZE_CLASSES[size],
          className
        )}
        title={isError ? "Data load nahi hua" : undefined}
      >
        —
      </span>
    );
  }

  const num = Number(value);
  const formatted =
    unit === "L"
      ? `${num.toLocaleString("en-IN", {
          minimumFractionDigits: decimals ? 2 : 0,
          maximumFractionDigits: decimals ? 2 : 1,
        })} L`
      : decimals
        ? formatCurrency(num)
        : formatWholeCurrency(num);

  const signColor = colorBySign
    ? num < 0
      ? "text-[#B91C1C]"
      : num > 0
        ? "text-[#15803D]"
        : "text-[#111827]"
    : "";

  return (
    <span className={cn("tabular-nums", SIZE_CLASSES[size], signColor, className)}>
      {formatted}
    </span>
  );
}
