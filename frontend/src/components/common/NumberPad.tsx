import { Delete } from "lucide-react";
import { cn } from "@/lib/utils";
import { BigButton } from "./BigButton";

export interface NumberPadProps {
  value: string;
  onChange: (next: string) => void;
  allowDecimal?: boolean;
  onDone?: () => void;
  doneLabel?: string;
  className?: string;
}

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

/**
 * Outdoor-friendly numeric keypad (>= 48px targets) for meters, cash counts, and quick entries.
 */
export function NumberPad({
  value,
  onChange,
  allowDecimal = true,
  onDone,
  doneLabel = "Done",
  className,
}: NumberPadProps) {
  const append = (char: string) => {
    if (char === ".") {
      if (!allowDecimal || value.includes(".")) return;
      onChange(value === "" ? "0." : `${value}.`);
      return;
    }
    if (value === "0") {
      onChange(char);
      return;
    }
    onChange(`${value}${char}`);
  };

  const backspace = () => {
    onChange(value.slice(0, -1));
  };

  const keyClass =
    "min-h-[48px] rounded-[12px] border border-[#D1D5DB] bg-white text-[20px] font-bold text-[#111827] hover:bg-[#F5F6F8] active:bg-[#E5E7EB] tabular-nums cursor-pointer select-none flex items-center justify-center";

  return (
    <div className={cn("space-y-2", className)} role="group" aria-label="Numeric keypad">
      <div className="grid grid-cols-3 gap-2">
        {KEYS.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => append(k)}
            className={keyClass}
          >
            {k}
          </button>
        ))}

        {allowDecimal ? (
          <button type="button" onClick={() => append(".")} className={keyClass}>
            .
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onChange("")}
            className={cn(keyClass, "text-sm font-semibold text-[#4B5563]")}
          >
            Clear
          </button>
        )}

        <button type="button" onClick={() => append("0")} className={keyClass}>
          0
        </button>

        <button
          type="button"
          onClick={backspace}
          aria-label="Backspace"
          className={keyClass}
        >
          <Delete size={20} aria-hidden="true" />
        </button>
      </div>

      <div className="flex items-center gap-2">
        {allowDecimal && (
          <BigButton
            variant="secondary"
            size="md"
            onClick={() => onChange("")}
            className="flex-1"
          >
            Clear
          </BigButton>
        )}
        {onDone && (
          <BigButton variant="primary" size="md" onClick={onDone} className="flex-1">
            {doneLabel}
          </BigButton>
        )}
      </div>
    </div>
  );
}
