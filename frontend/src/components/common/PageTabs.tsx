import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface PageTabItem<T extends string = string> {
  key: T;
  label: string;
  icon?: ReactNode;
  /** Optional numeric or status badge (e.g. count: 24) */
  badge?: ReactNode;
  count?: number;
  dataTour?: string;
}

interface PageTabsProps<T extends string = string> {
  tabs: PageTabItem<T>[];
  activeTab: T;
  onChange: (key: T) => void;
  variant?: "underline" | "pill";
  dataTour?: string;
  className?: string;
}

/**
 * Unified tabs component across all hub pages.
 * - Desktop: clean underline border-b bar (or pill bar) with optional count badges.
 * - Mobile (< 768px): single-row horizontally scrollable pill strip with >= 44px touch targets.
 */
export function PageTabs<T extends string>({
  tabs,
  activeTab,
  onChange,
  variant = "underline",
  dataTour,
  className,
}: PageTabsProps<T>) {
  return (
    <div
      data-tour={dataTour}
      role="tablist"
      className={cn(
        "no-scrollbar flex items-center gap-1 overflow-x-auto max-w-full",
        variant === "underline"
          ? "rounded-xl border border-hairline bg-surface-2/70 p-1 md:rounded-none md:border-0 md:border-b md:border-hairline md:bg-transparent md:p-0 md:gap-5"
          : "rounded-xl border border-hairline bg-surface-2/85 p-1 sm:w-fit",
        className
      )}
    >
      {tabs.map((tab) => {
        const isActive = tab.key === activeTab;
        const countNode =
          tab.count !== undefined ? (
            <span
              className={cn(
                "rounded-full px-1.5 py-0.5 text-[10px] font-mono font-semibold tabular-nums",
                isActive
                  ? "bg-primary/15 text-primary"
                  : "bg-surface-3/80 text-ink-muted"
              )}
            >
              {tab.count}
            </span>
          ) : null;

        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            data-tour={tab.dataTour}
            onClick={() => onChange(tab.key)}
            className={cn(
              "relative flex shrink-0 items-center justify-center gap-2 whitespace-nowrap text-xs sm:text-[13px] transition-all cursor-pointer select-none min-h-[44px]",
              variant === "underline"
                ? cn(
                    "rounded-lg px-3.5 py-2 md:min-h-[40px] md:rounded-none md:px-1 md:py-2.5",
                    isActive
                      ? "bg-surface-1 text-ink font-semibold shadow-xs md:bg-transparent md:shadow-none md:text-primary"
                      : "text-ink-muted hover:text-ink font-medium"
                  )
                : cn(
                    "rounded-lg px-3.5 sm:min-h-[36px] py-2 sm:py-1.5",
                    isActive
                      ? "bg-[#2563EB] text-white font-semibold shadow-xs"
                      : "text-ink-muted hover:text-ink font-medium hover:bg-surface-1"
                  )
            )}
          >
            {tab.icon && (
              <span
                className={cn(
                  "shrink-0",
                  variant === "pill" && isActive
                    ? "text-white"
                    : isActive
                      ? "text-primary"
                      : "text-ink-subtle"
                )}
              >
                {tab.icon}
              </span>
            )}
            <span>{tab.label}</span>
            {countNode}
            {tab.badge}
            {isActive && variant === "underline" && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-primary hidden md:block"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
