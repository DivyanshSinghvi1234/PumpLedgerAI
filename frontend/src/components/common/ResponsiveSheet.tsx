import { useEffect, useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

function useIsMobile(breakpoint = 768) {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth < breakpoint : false
  );

  useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${breakpoint - 1}px)`);
    const update = () => setIsMobile(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, [breakpoint]);

  return isMobile;
}

interface ResponsiveSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  /** Desktop dialog max-width / className */
  dialogClassName?: string;
  /** Mobile bottom sheet className */
  sheetClassName?: string;
  /** Hide default header when caller renders custom header */
  hideHeader?: boolean;
}

/**
 * Renders a slide-up bottom sheet (with safe-area padding) on mobile (< 768px)
 * and a centered modal Dialog on desktop (>= 768px).
 */
export function ResponsiveSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  dialogClassName,
  sheetClassName,
  hideHeader = false,
}: ResponsiveSheetProps) {
  const isMobile = useIsMobile();

  if (isMobile) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          className={cn("bg-card px-4 pt-1", sheetClassName)}
        >
          {!hideHeader && (title || description) && (
            <SheetHeader className="px-0 pt-2 pb-1 text-left">
              {title && <SheetTitle className="text-base font-semibold text-ink">{title}</SheetTitle>}
              {description && <SheetDescription className="text-xs text-ink-muted">{description}</SheetDescription>}
            </SheetHeader>
          )}
          <div className="pb-2">{children}</div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn("max-w-2xl bg-card p-6 shadow-xl", dialogClassName)}>
        {!hideHeader && (title || description) && (
          <DialogHeader className="mb-3">
            {title && <DialogTitle className="text-xl font-semibold">{title}</DialogTitle>}
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
        )}
        {children}
      </DialogContent>
    </Dialog>
  );
}
