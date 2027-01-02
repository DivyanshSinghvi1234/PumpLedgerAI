import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Bell,
  BookOpen,
  Calculator,
  Calendar,
  Camera,
  ChevronDown,
  ClipboardCheck,
  KeyRound,
  LogOut,
  Search,
  User,
} from "lucide-react";
import { toast } from "sonner";

import { extractApiError } from "@/api/client";
import { ResponsiveSheet } from "@/components/common/ResponsiveSheet";
import { changePassword, logout } from "@/features/auth/services/authService";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import { useLanguage } from "@/i18n/LanguageContext";
import { useWorkingDate } from "@/lib/workingDate";
import { confirmLeaveWithUnsavedDraft } from "@/lib/draftGuard";
import {
  formatCurrency,
  getTodayDateString,
  getTodayDisplayDateString,
} from "@/lib/utils";
import PumpSwitcher from "./PumpSwitcher";

interface NavbarProps {
  onOpenCmdK?: () => void;
}

function PumpBrandLogo({ className = "text-[#F97316]" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      className={`h-8 w-8 shrink-0 ${className}`}
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M15.5 5.5c2.2 0 4.5 1.8 6.4 4.2 2.4 3 4.1 6.2 4.1 9.5a8.5 8.5 0 1 1-17 0c0-3.3 1.7-6.5 4.1-9.5 1.9-2.4 4.2-4.2 2.4-4.2Z"
        fill="currentColor"
        opacity="0.16"
      />
      <path
        d="M10.5 27.5V11.2c0-1.1.9-2 2-2h7.2c1.1 0 2 .9 2 2v16.3m-11.2 0h11.2m-11.2 0H9m12.7 0h1.5m-1.5-11h2.3c1 0 1.8.8 1.8 1.8v5.5a1.8 1.8 0 0 0 3.6 0V14l-2.3-2.5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="13.2" y="12.2" width="5.8" height="4.2" rx="0.8" fill="currentColor" />
    </svg>
  );
}

function formatIsoToDisplay(iso: string): string {
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

export default function Navbar({
  onOpenCmdK,
}: NavbarProps) {
  const navigate = useNavigate();
  const { user, activePump, hasRole } = useCurrentUser();
  const isAdminOrManager = hasRole("ADMIN", "MANAGER");
  const { t } = useLanguage();

  const todayIso = getTodayDateString();
  const [workingDateIso, setWorkingDateIso] = useWorkingDate();
  const isNotToday = workingDateIso !== todayIso;
  const isFutureDate = workingDateIso > todayIso;
  const selectedDisplayDate =
    workingDateIso === todayIso
      ? getTodayDisplayDateString()
      : formatIsoToDisplay(workingDateIso);

  const [openMenu, setOpenMenu] = useState<"date" | "alerts" | "profile" | "cash" | null>(null);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [curPwd, setCurPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [pwdSaving, setPwdSaving] = useState(false);

  async function handleChangePassword() {
    if (newPwd.length < 6) {
      toast.error("New password must be at least 6 characters.");
      return;
    }
    if (newPwd !== confirmPwd) {
      toast.error("New passwords do not match.");
      return;
    }
    setPwdSaving(true);
    try {
      await changePassword(curPwd, newPwd);
      toast.success("Password updated successfully.");
      setPwdOpen(false);
      setCurPwd("");
      setNewPwd("");
      setConfirmPwd("");
    } catch (err) {
      toast.error(extractApiError(err, "Could not change password."));
    } finally {
      setPwdSaving(false);
    }
  }
  const [calcNotes, setCalcNotes] = useState({ n500: 0, n200: 0, n100: 0, n50: 0, n20: 0, n10: 0 });
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  const calcTotal =
    calcNotes.n500 * 500 +
    calcNotes.n200 * 200 +
    calcNotes.n100 * 100 +
    calcNotes.n50 * 50 +
    calcNotes.n20 * 20 +
    calcNotes.n10 * 10;

  const toggleMenu = (key: "date" | "alerts" | "profile" | "cash") =>
    setOpenMenu((prev) => (prev === key ? null : key));

  function handleLogout() {
    if (!confirmLeaveWithUnsavedDraft("log out")) {
      setOpenMenu(null);
      return;
    }
    setOpenMenu(null);
    logout();
    navigate("/login");
  }

  return (
    <header ref={containerRef} className="sticky top-0 z-40 shrink-0 w-full">
      {/* Non-today working date warning tint */}
      {isNotToday && (
        <div
          role="status"
          className="bg-[#FEF3C7] border-b border-[#92400E]/30 px-4 py-1 text-center text-xs font-semibold text-[#92400E]"
        >
          ⚠ Viewing {isFutureDate ? "future" : "past"} date {selectedDisplayDate} (Today is {getTodayDisplayDateString()} IST)
          <button
            type="button"
            onClick={() => setWorkingDateIso(todayIso)}
            className="ml-2 underline font-bold cursor-pointer"
          >
            Back to Today
          </button>
        </div>
      )}

      {/* ─── MOBILE HEADER (< 768px) ─── */}
      <div className="flex md:hidden h-14 items-center justify-between border-b border-[#D1D5DB] bg-white px-4 text-[#111827]">
        <Link to="/dashboard" className="flex items-center gap-2 min-w-0">
          <PumpBrandLogo className="text-[#C2410C] h-6 w-6" />
          <span className="text-[18px] font-bold tracking-tight text-[#111827] truncate">PumpLedgerAI</span>
        </Link>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => toggleMenu("profile")}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#111827] border border-[#D1D5DB] hover:bg-[#F5F6F8] cursor-pointer shrink-0"
            title={user?.full_name || activePump?.name || "Profile"}
            aria-label="Profile menu"
          >
            <User size={18} strokeWidth={2} />
          </button>
        </div>
      </div>

      {/* ─── DESKTOP HEADER (>= 768px) ─── */}
      <div
        className={`hidden md:flex h-16 items-center justify-between border-b border-[#D1D5DB] px-6 transition-colors ${isNotToday ? "bg-[#FEF3C7]/45" : "bg-white"
          }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <Link to="/dashboard" className="flex items-center gap-2.5 min-w-0">
            <PumpBrandLogo className="text-[#F97316]" />
            <span className="text-[22px] font-bold tracking-tight text-[#C2410C] leading-none">
              PumpLedgerAI
            </span>
          </Link>
        </div>

        <div className="flex items-center gap-2.5 relative">
          {/* Pump Switcher + Date together */}
          <div className="hidden lg:block">
            <PumpSwitcher />
          </div>

          {/* Date Selector Pill */}
          <div className="relative">
            <button
              type="button"
              onClick={() => toggleMenu("date")}
              className={`inline-flex items-center gap-2 rounded-xl border px-3 h-10 text-[13px] font-medium shadow-2xs transition cursor-pointer ${isNotToday
                ? "border-[#92400E]/40 bg-[#FEF3C7] text-[#92400E]"
                : "border-[#D1D5DB] bg-white hover:bg-[#F5F6F8] text-[#111827]"
                }`}
            >
              <Calendar size={15} />
              <span className="tabular-nums">{selectedDisplayDate}</span>
              <ChevronDown size={14} />
            </button>

            {openMenu === "date" && (
              <div className="absolute right-0 mt-2 w-64 rounded-xl border border-[#D1D5DB] bg-white p-3 shadow-lg z-50 space-y-2.5 text-xs">
                <p className="font-semibold text-[#111827]">Working Date (IST)</p>
                <input
                  type="date"
                  value={workingDateIso}
                  max={todayIso}
                  onChange={(e) => {
                    if (e.target.value) setWorkingDateIso(e.target.value);
                  }}
                  className="w-full h-9 rounded-lg border border-[#D1D5DB] px-2.5 text-xs text-[#111827] tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => {
                    setWorkingDateIso(todayIso);
                    setOpenMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg cursor-pointer bg-[#FFF7ED] text-[#C2410C] font-semibold"
                >
                  {getTodayDisplayDateString()} (Today · IST)
                </button>
                <div className="border-t border-[#F3F4F6] pt-2 lg:hidden">
                  <PumpSwitcher />
                </div>
              </div>
            )}
          </div>

          {/* Search Icon */}
          {onOpenCmdK && (
            <button
              type="button"
              onClick={onOpenCmdK}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[#111827] hover:bg-[#F5F6F8] transition cursor-pointer"
              title="Search (Cmd+K)"
              aria-label="Search"
            >
              <Search size={19} />
            </button>
          )}

          {/* Notification Bell Icon */}
          <div className="relative">
            <button
              type="button"
              onClick={() => toggleMenu("alerts")}
              className="relative flex h-10 w-10 items-center justify-center rounded-xl text-[#111827] hover:bg-[#F5F6F8] transition cursor-pointer"
              title="Notifications"
              aria-label="Notifications"
            >
              <Bell size={19} />
              <span className="absolute top-2 right-2.5 h-2 w-2 rounded-full bg-[#F97316] ring-2 ring-white" />
            </button>

            {openMenu === "alerts" && (
              <div className="absolute right-0 mt-2 w-72 rounded-xl border border-[#D1D5DB] bg-white p-3 shadow-lg z-50 space-y-2 text-xs">
                <div className="flex items-center justify-between border-b border-[#F3F4F6] pb-2">
                  <span className="font-semibold text-[#111827]">Station Alerts</span>
                </div>
                <Link
                  to="/dashboard/slips"
                  onClick={() => setOpenMenu(null)}
                  className="block rounded-lg bg-[#FFF7ED] border border-[#FFEDD5] p-2.5 hover:bg-[#FFEDD5]/60 transition"
                >
                  <p className="font-semibold text-[#C2410C]">Slip Verification</p>
                  <p className="text-[#4B5563] mt-0.5">
                    Review doubtful slips before closing today&apos;s account.
                  </p>
                </Link>
                {isAdminOrManager && (
                  <Link
                    to="/dashboard/day-closing"
                    onClick={() => setOpenMenu(null)}
                    className="block rounded-lg bg-[#F9FAFB] border border-[#D1D5DB] p-2.5 hover:bg-[#F3F4F6] transition"
                  >
                    <p className="font-semibold text-[#111827]">Today&apos;s Closing</p>
                    <p className="text-[#4B5563] mt-0.5">
                      Verify meter readings, cash drawer &amp; tank dips at closing.
                    </p>
                  </Link>
                )}
              </div>
            )}
          </div>

          {/* User Profile Icon */}
          <button
            type="button"
            onClick={() => toggleMenu("profile")}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F5F6F8] border border-[#D1D5DB] text-[#111827] hover:bg-[#E5E7EB]/60 transition cursor-pointer"
            title={user?.full_name || user?.username || "Profile"}
            aria-label="User profile menu"
          >
            <User size={18} />
          </button>
        </div>
      </div>

      {/* Shared Profile / Quick Tools Popover (Desktop & Mobile) */}
      {openMenu === "profile" && (
        <div className="fixed right-3 md:right-6 top-14 md:top-16 mt-1 w-68 rounded-xl border border-[#D1D5DB] bg-white p-3 shadow-xl z-50 space-y-2.5 text-xs text-[#111827]">
          <div className="border-b border-[#F3F4F6] pb-2">
            <p className="font-semibold truncate">{user?.full_name || user?.username || "User"}</p>
            <p className="text-[11px] text-[#4B5563] truncate">
              {user?.role || "ADMIN"} {activePump ? `· ${activePump.name}` : ""}
            </p>
          </div>

          <div className="space-y-1">
            <Link
              to="/dashboard/slips"
              onClick={() => setOpenMenu(null)}
              className="flex items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-[#FFF7ED] hover:text-[#C2410C]"
            >
              <Camera size={14} /> Slips &amp; Camera Scan
            </Link>
            <Link
              to="/dashboard/register"
              onClick={() => setOpenMenu(null)}
              className="flex items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-[#FFF7ED] hover:text-[#C2410C]"
            >
              <BookOpen size={14} /> Daily Register
            </Link>
            {isAdminOrManager && (
              <Link
                to="/dashboard/day-closing"
                onClick={() => setOpenMenu(null)}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-[#FFF7ED] hover:text-[#C2410C]"
              >
                <ClipboardCheck size={14} /> Today&apos;s Closing
              </Link>
            )}
          </div>

          <div className="border-t border-[#F3F4F6] pt-2 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => toggleMenu("cash")}
              className="w-full inline-flex items-center justify-center gap-1 rounded-lg border border-[#D1D5DB] bg-[#F9FAFB] px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
            >
              <Calculator size={12} /> Cash
            </button>
          </div>

          <div className="border-t border-[#F3F4F6] pt-2 flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                setPwdOpen(true);
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white text-[#111827] py-2 font-semibold hover:bg-[#F9FAFB] cursor-pointer"
            >
              <KeyRound size={12} /> Change Password
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#FEE2E2] text-[#B91C1C] py-2 font-semibold hover:bg-[#FECACA] cursor-pointer"
            >
              <LogOut size={12} /> {t("Logout")}
            </button>
          </div>
        </div>
      )}

      {/* Quick Cash Denomination Counter Popover */}
      {openMenu === "cash" && (
        <div className="fixed right-3 md:right-6 top-14 md:top-16 mt-1 w-64 rounded-xl border border-[#D1D5DB] bg-white p-3 shadow-xl z-50 space-y-2 text-xs text-[#111827]">
          <div className="flex items-center justify-between font-bold border-b border-[#F3F4F6] pb-1.5">
            <span>{t("Quick Cash Counter")}</span>
            <button
              type="button"
              onClick={() => setCalcNotes({ n500: 0, n200: 0, n100: 0, n50: 0, n20: 0, n10: 0 })}
              className="text-[11px] text-[#C2410C] hover:underline cursor-pointer"
            >
              {t("Reset")}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { k: "n500", l: "₹500" },
                { k: "n200", l: "₹200" },
                { k: "n100", l: "₹100" },
                { k: "n50", l: "₹50" },
                { k: "n20", l: "₹20" },
                { k: "n10", l: "₹10" },
              ] as const
            ).map((d) => (
              <div key={d.k} className="flex items-center gap-1.5">
                <span className="w-9 font-mono text-[#4B5563]">{d.l}</span>
                <input
                  type="number"
                  min="0"
                  data-nav-denom={d.k}
                  value={calcNotes[d.k]}
                  onChange={(e) =>
                    setCalcNotes((p) => ({ ...p, [d.k]: Number(e.target.value) || 0 }))
                  }
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    const inputs = Array.from(
                      document.querySelectorAll<HTMLInputElement>("input[data-nav-denom]")
                    );
                    const next = inputs[inputs.indexOf(e.currentTarget) + 1];
                    if (next) {
                      next.focus();
                      next.select();
                    }
                  }}
                  className="w-full rounded border border-[#D1D5DB] bg-[#F9FAFB] px-1.5 py-1 font-mono"
                />
              </div>
            ))}
          </div>
          <div className="border-t border-[#F3F4F6] pt-1.5 flex items-center justify-between font-mono font-bold text-[#15803D]">
            <span>{t("Total Cash")}</span>
            <span>{formatCurrency(calcTotal)}</span>
          </div>
        </div>
      )}
      <ResponsiveSheet
        open={pwdOpen}
        onOpenChange={setPwdOpen}
        title="Change Password"
        dialogClassName="max-w-sm bg-white p-5"
      >
        <div className="space-y-3 text-sm">
          <input
            type="password"
            placeholder="Current password"
            value={curPwd}
            onChange={(e) => setCurPwd(e.target.value)}
            className="w-full h-11 rounded-lg border border-[#D1D5DB] px-3 text-[#111827]"
          />
          <input
            type="password"
            placeholder="New password (min 6 chars)"
            value={newPwd}
            onChange={(e) => setNewPwd(e.target.value)}
            className="w-full h-11 rounded-lg border border-[#D1D5DB] px-3 text-[#111827]"
          />
          <input
            type="password"
            placeholder="Confirm new password"
            value={confirmPwd}
            onChange={(e) => setConfirmPwd(e.target.value)}
            className="w-full h-11 rounded-lg border border-[#D1D5DB] px-3 text-[#111827]"
          />
          <button
            type="button"
            disabled={!curPwd || newPwd.length < 6 || !confirmPwd || pwdSaving}
            onClick={handleChangePassword}
            className="w-full min-h-[46px] rounded-xl bg-[#C2410C] hover:bg-[#9A3412] text-white font-bold disabled:opacity-40 cursor-pointer"
          >
            {pwdSaving ? "Updating..." : "Update Password"}
          </button>
        </div>
      </ResponsiveSheet>
    </header>
  );
}
