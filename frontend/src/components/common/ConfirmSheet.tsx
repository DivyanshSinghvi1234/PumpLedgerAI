import type { ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { BigButton } from "./BigButton";
import { StatusBanner, type BannerTone } from "./StatusBanner";

export interface ConfirmSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  consequenceNote?: string;
  tone?: BannerTone;
  confirmLabel?: string;
  cancelLabel?: string;
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
  children?: ReactNode;
}

/**
 * Confirmation sheet reserved for money, stock, and day-closing actions.
 * States clearly what will happen and how to reverse it.
 */
export function ConfirmSheet({
  open,
  onOpenChange,
  title,
  description,
  consequenceNote,
  tone = "warning",
  confirmLabel = "Pakka karein",
  cancelLabel = "Wapas jayein",
  loading = false,
  onConfirm,
  children,
}: ConfirmSheetProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-white border border-[#D1D5DB] rounded-[16px] sm:max-w-[440px] p-5">
        <DialogHeader className="text-left space-y-2">
          <DialogTitle className="text-[20px] font-bold text-[#111827]">
            {title}
          </DialogTitle>
          <DialogDescription className="text-base text-[#4B5563] leading-relaxed">
            {description}
          </DialogDescription>
        </DialogHeader>

        {consequenceNote && (
          <StatusBanner tone={tone} title={consequenceNote} />
        )}

        {children}

        <DialogFooter className="flex-col-reverse sm:flex-row gap-2 pt-2">
          <BigButton
            variant="secondary"
            size="md"
            onClick={() => onOpenChange(false)}
            disabled={loading}
            className="sm:flex-1"
          >
            {cancelLabel}
          </BigButton>
          <BigButton
            variant={tone === "problem" ? "danger" : tone === "good" ? "good" : "primary"}
            size="md"
            loading={loading}
            onClick={() => onConfirm()}
            className="sm:flex-1"
          >
            {confirmLabel}
          </BigButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
