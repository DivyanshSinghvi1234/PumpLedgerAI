import type { ReactNode } from "react";
import { PageTabs, type PageTabItem } from "./PageTabs";

interface HubHeaderProps<T extends string = string> {
  eyebrow?: string;
  title: string;
  description?: string;
  tabs: PageTabItem<T>[];
  activeTab: T;
  onTabChange: (tab: T) => void;
  dataTour?: string;
  /** Normal 40px primary button shown on desktop right of title; hidden on mobile when using FixedActionBar */
  action?: ReactNode;
}

/**
 * Boxless shared page header sitting directly on the light canvas.
 * - Mobile (< 768px): hides title (already shown in bottom nav); tabs sit directly under top bar.
 * - Desktop (>= 768px): title on left, optional 40px primary action on right, line tabs below.
 */
export function HubHeader<T extends string>({
  title,
  tabs,
  activeTab,
  onTabChange,
  dataTour,
  action,
}: HubHeaderProps<T>) {
  return (
    <header className="space-y-2 md:space-y-3">
      <div className="hidden md:flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight text-[#111827] truncate">
          {title}
        </h1>
        {action && <div className="shrink-0">{action}</div>}
      </div>

      <PageTabs<T>
        dataTour={dataTour}
        variant="line"
        tabs={tabs}
        activeTab={activeTab}
        onChange={onTabChange}
      />
    </header>
  );
}
