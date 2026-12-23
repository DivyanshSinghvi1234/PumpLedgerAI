import { useEffect, useMemo, useRef, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { cn, formatDateDDMMYYYY, getTodayDateString } from "@/lib/utils";

export interface DatePickerInputProps {
  /** ISO date string "YYYY-MM-DD" */
  value: string;
  onChange: (isoDate: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function parseIso(iso: string): Date | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function toIso(year: number, monthIdx: number, day: number): string {
  const y = String(year).padStart(4, "0");
  const m = String(monthIdx + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Custom dd-mm-yyyy date picker (avoids browser locale-dependent <input type="date">).
 * Accepts ISO "YYYY-MM-DD" values and emits ISO "YYYY-MM-DD" values.
 */
export function DatePickerInput({
  value,
  onChange,
  placeholder = "dd-mm-yyyy",
  ariaLabel = "Select date",
  className,
  disabled = false,
}: DatePickerInputProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const selected = useMemo(() => parseIso(value), [value]);
  const [viewYear, setViewYear] = useState(() => (selected ?? new Date()).getFullYear());
  const [viewMonth, setViewMonth] = useState(() => (selected ?? new Date()).getMonth());

  useEffect(() => {
    if (!open) return;
    const base = selected ?? new Date();
    setViewYear(base.getFullYear());
    setViewMonth(base.getMonth());
  }, [open, selected]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  const calendarDays = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startOffset = (firstOfMonth.getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ day: number | null; iso?: string }> = [];
    for (let i = 0; i < startOffset; i++) cells.push({ day: null });
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ day: d, iso: toIso(viewYear, viewMonth, d) });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const todayIso = getTodayDateString();
  const displayValue = value ? formatDateDDMMYYYY(value) : "";

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="w-full min-h-[48px] flex items-center justify-between gap-2 rounded-[12px] border border-[#D1D5DB] bg-white px-3.5 text-sm font-medium text-[#111827] tabular-nums hover:bg-[#F9FAFB] focus:outline-none focus:border-[#C2410C] disabled:opacity-50 cursor-pointer"
      >
        <span className={displayValue ? "text-[#111827]" : "text-[#6B7280]"}>
          {displayValue || placeholder}
        </span>
        <Calendar size={16} className="text-[#4B5563] shrink-0" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Date picker calendar"
          className="absolute right-0 z-50 mt-1.5 w-[280px] rounded-[14px] border border-[#D1D5DB] bg-white p-3 shadow-lg"
        >
          <div className="flex items-center justify-between mb-2">
            <button
              type="button"
              onClick={prevMonth}
              aria-label="Previous month"
              className="h-9 w-9 flex items-center justify-center rounded-lg border border-[#D1D5DB] bg-white text-[#111827] hover:bg-[#F5F6F8] cursor-pointer"
            >
              <ChevronLeft size={16} />
            </button>
            <span className="text-sm font-semibold text-[#111827]">
              {MONTHS[viewMonth]} {viewYear}
            </span>
            <button
              type="button"
              onClick={nextMonth}
              aria-label="Next month"
              className="h-9 w-9 flex items-center justify-center rounded-lg border border-[#D1D5DB] bg-white text-[#111827] hover:bg-[#F5F6F8] cursor-pointer"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-[#4B5563] mb-1">
            {WEEKDAYS.map((wd) => (
              <span key={wd} className="py-1">
                {wd}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {calendarDays.map((cell, idx) => {
              if (!cell.day || !cell.iso) {
                return <span key={`empty-${idx}`} />;
              }
              const isSelected = cell.iso === value;
              const isToday = cell.iso === todayIso;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => {
                    onChange(cell.iso!);
                    setOpen(false);
                  }}
                  className={cn(
                    "h-9 w-full rounded-lg text-xs font-semibold tabular-nums transition cursor-pointer",
                    isSelected
                      ? "bg-[#C2410C] text-white"
                      : isToday
                        ? "border border-[#C2410C] bg-[#FFF7ED] text-[#C2410C]"
                        : "text-[#111827] hover:bg-[#F5F6F8]"
                  )}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          <div className="mt-2 pt-2 border-t border-[#E5E7EB] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                onChange(todayIso);
                setOpen(false);
              }}
              className="rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#111827] hover:bg-[#F5F6F8] cursor-pointer"
            >
              Today ({formatDateDDMMYYYY(todayIso)})
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-xs font-medium text-[#4B5563] hover:text-[#111827] cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
