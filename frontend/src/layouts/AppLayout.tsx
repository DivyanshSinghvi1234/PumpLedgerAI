import { useEffect, useState } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  Camera,
  ChevronRight,
  Download,
  FlaskConical,
  Fuel,
  Home,
  Loader2,
  Maximize2,
  Menu,
  Plus,
  ReceiptText,
  Truck,
  Users,
  Wallet,
  X,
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
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export default function AppLayout() {
  const { lang, setLang, t, needsLanguagePrompt, dismissLanguagePrompt } = useLanguage();
  const { role } = useCurrentUser();
  const isOperator = role === "OPERATOR";
  const isOwner = role === "ADMIN";
  const location = useLocation();
  const { focusMode, setFocusMode, demoMode, setDemoMode } = usePreferences();
  const [quickAddOpen, setQuickAddOpen] = useState(false);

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

  if (!isAuthenticated()) {
    return <Navigate to="/login" replace />;
  }

  const segments = location.pathname.split("/").filter(Boolean);

  return (
    <div className="flex flex-col h-[100dvh] w-full max-w-full bg-[#F5F6F8] dark:bg-canvas overflow-hidden">
      {!focusMode && (
        <Navbar
          onOpenCmdK={() => setCmdOpen(true)}
          onLockPin={() => setPinLocked(true)}
        />
      )}

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {!focusMode && (
          <Sidebar
            isOpen={sidebarOpen}
            onClose={() => setSidebarOpen(false)}
          />
        )}

        <div className="flex flex-1 min-w-0 flex-col overflow-hidden">
          <OfflineBanner />

          {/* Render Cold-Start Wake-Up Banner */}
          {slowServer && (
            <div className="bg-amber-500/15 border-b border-amber-500/30 px-3 py-2 text-[11px] sm:text-xs font-semibold text-amber-700 flex items-center justify-center gap-2 text-center no-print">
              <Loader2 size={14} className="animate-spin shrink-0" />
              <span>Waking up server (~20s on free tier)... Your data is safe.</span>
            </div>
          )}

          {/* Demo / Practice Mode Banner */}
          {demoMode && (
            <div className="bg-indigo-500/15 border-b border-indigo-500/30 px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-indigo-600 flex flex-wrap items-center justify-between gap-2 no-print">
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
              <span className="font-semibold text-emerald-700 flex items-center gap-1.5">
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

          <main className="relative flex-1 min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain bg-[#F5F6F8] p-3.5 sm:p-5 lg:p-6">
            {/* First-Launch Per-User Language Picker */}
            {needsLanguagePrompt && (
              <div
                data-no-translate="true"
                className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#F97316]/40 bg-[#FFF7ED] px-4 py-3 text-sm text-[#111827] no-print"
              >
                <span className="font-semibold">
                  अपनी भाषा चुनें / Bhasha chunein / Choose language:
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      { code: "hi", label: "हिंदी" },
                      { code: "hinglish", label: "Hinglish" },
                      { code: "en", label: "English" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => setLang(opt.code)}
                      className={`min-h-[40px] rounded-xl px-4 text-sm font-bold border transition cursor-pointer ${
                        lang === opt.code
                          ? "bg-[#C2410C] text-white border-[#C2410C]"
                          : "bg-white text-[#111827] border-[#D1D5DB] hover:bg-[#FFEDD5]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={dismissLanguagePrompt}
                    aria-label="Dismiss language prompt"
                    className="p-2 text-[#4B5563] hover:text-[#111827] cursor-pointer"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>
            )}

            {focusMode && (
              <button
                type="button"
                onClick={() => setFocusMode(false)}
                className="fixed top-3 right-4 z-50 inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface-1 px-3 py-1.5 text-xs font-bold text-ink shadow-lg hover:bg-surface-2 cursor-pointer no-print"
              >
                <Maximize2 size={12} /> Exit Focus Mode
              </button>
            )}

            {/* Quick-Jump Breadcrumbs on secondary ERP pages */}
            {segments.length > 1 && !focusMode && (
              <div className="relative z-10 mb-3 flex flex-wrap items-center gap-1.5 text-[11px] text-[#6B7280] no-print">
                <Link to="/dashboard" className="hover:text-[#F97316] font-medium">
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
                        <span className="font-semibold text-[#111827] dark:text-ink">{label}</span>
                      ) : (
                        <Link to={to} className="hover:text-[#F97316]">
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
              className="relative page-enter min-w-0 pb-[calc(5.75rem+env(safe-area-inset-bottom))] md:pb-0"
            >
              <Outlet />
            </div>
          </main>
        </div>
      </div>

      {/* Role-Based Mobile Bottom Navigation (Blueprint Section 2) */}
      {!focusMode && (
        <nav
          aria-label="Mobile Navigation"
          data-no-translate="true"
          className="md:hidden fixed bottom-0 inset-x-0 z-30 flex items-center justify-around border-t border-[#D1D5DB] bg-white px-2 pt-1.5 pb-[calc(0.45rem+env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgba(17,24,39,0.06)] no-print"
        >
          {isOperator ? (
            <>
              <NavLink
                to="/dashboard/slips"
                data-tour="nav-slips"
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-1 min-w-[110px] min-h-[48px] py-1 text-[12px] font-semibold transition-colors ${
                    isActive ? "text-[#C2410C]" : "text-[#4B5563]"
                  }`
                }
              >
                <ReceiptText size={20} />
                <span>Slip lo · पर्ची</span>
              </NavLink>

              <NavLink
                to="/dashboard"
                end
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-1 min-w-[110px] min-h-[48px] py-1 text-[12px] font-semibold transition-colors ${
                    isActive ? "text-[#C2410C]" : "text-[#4B5563]"
                  }`
                }
              >
                <Home size={20} />
                <span>Meri shift · मेरी शिफ्ट</span>
              </NavLink>
            </>
          ) : isOwner ? (
            <>
              <NavLink
                to="/dashboard"
                end
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-1 min-w-[56px] min-h-[48px] py-1 text-[11px] font-semibold ${
                    isActive ? "text-[#C2410C]" : "text-[#4B5563]"
                  }`
                }
              >
                <Home size={19} />
                <span>Home</span>
              </NavLink>
              <NavLink
                to="/dashboard/money"
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-1 min-w-[56px] min-h-[48px] py-1 text-[11px] font-semibold ${
                    isActive ? "text-[#C2410C]" : "text-[#4B5563]"
                  }`
                }
              >
                <Wallet size={19} />
                <span>Paisa</span>
              </NavLink>
              <NavLink
                to="/dashboard/customers"
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-1 min-w-[56px] min-h-[48px] py-1 text-[11px] font-semibold ${
                    isActive ? "text-[#C2410C]" : "text-[#4B5563]"
                  }`
                }
              >
                <Users size={19} />
                <span>Udhaar</span>
              </NavLink>
              <NavLink
                to="/dashboard/inventory"
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-1 min-w-[56px] min-h-[48px] py-1 text-[11px] font-semibold ${
                    isActive ? "text-[#C2410C]" : "text-[#4B5563]"
                  }`
                }
              >
                <Fuel size={19} />
                <span>Tank</span>
              </NavLink>
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="flex flex-col items-center justify-center gap-1 min-w-[56px] min-h-[48px] py-1 text-[11px] font-semibold text-[#4B5563] hover:text-[#111827] cursor-pointer"
              >
                <Menu size={19} />
                <span>Aur</span>
              </button>
            </>
          ) : (
            <>
              <NavLink
                to="/dashboard"
                end
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-1 min-w-[56px] min-h-[48px] py-1 text-[11px] font-semibold ${
                    isActive ? "text-[#C2410C]" : "text-[#4B5563]"
                  }`
                }
              >
                <Home size={19} />
                <span>Aaj</span>
              </NavLink>
              <NavLink
                to="/dashboard/customers"
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-1 min-w-[56px] min-h-[48px] py-1 text-[11px] font-semibold ${
                    isActive ? "text-[#C2410C]" : "text-[#4B5563]"
                  }`
                }
              >
                <Users size={19} />
                <span>Udhaar</span>
              </NavLink>
              <button
                type="button"
                onClick={() => setQuickAddOpen(true)}
                aria-label="Quick Add"
                className="flex h-12 w-12 items-center justify-center rounded-full bg-[#C2410C] text-white shadow-md hover:bg-[#9A3412] cursor-pointer"
              >
                <Plus size={22} />
              </button>
              <NavLink
                to="/dashboard/inventory"
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-1 min-w-[56px] min-h-[48px] py-1 text-[11px] font-semibold ${
                    isActive ? "text-[#C2410C]" : "text-[#4B5563]"
                  }`
                }
              >
                <Fuel size={19} />
                <span>Tank</span>
              </NavLink>
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="flex flex-col items-center justify-center gap-1 min-w-[56px] min-h-[48px] py-1 text-[11px] font-semibold text-[#4B5563] hover:text-[#111827] cursor-pointer"
              >
                <Menu size={19} />
                <span>Aur</span>
              </button>
            </>
          )}
        </nav>
      )}

      {/* Manager Quick Add Sheet */}
      <Dialog open={quickAddOpen} onOpenChange={setQuickAddOpen}>
        <DialogContent className="bg-white border border-[#D1D5DB] rounded-[16px] sm:max-w-[400px] p-5">
          <DialogHeader>
            <DialogTitle className="text-[20px] font-bold text-[#111827]">Add Entry</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-2.5 pt-2">
            {[
              { label: "Slip photo", sub: "Camera / Upload slip", to: "/dashboard/slips", icon: Camera },
              { label: "Udhaar diya", sub: "Credit sale entry", to: "/dashboard/slips?tab=quick", icon: ReceiptText },
              { label: "Paisa mila", sub: "Record payment received", to: "/dashboard/customers?tab=payments", icon: Wallet },
              { label: "Kharcha", sub: "Daily register expense", to: "/dashboard/register", icon: Plus },
              { label: "Tanker aaya", sub: "Tanker delivery entry", to: "/dashboard/inventory?tab=deliveries", icon: Truck },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.label}
                  to={item.to}
                  onClick={() => setQuickAddOpen(false)}
                  className="flex items-center gap-3 rounded-[14px] border border-[#D1D5DB] bg-white px-4 py-3 hover:bg-[#FFF7ED] transition min-h-[52px]"
                >
                  <Icon size={20} className="text-[#C2410C] shrink-0" />
                  <div>
                    <p className="text-base font-bold text-[#111827]">{item.label}</p>
                    <p className="text-xs text-[#4B5563]">{item.sub}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      <CommandPalette open={cmdOpen} onOpenChange={setCmdOpen} />
      <PinLockOverlay locked={pinLocked} onUnlock={() => setPinLocked(false)} />
      <OnboardingTourWizard />
    </div>
  );
}
