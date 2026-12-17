import type { ReactNode } from "react";
import { PageTabs, type PageTabItem } from "./PageTabs";

interface HubHeaderProps<T extends string = string> {
  eyebrow: string;
  title: string;
  description: string;
  tabs: PageTabItem<T>[];
  activeTab: T;
  onTabChange: (tab: T) => void;
  dataTour?: string;
  action?: ReactNode;
}

/**
 * Unified Mercury / Linear-style workspace header band combining
 * eyebrow breadcrumb, title, optional right action, and segmented PageTabs.
 */
export function HubHeader<T extends string>({
  eyebrow,
  title,
  description,
  tabs,
  activeTab,
  onTabChange,
  dataTour,
  action,
}: HubHeaderProps<T>) {
  return (
    <section className="surface-card overflow-hidden">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-surface-2/60 border-b border-hairline px-4 py-3.5 sm:px-5 sm:py-4">
        <div className="min-w-0 space-y-1">
          <p className="pl-micro-label font-mono text-primary">{eyebrow}</p>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink">
              {title}
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-ink-muted max-w-2xl">
            {description}
          </p>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>

      <div className="px-3 py-2.5 sm:px-5">
        <PageTabs<T>
          dataTour={dataTour}
          variant="pill"
          tabs={tabs}
          activeTab={activeTab}
          onChange={onTabChange}
        />
      </div>
    </section>
  );
}
