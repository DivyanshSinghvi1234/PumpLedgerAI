import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface HubTabItem<T extends string = string> {
  key: T;
  label: string;
  icon?: ReactNode;
  badge?: ReactNode;
  /** Optional tour target attribute */
  dataTour?: string;
}

interface HubTabsProps<T extends string = string> {
  tabs: HubTabItem<T>[];
  activeTab: T;
  onChange: (key: T) => void;
  dataTour?: string;
  className?: string;
}

/**
 * Shared segmented tab bar for hub pages.
 * Single-line labels, horizontal scroll with hidden scrollbar on narrow screens,
 * >= 44px touch targets on mobile, and a clear active indicator.
 */
export function HubTabs<T extends string>({
  tabs,
  activeTab,
  onChange,
  dataTour,
  className,
}: HubTabsProps<T>) {
  return (
    <div
      data-tour={dataTour}
      role="tablist"
      className={cn(
        "no-scrollbar flex items-center gap-1 overflow-x-auto rounded-xl border border-hairline bg-surface-2/85 p-1 sm:w-fit max-w-full",
        className
      )}
    >
      {tabs.map((tab) => {
        const isActive = tab.key === activeTab;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            data-tour={tab.dataTour}
            onClick={() => onChange(tab.key)}
            className={cn(
              "relative flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3.5 min-h-[44px] sm:min-h-[36px] py-2 sm:py-1.5 text-xs sm:text-[13px] font-medium transition-all cursor-pointer select-none",
              isActive
                ? "bg-surface-1 text-ink font-semibold shadow-sm ring-1 ring-hairline-strong"
                : "text-ink-muted hover:text-ink hover:bg-surface-1/40"
            )}
          >
            {tab.icon && (
              <span className={cn("shrink-0", isActive ? "text-amber-500 dark:text-amber-400" : "text-ink-subtle")}>
                {tab.icon}
              </span>
            )}
            <span>{tab.label}</span>
            {tab.badge}
            {isActive && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-3 bottom-0.5 h-[2px] rounded-full bg-amber-500/90"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
