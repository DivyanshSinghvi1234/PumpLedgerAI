import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface PageTabItem<T extends string = string> {
  key: T;
  label: string;
  /** Kept optional for backwards compatibility; text-only line tabs do not render icons. */
  icon?: ReactNode;
  badge?: ReactNode;
  count?: number;
  dataTour?: string;
}

interface PageTabsProps<T extends string = string> {
  tabs: PageTabItem<T>[];
  activeTab: T;
  onChange: (key: T) => void;
  variant?: "line" | "underline";
  dataTour?: string;
  className?: string;
}

/**
 * Shared text-only line tabs sitting directly on the page canvas.
 * - Height: 44px, text: 16px semibold, no background/border/shadow/pill/icons.
 * - Active: #C2410C text with 3px bottom underline in #C2410C.
 * - Inactive: #4B5563 text.
 * - Full-row 1px #E2E0DA bottom divider line.
 * - Mobile: tabs share the row equally. Desktop: left-aligned with 24px gaps.
 */
export function PageTabs<T extends string>({
  tabs,
  activeTab,
  onChange,
  dataTour,
  className,
}: PageTabsProps<T>) {
  const sharesRowEqually = tabs.length <= 3;

  return (
    <div
      data-tour={dataTour}
      role="tablist"
      className={cn(
        "no-scrollbar flex w-full items-stretch border-b border-[#E2E0DA]",
        sharesRowEqually ? "md:gap-6" : "overflow-x-auto gap-6",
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
              "relative h-[44px] inline-flex items-center justify-center whitespace-nowrap text-[16px] font-semibold transition-colors cursor-pointer select-none bg-transparent border-0 shadow-none px-1",
              sharesRowEqually ? "flex-1 md:flex-none" : "shrink-0",
              isActive ? "text-[#C2410C]" : "text-[#4B5563] hover:text-[#111827]"
            )}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span className="ml-1.5 text-xs font-semibold tabular-nums text-[#4B5563]">
                ({tab.count})
              </span>
            )}
            {tab.badge}
            {isActive && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-[-1px] left-0 right-0 h-[3px] bg-[#C2410C]"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
