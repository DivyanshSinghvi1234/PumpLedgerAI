import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, OctagonAlert } from "lucide-react";
import { cn } from "@/lib/utils";

export type BannerTone = "good" | "warning" | "problem" | "info";

export interface StatusBannerProps {
  tone: BannerTone;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

const TONE_MAP: Record<
  BannerTone,
  {
    container: string;
    prefix: string;
    Icon: typeof CheckCircle2;
  }
> = {
  good: {
    container: "bg-[#DCFCE7] border-[#15803D]/35 text-[#15803D]",
    prefix: "✓",
    Icon: CheckCircle2,
  },
  warning: {
    container: "bg-[#FEF3C7] border-[#92400E]/35 text-[#92400E]",
    prefix: "⚠",
    Icon: AlertTriangle,
  },
  problem: {
    container: "bg-[#FEE2E2] border-[#B91C1C]/35 text-[#B91C1C]",
    prefix: "⛔",
    Icon: OctagonAlert,
  },
  info: {
    container: "bg-[#DBEAFE] border-[#1D4ED8]/35 text-[#1D4ED8]",
    prefix: "",
    Icon: Info,
  },
};

/**
 * Semantic status banner combining icon, explicit word/symbol, and WCAG-contrast colors.
 */
export function StatusBanner({
  tone,
  title,
  description,
  action,
  className,
}: StatusBannerProps) {
  const cfg = TONE_MAP[tone];
  const Icon = cfg.Icon;

  return (
    <div
      role={tone === "problem" ? "alert" : "status"}
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 rounded-[14px] border px-4 py-3 text-base",
        cfg.container,
        className
      )}
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <Icon size={20} className="shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0">
          <p className="font-semibold leading-snug">
            {cfg.prefix ? `${cfg.prefix} ` : ""}
            {title}
          </p>
          {description && (
            <p className="mt-0.5 text-sm opacity-90 leading-snug">{description}</p>
          )}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
