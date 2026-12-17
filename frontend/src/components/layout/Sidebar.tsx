import { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import {
  Activity,
  BarChart3,
  BookOpen,
  Camera,
  ClipboardCheck,
  Clock,
  FileCode,
  FileText,
  Fuel,
  History,
  Landmark,
  LayoutGrid,
  ShieldCheck,
  Tag,
  TrendingUp,
  Truck,
  UserCog,
  Users,
  Wallet,
  X,
  Zap,
  ChevronDown,
  ChevronRight,
  Star,
} from "lucide-react";

import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import type { UserRole } from "@/features/auth/services/authService";
import { useLanguage } from "@/i18n/LanguageContext";
import { usePreferences } from "@/lib/preferences";
import PumpSwitcher from "./PumpSwitcher";

interface MenuItem {
  title: string;
  path: string;
  icon: React.ComponentType<{ size?: number }>;
  /** If set, only these roles see this item. Omit = visible to all. */
  allowedRoles?: UserRole[];
}

interface MenuGroup {
  section: string;
  items: MenuItem[];
  /** If set, only these roles see this entire section. */
  allowedRoles?: UserRole[];
  /** Collapse this section by default to reduce visual clutter. */
  defaultCollapsed?: boolean;
}

const menuItems: MenuGroup[] = [
  {
    section: "Dashboards",
    allowedRoles: ["ADMIN", "MANAGER"],
    items: [
      { title: "Business Dashboard", path: "/dashboard/business", icon: LayoutGrid },
      { title: "Products & Dip", path: "/dashboard/business?tab=products", icon: Fuel },
      { title: "Employees & Shifts", path: "/dashboard/business?tab=employees", icon: UserCog },
      { title: "Customers & Credit", path: "/dashboard/business?tab=customers", icon: Users },
      { title: "Profits & Cashflow", path: "/dashboard/business?tab=profits", icon: TrendingUp },
      { title: "Command Center", path: "/dashboard/command-center", icon: Activity },
    ],
  },
  {
    section: "Hyper Shift & DSR",
    items: [
      { title: "Daily Register (DSR)", path: "/dashboard", icon: BookOpen },
      { title: "Hyper Shift Closing", path: "/dashboard/hyper-shift", icon: Clock, allowedRoles: ["ADMIN", "MANAGER"] },
      { title: "5-Step Day Closing", path: "/dashboard/day-closing", icon: ClipboardCheck, allowedRoles: ["ADMIN", "MANAGER"] },
      { title: "Forecourt Quick Slip", path: "/dashboard/slips?tab=quick", icon: Zap },
      { title: "AI OCR Slip Scan", path: "/dashboard/slips", icon: Camera },
      { title: "Stored Slips & Bills", path: "/dashboard/slips?tab=list", icon: FileText },
    ],
  },
  {
    section: "Petroleum & Tanks",
    allowedRoles: ["ADMIN", "MANAGER"],
    items: [
      { title: "Tanks & Dip Readings", path: "/dashboard/inventory", icon: Fuel },
      { title: "Tanker Deliveries", path: "/dashboard/inventory?tab=deliveries", icon: Truck },
      { title: "Nozzles & 6 AM Pricing", path: "/dashboard/inventory?tab=setup", icon: Tag },
    ],
  },
  {
    section: "Customers & Fleet",
    allowedRoles: ["ADMIN", "MANAGER"],
    items: [
      { title: "Credit Customers", path: "/dashboard/customers", icon: Users },
      { title: "Fleet Vehicles", path: "/dashboard/customers?tab=vehicles", icon: Truck },
      { title: "Payments Received", path: "/dashboard/customers?tab=payments", icon: Wallet },
    ],
  },
  {
    section: "Finance & Reports",
    allowedRoles: ["ADMIN", "MANAGER"],
    items: [
      { title: "Cash & Bank Accounts", path: "/dashboard/money", icon: Landmark },
      { title: "Commission & P&L", path: "/dashboard/money?tab=profit", icon: TrendingUp },
      { title: "DSR & 7 Reports", path: "/dashboard/money?tab=reports", icon: BarChart3 },
    ],
  },
  {
    section: "Staff & Admin",
    allowedRoles: ["ADMIN", "MANAGER"],
    items: [
      { title: "Staff & Payroll", path: "/dashboard/settings", icon: UserCog },
      { title: "Tally Prime XML", path: "/dashboard/settings?tab=tally", icon: FileCode },
      { title: "Activity Log", path: "/dashboard/settings?tab=audit", icon: History },
      { title: "Users & Backup", path: "/dashboard/settings?tab=users", icon: ShieldCheck, allowedRoles: ["ADMIN"] },
    ],
  },
];

interface SidebarProps {
  isOpen: boolean;
  isMini?: boolean;
  onClose: () => void;
}

export default function Sidebar({ isOpen, isMini = false, onClose }: SidebarProps) {
  const { t } = useLanguage();
  const { favorites, toggleFavorite } = usePreferences();
  const { hasRole } = useCurrentUser();
  const location = useLocation();
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const group of menuItems) {
      if (group.defaultCollapsed) {
        const hasActiveChild = group.items.some((item) => location.pathname.startsWith(item.path));
        initial[group.section] = !hasActiveChild;
      }
    }
    return initial;
  });

  const toggleSection = (section: string) => {
    setCollapsedSections((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  /** Check whether the current user can see a given item / section. */
  function isAllowed(roles?: UserRole[]): boolean {
    if (!roles || roles.length === 0) return true;
    return hasRole(...roles);
  }

  function isItemActive(path: string): boolean {
    const [targetPath, targetQuery] = path.split("?");
    if (location.pathname !== targetPath) return false;
    const currentTab = new URLSearchParams(location.search).get("tab");
    if (targetQuery) {
      const targetTab = new URLSearchParams(targetQuery).get("tab");
      return currentTab === targetTab;
    }
    return !currentTab;
  }

  const handleNavClick = () => {
    // Only close drawer automatically on small mobile screens (< 768px)
    if (window.innerWidth < 768) {
      onClose();
    }
  };

  return (
    <>
      {/* Mobile overlay backdrop */}
      <div
        className={`fixed inset-0 z-40 bg-black/70 backdrop-blur-sm md:hidden transition-opacity duration-300 ${
          isOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        }`}
        onClick={onClose}
      />

      {/* Deep Navy PetroByte / PetrolSoft ERP Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex flex-col border-r border-white/10 bg-[#0F2744] dark:bg-[#091326] text-slate-100 font-sans transition-all duration-200 ${
          isMini ? "md:w-[68px]" : "w-[240px]"
        } ${
          isOpen ? "translate-x-0 md:ml-0" : "-translate-x-full md:-ml-[240px]"
        } md:static md:z-30`}
      >
        {/* Brand Header */}
        <div className="flex h-14 items-center justify-between border-b border-white/10 px-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] text-white shadow-sm">
              <Fuel size={16} strokeWidth={2.25} />
            </div>
            {!isMini && (
              <div className="leading-tight min-w-0">
                <p className="text-sm font-bold tracking-tight text-white truncate">
                  PumpLedger
                </p>
                <p className="text-[10px] font-mono text-sky-300 uppercase tracking-wider">
                  Petrol ERP
                </p>
              </div>
            )}
          </div>

          <button
            onClick={onClose}
            className="md:hidden rounded-lg min-h-[44px] min-w-[44px] flex items-center justify-center hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer transition"
            aria-label="Close menu"
            title="Close sidebar"
          >
            <X size={18} />
          </button>
        </div>

        {/* Active Pump Switcher Badge */}
        {!isMini && (
          <div className="relative z-30 px-3 py-2.5 border-b border-white/10 bg-white/[0.04] [&_button]:text-white [&_span]:text-slate-200">
            <PumpSwitcher />
          </div>
        )}

        {/* Nav List */}
        <nav className="flex-1 flex flex-col justify-between overflow-y-auto px-2.5 py-3.5 gap-4">
          <div className="space-y-4">
            {/* Pinned Favorites */}
            {!isMini && favorites.length > 0 && (() => {
              const allItems = menuItems.flatMap((g) => g.items).filter((i) => isAllowed(i.allowedRoles));
              const favItems = allItems.filter((i) => favorites.includes(i.path));
              if (favItems.length === 0) return null;
              return (
                <div>
                  <div className="mb-1.5 flex items-center gap-1.5 px-2.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-sky-300">
                    <Star size={10} className="fill-current" />
                    <span>Pinned</span>
                  </div>
                  <div className="space-y-0.5">
                    {favItems.map((item) => {
                      const Icon = item.icon;
                      return (
                        <NavLink
                          key={`fav-${item.path}`}
                          to={item.path}
                          end={item.path === "/dashboard"}
                          onClick={handleNavClick}
                          className={({ isActive }) =>
                            `group flex items-center gap-2.5 min-h-[44px] md:min-h-[36px] py-1.5 px-2.5 text-[13px] rounded-lg transition-colors ${
                              isActive
                                ? "bg-[#2563EB] text-white font-semibold shadow-sm"
                                : "text-slate-300 hover:bg-white/10 hover:text-white font-medium"
                            }`
                          }
                        >
                          <Icon size={16} />
                          <span className="truncate">{t(item.title)}</span>
                        </NavLink>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* All PetroByte / PetrolSoft ERP Sections */}
            {menuItems
              .filter((group) => isAllowed(group.allowedRoles))
              .map((group) => {
                const visibleItems = group.items.filter((item) => isAllowed(item.allowedRoles));
                if (visibleItems.length === 0) return null;
                const isCollapsed = Boolean(collapsedSections[group.section]);
                return (
                  <div key={group.section}>
                    {!isMini && (
                      <button
                        type="button"
                        onClick={() => toggleSection(group.section)}
                        className="mb-1.5 flex w-full items-center justify-between px-2.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-slate-400 hover:text-white cursor-pointer transition"
                      >
                        <span>{t(group.section)}</span>
                        {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                      </button>
                    )}
                    {!isCollapsed && (
                      <div className="space-y-0.5">
                        {visibleItems.map((item) => {
                          const Icon = item.icon;
                          const active = isItemActive(item.path);
                          return (
                            <NavLink
                              key={item.path}
                              to={item.path}
                              data-tour={item.path === "/dashboard/slips" ? "nav-slips" : undefined}
                              onClick={handleNavClick}
                              title={isMini ? t(item.title) : undefined}
                              className={`group flex items-center ${isMini ? "justify-center px-2" : "gap-2.5 px-2.5"} min-h-[44px] md:min-h-[34px] py-1.5 text-[12.5px] rounded-lg transition-colors ${
                                active
                                  ? "bg-[#2563EB] text-white font-semibold shadow-sm"
                                  : "text-slate-300 hover:bg-white/10 hover:text-white font-medium"
                              }`}
                            >
                              <span className={active ? "text-white shrink-0" : "text-sky-300/80 group-hover:text-white shrink-0"}>
                                <Icon size={15} />
                              </span>
                              {!isMini && (
                                <>
                                  <span className="flex-1 truncate">{t(item.title)}</span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      toggleFavorite(item.path);
                                    }}
                                    title="Pin / Unpin favorite"
                                    className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-sky-300 transition cursor-pointer"
                                  >
                                    <Star
                                      size={11}
                                      className={favorites.includes(item.path) ? "fill-current text-sky-300" : ""}
                                    />
                                  </button>
                                </>
                              )}
                            </NavLink>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        </nav>

        {/* Footer */}
        <div className="border-t border-white/10 px-4 py-2.5 flex items-center justify-between">
          {!isMini && (
            <p className="text-[10px] font-mono text-slate-400">
              PumpLedger ERP
            </p>
          )}
          <span className="relative flex h-2 w-2 rounded-full bg-emerald-400" title="Live" />
        </div>
      </aside>
    </>
  );
}

