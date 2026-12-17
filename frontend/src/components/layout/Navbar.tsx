import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  LogOut,
  Menu,
  Building2,
  Calculator,
  HelpCircle,
  Command,
  Search,
  SlidersHorizontal,
  Lock,
} from "lucide-react";

import { logout } from "../../features/auth/services/authService";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { useLanguage } from "@/i18n/LanguageContext";
import { usePreferences } from "@/lib/preferences";
import { formatCurrency } from "@/lib/utils";

interface NavbarProps {
  onMenuClick(): void;
  isSidebarOpen?: boolean;
  onOpenCmdK?: () => void;
  onLockPin?: () => void;
}

export default function Navbar({
  onMenuClick,
  isSidebarOpen,
  onOpenCmdK,
  onLockPin,
}: NavbarProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { user, activePump } = useCurrentUser();
  const { lang, toggleLang, t } = useLanguage();
  const {
    easyRead,
    setEasyRead,
    density,
    setDensity,
    sunlightMode,
    setSunlightMode,
    focusMode,
    setFocusMode,
    demoMode,
    setDemoMode,
    soundEnabled,
    setSoundEnabled,
  } = usePreferences();

  const [cashCalcOpen, setCashCalcOpen] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [calcNotes, setCalcNotes] = useState({ n500: 0, n200: 0, n100: 0, n50: 0, n20: 0, n10: 0 });
  const [syncState, setSyncState] = useState<{ ok: boolean; at: number }>({
    ok: true,
    at: Date.now(),
  });

  useEffect(() => {
    const onSync = (e: Event) => {
      const detail = (e as CustomEvent).detail as { ok: boolean; at: number };
      setSyncState(detail);
    };
    window.addEventListener("pumpledger:sync-status", onSync);
    return () => {
      window.removeEventListener("pumpledger:sync-status", onSync);
    };
  }, []);

  const calcTotal =
    calcNotes.n500 * 500 +
    calcNotes.n200 * 200 +
    calcNotes.n100 * 100 +
    calcNotes.n50 * 50 +
    calcNotes.n20 * 20 +
    calcNotes.n10 * 10;

  const pageTitle = (() => {
    const path = location.pathname;
    if (path === "/dashboard" || path === "/dashboard/") return t("Daily Register");
    if (path.includes("/slips") || path.includes("/review")) return t("Slips & OCR");
    if (path.includes("/customers") || path.includes("/vehicles")) return t("Customers & Fleet");
    if (path.includes("/inventory")) return t("Tanks & Pricing");
    if (path.includes("/money")) return t("Money & Profit");
    if (path.includes("/settings")) return t("Settings & Tools");
    return "PumpLedger";
  })();

  const todayLabel = new Date().toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
  });

  function handleLogout() {
    logout();
    navigate("/login");
  }

  const initials = (user?.full_name || user?.username || "U")
    .split(" ")
    .map((s) => s[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <header className="sticky top-0 z-40 shrink-0 w-full min-w-0 flex h-14 items-center justify-between gap-2 border-b border-hairline bg-background/80 backdrop-blur-md px-3 sm:px-4 md:px-6 font-sans">
      <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
        {/* Toggle Sidebar Menu Button */}
        <button
          onClick={onMenuClick}
          className="shrink-0 rounded-lg min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] flex items-center justify-center -ml-1 hover:bg-surface-2 text-ink cursor-pointer transition-colors"
          aria-label={isSidebarOpen ? "Close sidebar" : "Open sidebar"}
          title={isSidebarOpen ? "Close sidebar" : "Open sidebar"}
        >
          <Menu size={19} />
        </button>

        <div className="flex items-center gap-2 min-w-0">
          {activePump && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 border border-primary/20 px-2.5 py-1 text-[11px] font-semibold text-primary max-w-[140px] sm:max-w-[190px] min-w-0">
              <Building2 size={12} className="shrink-0" />
              <span className="truncate">{activePump.name}</span>
            </span>
          )}
          <div className="hidden md:flex items-center gap-2 min-w-0">
            <h2 className="text-sm font-semibold tracking-tight text-ink truncate">
              {pageTitle}
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface-2 px-2 py-0.5 text-[10px] font-mono text-ink-muted tabular-nums">
              <span className={`h-1.5 w-1.5 rounded-full ${syncState.ok ? "bg-emerald-500" : "bg-rose-500"}`} />
              {todayLabel}
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">

          {/* Quick Cash Counter Widget (desktop top bar; mobile opens from Menu popover) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setPrefsOpen(false);
                setCashCalcOpen((v) => !v);
              }}
              className="hidden sm:inline-flex rounded-lg border border-hairline bg-surface-2 p-1.5 text-ink-muted hover:text-ink hover:bg-surface-3 cursor-pointer"
              title="Quick Cash Denomination Counter"
            >
              <Calculator size={15} />
            </button>
            {cashCalcOpen && (
              <div className="fixed sm:absolute right-3 sm:right-0 top-15 sm:top-auto sm:mt-2 w-[calc(100vw-1.5rem)] max-w-[270px] sm:w-64 max-h-[80vh] overflow-y-auto rounded-xl border border-hairline bg-surface-1 shadow-2xl p-3 z-50 space-y-2 text-xs">
                <div className="flex items-center justify-between font-bold text-ink border-b border-hairline pb-1.5">
                  <span>{t("Quick Cash Counter")}</span>
                  <button type="button" onClick={() => setCalcNotes({ n500: 0, n200: 0, n100: 0, n50: 0, n20: 0, n10: 0 })} className="text-[10px] text-fuel-amber hover:underline cursor-pointer">{t("Reset")}</button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {([
                    { k: "n500", l: "₹500" },
                    { k: "n200", l: "₹200" },
                    { k: "n100", l: "₹100" },
                    { k: "n50", l: "₹50" },
                    { k: "n20", l: "₹20" },
                    { k: "n10", l: "₹10" },
                  ] as const).map((d) => (
                    <div key={d.k} className="flex items-center gap-1.5">
                      <span className="w-9 font-mono text-ink-muted">{d.l}</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min="0"
                        value={calcNotes[d.k]}
                        onChange={(e) => setCalcNotes((p) => ({ ...p, [d.k]: Number(e.target.value) || 0 }))}
                        className="w-full rounded border border-hairline bg-surface-2 px-1.5 py-1 font-mono text-ink"
                      />
                    </div>
                  ))}
                </div>
                <div className="border-t border-hairline pt-1.5 flex items-center justify-between font-mono font-bold text-emerald-500">
                  <span>{t("Total Cash")}</span>
                  <span>{formatCurrency(calcTotal)}</span>
                </div>
              </div>
            )}
          </div>

          {/* Language Switcher: English / हिन्दी */}
          <button
            type="button"
            data-no-translate="true"
            onClick={toggleLang}
            className="rounded-lg border border-hairline bg-surface-2 min-h-[44px] sm:min-h-[34px] px-2.5 text-[11px] font-bold text-ink hover:bg-surface-3 transition cursor-pointer"
            title={lang === "en" ? "Switch to Hindi (हिंदी)" : "Switch to English"}
          >
            {lang === "en" ? "EN / हिं" : "हिं / EN"}
          </button>

          {/* Interactive Section Tour Trigger (?) */}
          <button
            type="button"
            data-tour="navbar-guide"
            onClick={() => window.dispatchEvent(new CustomEvent("pumpledger:start-tour"))}
            className="inline-flex items-center justify-center rounded-lg border border-primary/30 bg-primary/10 min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-[34px] text-xs font-bold text-primary hover:bg-primary/20 transition cursor-pointer"
            title={lang === "hi" ? "इस सेक्शन का टूर देखें (?)" : "Interactive Section Tour (?)"}
            aria-label={lang === "hi" ? "टूर देखें" : "Start section tour"}
          >
            <HelpCircle size={16} />
          </button>

          {/* Thunder Search Pill (PetroByte Style, Desktop+) */}
          {onOpenCmdK && (
            <button
              type="button"
              onClick={onOpenCmdK}
              className="hidden sm:inline-flex items-center gap-2 rounded-xl border border-blue-200 dark:border-blue-500/30 bg-blue-50/70 dark:bg-blue-500/10 px-3 h-[34px] text-xs font-medium text-blue-900 dark:text-blue-200 hover:bg-blue-100/80 dark:hover:bg-blue-500/20 transition cursor-pointer"
              title="Thunder Search (Cmd+K)"
            >
              <Search size={13} className="text-blue-600 dark:text-blue-400" />
              <span className="hidden lg:inline">Thunder Search · parties, DSR, tanks</span>
              <span className="lg:hidden">Search</span>
              <kbd className="inline-flex items-center gap-0.5 rounded border border-blue-200 dark:border-blue-500/30 bg-surface-1 px-1.5 py-0.5 text-[10px] font-mono text-blue-700 dark:text-blue-300">
                <Command size={10} />K
              </kbd>
            </button>
          )}

          {/* Quick-Lock PIN (Desktop+) */}
          {onLockPin && (
            <button
              type="button"
              onClick={onLockPin}
              className="hidden md:inline-flex items-center justify-center rounded-lg border border-hairline bg-surface-2 h-[34px] w-[34px] text-ink-muted hover:text-ink hover:bg-surface-3 cursor-pointer"
              title="Quick-Lock Screen (PIN)"
              aria-label="Lock Screen"
            >
              <Lock size={14} />
            </button>
          )}

          <div className="hidden sm:block">
            <ThemeToggle />
          </div>

          {/* Display & App Preferences + Quick Counter Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setCashCalcOpen(false);
                setPrefsOpen((v) => !v);
              }}
              className="rounded-lg border border-hairline bg-surface-2 min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-[34px] text-ink-muted hover:text-ink hover:bg-surface-3 cursor-pointer flex items-center justify-center"
              title="Display, Cash Counter & Preferences"
              aria-label="Preferences"
            >
              <SlidersHorizontal size={15} />
            </button>
            {prefsOpen && (
              <div className="fixed sm:absolute right-3 sm:right-0 top-15 sm:top-auto sm:mt-2 w-[calc(100vw-1.5rem)] max-w-[290px] sm:w-64 max-h-[80vh] overflow-y-auto rounded-xl border border-hairline bg-surface-1 shadow-2xl p-3 z-50 space-y-2.5 text-xs">
                {/* Mobile-only Account + Search + Quick Switches */}
                <div className="sm:hidden space-y-2.5 border-b border-hairline pb-2.5">
                  {user && (
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="rounded-full p-[1.5px] bg-gradient-to-br from-fuel-amber to-fuel-orange shrink-0">
                          <div className="flex h-7 w-7 items-center justify-center rounded-full bg-surface-2 text-[11px] font-bold text-ink">
                            {initials}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-ink truncate">
                            {user.full_name || user.username}
                          </p>
                          <p className="text-[10px] font-mono uppercase text-fuel-amber truncate">
                            {t({ ADMIN: "Admin", MANAGER: "Manager", OPERATOR: "Employee" }[user.role] ?? user.role)}
                            {activePump ? ` · ${activePump.name}` : ""}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => queryClient.invalidateQueries()}
                        className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface-2 px-2 py-0.5 text-[10px] font-mono text-ink-muted shrink-0"
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${syncState.ok ? "bg-emerald-500" : "bg-rose-500"}`} />
                        {syncState.ok ? "Synced" : "Retry"}
                      </button>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPrefsOpen(false);
                        setCashCalcOpen(true);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-hairline bg-surface-2 px-2.5 py-2 text-xs font-semibold text-ink"
                    >
                      <Calculator size={13} /> {t("Cash")}
                    </button>
                    <ThemeToggle />
                    {onOpenCmdK && (
                      <button
                        type="button"
                        onClick={() => {
                          setPrefsOpen(false);
                          onOpenCmdK();
                        }}
                        className="rounded-lg border border-hairline bg-surface-2 px-2.5 py-2 text-xs font-mono text-ink-muted"
                      >
                        <Command size={13} className="inline mr-1" />
                        Search
                      </button>
                    )}
                  </div>
                </div>

                <div className="font-bold text-ink border-b border-hairline pb-1.5">
                  Display &amp; Forecourt Mode
                </div>
                {(
                  [
                    { label: "Easy Read (Large Text)", checked: easyRead, onToggle: () => setEasyRead(!easyRead) },
                    { label: "Compact Table Rows", checked: density === "compact", onToggle: () => setDensity(density === "compact" ? "comfort" : "compact") },
                    { label: "Sunlight High-Contrast", checked: sunlightMode, onToggle: () => setSunlightMode(!sunlightMode) },
                    { label: "Save Chime Sound", checked: soundEnabled, onToggle: () => setSoundEnabled(!soundEnabled) },
                    {
                      label: "Focus Fullscreen",
                      checked: focusMode,
                      onToggle: () => {
                        setFocusMode(!focusMode);
                        setPrefsOpen(false);
                      },
                    },
                    { label: "Practice / Demo Mode", checked: demoMode, onToggle: () => setDemoMode(!demoMode) },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    role="switch"
                    aria-checked={item.checked}
                    onClick={item.onToggle}
                    className="w-full flex items-center justify-between gap-3 py-1 text-left cursor-pointer"
                  >
                    <span className="text-xs text-ink">{item.label}</span>
                    <span
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        item.checked ? "bg-fuel-amber" : "bg-surface-3 border border-hairline-strong"
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                          item.checked ? "translate-x-6" : "translate-x-1"
                        }`}
                      />
                    </span>
                  </button>
                ))}
                {onLockPin && (
                  <button
                    type="button"
                    onClick={() => {
                      setPrefsOpen(false);
                      onLockPin();
                    }}
                    className="w-full mt-1 h-10 flex items-center justify-center gap-2 rounded-xl border border-hairline-strong bg-surface-2 font-semibold text-ink hover:bg-surface-3 cursor-pointer"
                  >
                    <Lock size={14} /> Lock Screen (PIN)
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleLogout}
                  className="sm:hidden w-full h-10 flex items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 font-semibold text-rose-500 cursor-pointer"
                >
                  <LogOut size={14} /> {t("Logout")}
                </button>
              </div>
            )}
          </div>

          {/* Quick Cash Counter trigger inside popover/desktop */}
          <div className="hidden sm:block">
            <button
              onClick={handleLogout}
              className="flex items-center gap-1.5 rounded-lg border border-hairline bg-surface-2 px-2.5 h-[34px] text-xs font-medium text-ink-muted hover:bg-surface-3 hover:text-ink transition cursor-pointer"
              title={t("Logout")}
            >
              <LogOut size={13} />
              <span className="hidden lg:inline">{t("Logout")}</span>
            </button>
          </div>
        </div>
    </header>
  );
}
