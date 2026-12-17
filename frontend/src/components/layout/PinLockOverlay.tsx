import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Lock, Delete } from "lucide-react";
import { usePreferences } from "@/lib/preferences";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";

interface Props {
  locked: boolean;
  onUnlock: () => void;
}

export function PinLockOverlay({ locked, onUnlock }: Props) {
  const { pinCode } = usePreferences();
  const { user } = useCurrentUser();
  const [entered, setEntered] = useState("");
  const [error, setError] = useState(false);

  const pushDigit = (d: string) => {
    setEntered((prev) => {
      if (prev.length >= 4) return prev;
      const next = prev + d;
      setError(false);
      if (next.length === 4) {
        if (next === (pinCode || "1234")) {
          setTimeout(() => {
            setEntered("");
            onUnlock();
          }, 0);
        } else {
          setError(true);
          setTimeout(() => setEntered(""), 450);
        }
      }
      return next;
    });
  };

  useEffect(() => {
    if (!locked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) {
        pushDigit(e.key);
      } else if (e.key === "Backspace") {
        setEntered((p) => p.slice(0, -1));
      } else if (e.key === "Escape") {
        setEntered("");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [locked, pinCode]);

  if (!locked) return null;

  const overlay = (
    <div
      className="fixed inset-0 flex items-center justify-center bg-[#F5F6F8]/95 backdrop-blur-md p-4"
      style={{ zIndex: 10000 }}
      role="dialog"
      aria-modal="true"
      aria-label="Shift Quick-Switch Lock"
    >
      <div className="w-full min-w-[290px] max-w-[340px] shrink-0 rounded-[16px] border border-[#D1D5DB] bg-white p-6 shadow-2xl text-center space-y-5">
        <div className="mx-auto h-12 w-12 rounded-2xl bg-[#FFF7ED] text-[#C2410C] border border-[#C2410C]/20 flex items-center justify-center">
          <Lock size={22} />
        </div>
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-[#111827] whitespace-nowrap">
            Shift Quick-Switch Lock
          </h2>
          <p className="text-xs text-[#4B5563]">
            {user?.full_name || user?.username || "User"} · Enter 4-digit PIN (default: 1234)
          </p>
          {error && (
            <p className="text-xs font-bold text-[#B91C1C]">
              Galat PIN — dobara daalein
            </p>
          )}
        </div>

        {/* Dots */}
        <div className="flex items-center justify-center gap-3.5 py-1">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className={`h-4 w-4 shrink-0 rounded-full border-2 transition ${
                error
                  ? "bg-[#B91C1C] border-[#B91C1C]"
                  : i < entered.length
                    ? "bg-[#C2410C] border-[#C2410C]"
                    : "border-[#D1D5DB] bg-[#F5F6F8]"
              }`}
            />
          ))}
        </div>

        {/* Keypad */}
        <div className="grid grid-cols-3 gap-2.5">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => pushDigit(n)}
              className="h-13 w-full rounded-[12px] border border-[#D1D5DB] bg-[#F5F6F8] text-lg font-mono font-bold text-[#111827] hover:bg-[#FFF7ED] hover:border-[#C2410C]/40 active:scale-95 transition cursor-pointer"
            >
              {n}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setEntered("")}
            className="h-13 w-full rounded-[12px] border border-[#D1D5DB] bg-[#F5F6F8] text-xs font-bold text-[#4B5563] hover:text-[#111827] hover:bg-[#FEE2E2]/50 cursor-pointer"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => pushDigit("0")}
            className="h-13 w-full rounded-[12px] border border-[#D1D5DB] bg-[#F5F6F8] text-lg font-mono font-bold text-[#111827] hover:bg-[#FFF7ED] hover:border-[#C2410C]/40 active:scale-95 transition cursor-pointer"
          >
            0
          </button>
          <button
            type="button"
            aria-label="Backspace"
            onClick={() => setEntered((p) => p.slice(0, -1))}
            className="h-13 w-full rounded-[12px] border border-[#D1D5DB] bg-[#F5F6F8] flex items-center justify-center text-[#4B5563] hover:text-[#111827] hover:bg-[#FFF7ED] cursor-pointer"
          >
            <Delete size={20} />
          </button>
        </div>
      </div>
    </div>
  );

  if (typeof document !== "undefined") {
    return createPortal(overlay, document.body);
  }
  return overlay;
}
