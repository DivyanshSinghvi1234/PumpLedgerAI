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
    <section className="rounded-[14px] border border-[#E5E7EB] bg-white shadow-[0_1px_3px_rgba(17,24,39,0.04)] overflow-hidden">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white border-b border-[#F3F4F6] px-4 py-3.5 sm:px-5 sm:py-4">
        <div className="min-w-0 space-y-1">
          <p className="pl-micro-label font-mono text-[#F97316]">{eyebrow}</p>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#111827]">
              {title}
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-[#6B7280] max-w-2xl">
            {description}
          </p>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>

      <div className="px-3 py-2.5 sm:px-5 bg-[#FAFAFB]">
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
