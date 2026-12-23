import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface FixedActionBarProps {
  children: ReactNode;
  className?: string;
  /** When true (default), renders only on mobile (< 768px); desktop uses the header button. */
  mobileOnly?: boolean;
}

/**
 * Fixed bottom action bar (56px buttons) sitting directly above the 64px mobile bottom nav
 * with safe-area padding. Mobile-only by default so desktop pages keep a clean normal header button.
 */
export function FixedActionBar({
  children,
  className,
  mobileOnly = true,
}: FixedActionBarProps) {
  return (
    <div
      className={cn(
        "fixed inset-x-0 z-20 bottom-[calc(4rem+env(safe-area-inset-bottom))] border-t border-[#E2E0DA] bg-white px-3.5 py-2.5 shadow-[0_-4px_12px_rgba(17,24,39,0.06)] flex items-center gap-2 no-print",
        mobileOnly ? "md:hidden" : "md:sticky md:inset-x-auto md:bottom-0",
        className
      )}
    >
      {children}
    </div>
  );
}
