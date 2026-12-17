import { useEffect, useState } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  BookOpen,
  Fuel,
  LayoutGrid,
  Menu,
  Plus,
  Maximize2,
  Download,
  Loader2,
  FlaskConical,
  ChevronRight,
} from "lucide-react";

import Sidebar from "../components/layout/Sidebar";
import Navbar from "../components/layout/Navbar";
import OfflineBanner from "../components/layout/OfflineBanner";
import { CommandPalette } from "../components/layout/CommandPalette";
import { PinLockOverlay } from "../components/layout/PinLockOverlay";
import { OnboardingTourWizard } from "../features/guide/OnboardingTourWizard";
import { isAuthenticated } from "../features/auth/services/authService";
import { useCurrentUser } from "../features/auth/hooks/useCurrentUser";
import { useLanguage } from "@/i18n/LanguageContext";
import { usePreferences } from "@/lib/preferences";

export default function AppLayout() {
  const { t } = useLanguage();
  const { user } = useCurrentUser();
  const location = useLocation();
  const { focusMode, setFocusMode, demoMode, setDemoMode } = usePreferences();

  const [sidebarOpen, setSidebarOpen] = useState(() => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      return false;
    }
    try {
      const saved = localStorage.getItem("sidebar_open");
      return saved !== null ? JSON.parse(saved) : true;
    } catch {
      return true;
    }
  });
  const [sidebarMini, setSidebarMini] = useState(() => {
    try {
      return localStorage.getItem("sidebar_mini") === "true";
    } catch {
      return false;
    }
  });

  const [cmdOpen, setCmdOpen] = useState(false);
  const [pinLocked, setPinLocked] = useState(false);
  const [slowServer, setSlowServer] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [installDismissed, setInstallDismissed] = useState(
    () => localStorage.getItem("pwa_install_dismissed") === "true"
  );

  useEffect(() => {
    const onSlow = (e: Event) => setSlowServer(Boolean((e as CustomEvent).detail));
    const onInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener("pumpledger:slow-server", onSlow);
    window.addEventListener("beforeinstallprompt", onInstall);
    return () => {
      window.removeEventListener("pumpledger:slow-server", onSlow);
      window.removeEventListener("beforeinstallprompt", onInstall);
    };
  }, []);

  // 10-minute inactivity auto-lock for PIN Quick-Switch
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setPinLocked(true), 10 * 60 * 1000);
    };
    const events = ["mousedown", "keydown", "touchstart"];
    events.forEach((ev) => window.addEventListener(ev, reset, { passive: true }));
    reset();
    return () => {
      clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, reset));
    };
  }, []);

  const handleToggleSidebar = () => {
    if (window.innerWidth >= 768) {
      setSidebarMini((prev) => {
        const next = !prev;
        localStorage.setItem("sidebar_mini", String(next));
        return next;
      });
      if (!sidebarOpen) setSidebarOpen(true);
    } else {
      setSidebarOpen((prev: boolean) => {
        const next = !prev;
        localStorage.setItem("sidebar_open", JSON.stringify(next));
        return next;
      });
    }
  };

  if (!isAuthenticated()) {
    return <Navigate to="/login" replace />;
  }

  // Role-based home redirect for Operators landing on /dashboard
  if (user?.role === "OPERATOR" && location.pathname === "/dashboard") {
    return <Navigate to="/dashboard/quick-entry" replace />;
  }

  const segments = location.pathname.split("/").filter(Boolean);

  return (
    <div className="flex h-[100dvh] w-full max-w-full bg-canvas overflow-hidden">
      {!focusMode && (
        <Sidebar
          isOpen={sidebarOpen}
          isMini={sidebarMini}
          onClose={() => setSidebarOpen(false)}
        />
      )}

      <div className="flex flex-1 min-w-0 flex-col overflow-hidden transition-all duration-300">
        {!focusMode && (
          <Navbar
            onMenuClick={handleToggleSidebar}
            isSidebarOpen={sidebarOpen}
            onOpenCmdK={() => setCmdOpen(true)}
            onLockPin={() => setPinLocked(true)}
          />
        )}

        <OfflineBanner />

        {/* Render Cold-Start Wake-Up Banner */}
        {slowServer && (
          <div className="bg-amber-500/15 border-b border-amber-500/30 px-3 py-2 text-[11px] sm:text-xs font-semibold text-amber-600 dark:text-amber-300 flex items-center justify-center gap-2 text-center no-print">
            <Loader2 size={14} className="animate-spin shrink-0" />
            <span>Waking up server (~20s on free tier)... Your data is safe.</span>
          </div>
        )}

        {/* Demo / Practice Mode Banner */}
        {demoMode && (
          <div className="bg-indigo-500/15 border-b border-indigo-500/30 px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-indigo-500 flex flex-wrap items-center justify-between gap-2 no-print">
            <span className="flex items-center gap-1.5">
              <FlaskConical size={13} className="shrink-0" /> Practice / Demo Mode Active
            </span>
            <button
              type="button"
              onClick={() => setDemoMode(false)}
              className="underline cursor-pointer"
            >
              Exit Practice Mode
            </button>
          </div>
        )}

        {/* PWA Install App Banner */}
        {installPrompt && !installDismissed && (
          <div className="bg-emerald-500/10 border-b border-emerald-500/30 px-3 py-2 text-[11px] sm:text-xs flex flex-wrap items-center justify-between gap-2 no-print">
            <span className="font-semibold text-emerald-600 dark:text-emerald-300 flex items-center gap-1.5">
              <Download size={14} className="shrink-0" /> Install PumpLedgerAI for native speed.
            </span>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={async () => {
                  await installPrompt.prompt();
                  setInstallPrompt(null);
                }}
                className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
              >
                Install App
              </button>
              <button
                type="button"
                onClick={() => {
                  setInstallDismissed(true);
                  localStorage.setItem("pwa_install_dismissed", "true");
                }}
                className="text-ink-muted hover:text-ink cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        <main className="relative flex-1 min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain bg-canvas p-3 sm:p-5 lg:p-7">

          {/* Focus Mode Exit Pill */}
          {focusMode && (
            <button
              type="button"
              onClick={() => setFocusMode(false)}
              className="fixed top-3 right-4 z-50 inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface-1 px-3 py-1.5 text-xs font-bold text-ink shadow-lg hover:bg-surface-2 cursor-pointer no-print"
            >
              <Maximize2 size={12} /> Exit Focus Mode
            </button>
          )}

          {/* Quick-Jump Breadcrumbs */}
          {segments.length > 1 && !focusMode && (
            <div className="relative z-10 mb-3 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted no-print">
              <Link to="/dashboard" className="hover:text-ink font-medium">
                {t("Dashboard")}
              </Link>
              {segments.slice(1).map((seg, i) => {
                const to = "/" + segments.slice(0, i + 2).join("/");
                const label = seg.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
                const isLast = i === segments.length - 2;
                return (
                  <span key={to} className="flex items-center gap-1.5">
                    <ChevronRight size={11} />
                    {isLast ? (
                      <span className="font-semibold text-ink">{label}</span>
                    ) : (
                      <Link to={to} className="hover:text-ink">
                        {label}
                      </Link>
                    )}
                  </span>
                );
              })}
            </div>
          )}

          <div
            key={location.pathname}
            className="relative page-enter min-w-0 pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:pb-0"
          >
            <Outlet />
          </div>
        </main>

        {/* PetroByte Mobile 5-Slot Bottom Navigation (Dashboards | Register | + Slip | Tanks | Modules) */}
        {!focusMode && (
          <nav className="md:hidden fixed bottom-2 left-2.5 right-2.5 z-40 flex items-center justify-around rounded-2xl border border-hairline-strong bg-surface-1/95 backdrop-blur-md px-1.5 py-1.5 mb-[env(safe-area-inset-bottom)] shadow-lg no-print">
            {user?.role !== "OPERATOR" && (
              <NavLink
                to="/dashboard/business"
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-0.5 min-w-[54px] min-h-[44px] text-[10px] font-semibold px-2 py-1 rounded-xl transition-colors ${
                    isActive ? "bg-blue-600/10 text-[#2563EB] dark:text-sky-400" : "text-ink-muted"
                  }`
                }
              >
                <LayoutGrid size={17} />
                <span>Dashboards</span>
              </NavLink>
            )}

            <NavLink
              to="/dashboard"
              end
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-0.5 min-w-[54px] min-h-[44px] text-[10px] font-semibold px-2 py-1 rounded-xl transition-colors ${
                  isActive ? "bg-blue-600/10 text-[#2563EB] dark:text-sky-400" : "text-ink-muted"
                }`
              }
            >
              <BookOpen size={17} />
              <span>{t("Register")}</span>
            </NavLink>

            <NavLink
              to="/dashboard/slips"
              data-tour="nav-slips"
              aria-label="Scan or Quick Slip"
              className="flex h-11 w-12 shrink-0 items-center justify-center rounded-xl bg-[#2563EB] text-white shadow-sm active:scale-95 transition-transform"
              title="Scan or Quick Slip"
            >
              <Plus size={20} strokeWidth={2.5} />
            </NavLink>

            {user?.role !== "OPERATOR" && (
              <NavLink
                to="/dashboard/inventory"
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-0.5 min-w-[54px] min-h-[44px] text-[10px] font-semibold px-2 py-1 rounded-xl transition-colors ${
                    isActive ? "bg-blue-600/10 text-[#2563EB] dark:text-sky-400" : "text-ink-muted"
                  }`
                }
              >
                <Fuel size={17} />
                <span>{t("Tanks")}</span>
              </NavLink>
            )}

            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="flex flex-col items-center justify-center gap-0.5 min-w-[54px] min-h-[44px] text-[10px] font-semibold px-2 py-1 rounded-xl text-ink-muted hover:text-ink cursor-pointer"
            >
              <Menu size={17} />
              <span>Modules</span>
            </button>
          </nav>
        )}
      </div>

      <CommandPalette open={cmdOpen} onOpenChange={setCmdOpen} />
      <PinLockOverlay locked={pinLocked} onUnlock={() => setPinLocked(false)} />
      <OnboardingTourWizard />
    </div>
  );
}
