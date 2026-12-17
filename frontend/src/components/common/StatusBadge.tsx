import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type StatusVariant =
  | "LOCKED"
  | "OPEN"
  | "PAID"
  | "PARTIAL"
  | "DUE"
  | "OVERDUE"
  | "SHORTAGE"
  | "EXCESS"
  | "VARIANCE"
  | "SYNCED"
  | "MATCHED"
  | "REVIEW"
  | "ACTIVE"
  | "INACTIVE";

const VARIANT_STYLES: Record<
  StatusVariant,
  { badgeClass: string; defaultLabel: string; dotClass?: string }
> = {
  LOCKED: {
    badgeClass: "bg-slate-500/12 text-slate-700 dark:text-slate-300 border-slate-500/30",
    defaultLabel: "LOCKED",
    dotClass: "bg-slate-500",
  },
  OPEN: {
    badgeClass: "badge-info",
    defaultLabel: "OPEN",
    dotClass: "bg-blue-500",
  },
  PAID: {
    badgeClass: "badge-success",
    defaultLabel: "PAID",
    dotClass: "bg-emerald-500",
  },
  PARTIAL: {
    badgeClass: "badge-warning",
    defaultLabel: "PARTIAL",
    dotClass: "bg-amber-500",
  },
  DUE: {
    badgeClass: "badge-warning",
    defaultLabel: "DUE",
    dotClass: "bg-amber-500",
  },
  OVERDUE: {
    badgeClass: "badge-error",
    defaultLabel: "OVERDUE",
    dotClass: "bg-rose-500",
  },
  SHORTAGE: {
    badgeClass: "badge-error",
    defaultLabel: "SHORTAGE",
    dotClass: "bg-rose-500",
  },
  EXCESS: {
    badgeClass: "badge-warning",
    defaultLabel: "EXCESS",
    dotClass: "bg-amber-500",
  },
  VARIANCE: {
    badgeClass: "badge-warning",
    defaultLabel: "VARIANCE",
    dotClass: "bg-amber-500",
  },
  SYNCED: {
    badgeClass: "badge-success",
    defaultLabel: "SYNCED",
    dotClass: "bg-emerald-500",
  },
  MATCHED: {
    badgeClass: "badge-success",
    defaultLabel: "MATCHED",
    dotClass: "bg-emerald-500",
  },
  REVIEW: {
    badgeClass: "badge-warning",
    defaultLabel: "NEEDS REVIEW",
    dotClass: "bg-amber-500",
  },
  ACTIVE: {
    badgeClass: "badge-success",
    defaultLabel: "ACTIVE",
    dotClass: "bg-emerald-500",
  },
  INACTIVE: {
    badgeClass: "bg-muted text-muted-foreground border-hairline",
    defaultLabel: "INACTIVE",
    dotClass: "bg-ink-subtle",
  },
};

interface StatusBadgeProps {
  variant: StatusVariant;
  /** Explicit label or formatted sign text (e.g. "SHORTAGE -₹240") */
  label?: ReactNode;
  showDot?: boolean;
  className?: string;
}

/**
 * Standardized semantic pill pairing color, 1px matching border, and explicit label/sign.
 */
export function StatusBadge({
  variant,
  label,
  showDot = false,
  className,
}: StatusBadgeProps) {
  const cfg = VARIANT_STYLES[variant];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider tabular-nums whitespace-nowrap",
        cfg.badgeClass,
        className
      )}
    >
      {showDot && cfg.dotClass && (
        <span className={cn("h-1.5 w-1.5 rounded-full shrink-0", cfg.dotClass)} aria-hidden="true" />
      )}
      <span>{label ?? cfg.defaultLabel}</span>
    </span>
  );
}
