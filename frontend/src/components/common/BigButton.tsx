import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export type BigButtonVariant =
  | "primary"
  | "secondary"
  | "good"
  | "danger"
  | "ghost";

export interface BigButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: BigButtonVariant;
  size?: "lg" | "md";
  loading?: boolean;
  icon?: ReactNode;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<BigButtonVariant, string> = {
  primary:
    "bg-[#C2410C] text-white hover:bg-[#9A3412] border border-transparent shadow-xs",
  secondary:
    "bg-white text-[#111827] border border-[#D1D5DB] hover:bg-[#F5F6F8]",
  good: "bg-[#15803D] text-white hover:bg-[#166534] border border-transparent shadow-xs",
  danger:
    "bg-[#B91C1C] text-white hover:bg-[#991B1B] border border-transparent shadow-xs",
  ghost:
    "bg-transparent text-[#C2410C] hover:bg-[#FFF7ED] border border-transparent",
};

/**
 * Large touch-friendly action button (56px primary, 48px secondary minimum tap target).
 */
export function BigButton({
  variant = "primary",
  size = "lg",
  loading = false,
  icon,
  fullWidth = false,
  disabled,
  className,
  children,
  type = "button",
  ...props
}: BigButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-[14px] px-5 font-semibold transition-colors cursor-pointer select-none",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C2410C] focus-visible:ring-offset-2",
        "disabled:opacity-50 disabled:cursor-not-allowed",
        size === "lg" ? "min-h-[56px] text-base" : "min-h-[48px] text-[15px]",
        fullWidth ? "w-full" : "",
        VARIANT_CLASSES[variant],
        className
      )}
      {...props}
    >
      {loading ? (
        <Loader2 size={18} className="animate-spin shrink-0" aria-hidden="true" />
      ) : (
        icon && <span className="shrink-0 flex items-center">{icon}</span>
      )}
      <span>{children}</span>
    </button>
  );
}
