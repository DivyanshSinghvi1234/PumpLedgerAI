import { NavLink, useLocation } from "react-router-dom";
import {
  BarChart2,
  BookOpen,
  Camera,
  ClipboardCheck,
  Fuel,
  Gift,
  Home,
  ReceiptText,
  Settings,
  Users,
  UserCheck,
  Wallet,
  X,
} from "lucide-react";

import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import { useLanguage } from "@/i18n/LanguageContext";
import type { UserRole } from "@/features/auth/services/authService";
import PumpSwitcher from "./PumpSwitcher";

interface NavEntry {
  title: string;
  subLabel?: string;
  path: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  allowedRoles?: UserRole[];
  end?: boolean;
}

const MANAGER_OWNER_NAV_ITEMS: NavEntry[] = [
  { title: "Home", path: "/dashboard", icon: Home, end: true },
  {
    title: "Today's Closing",
    path: "/dashboard/day-closing",
    icon: ClipboardCheck,
    allowedRoles: ["ADMIN", "MANAGER"],
  },
  {
    title: "Register Book",
    path: "/dashboard/register",
    icon: BookOpen,
    allowedRoles: ["ADMIN", "MANAGER"],
  },
  {
    title: "Slips",
    path: "/dashboard/slips",
    icon: Camera,
  },
  {
    title: "Customers",
    path: "/dashboard/customers",
    icon: Users,
    allowedRoles: ["ADMIN", "MANAGER"],
  },
  {
    title: "Tanks",
    path: "/dashboard/inventory",
    icon: Fuel,
    allowedRoles: ["ADMIN", "MANAGER"],
  },
  {
    title: "Money",
    path: "/dashboard/money",
    icon: Wallet,
    allowedRoles: ["ADMIN", "MANAGER"],
  },
  {
    title: "Staff",
    path: "/dashboard/staff",
    icon: UserCheck,
    allowedRoles: ["ADMIN", "MANAGER"],
  },
  {
    title: "Lucky Draw",
    path: "/dashboard/lucky-draw",
    icon: Gift,
    allowedRoles: ["ADMIN", "MANAGER"],
  },
  {
    title: "Reports",
    path: "/dashboard/reports",
    icon: BarChart2,
    allowedRoles: ["ADMIN", "MANAGER"],
  },
  {
    title: "Settings",
    path: "/dashboard/settings",
    icon: Settings,
    allowedRoles: ["ADMIN", "MANAGER"],
  },
];

const ATTENDANT_NAV_ITEMS: NavEntry[] = [
  {
    title: "New Slip",
    path: "/dashboard/slips",
    icon: ReceiptText,
  },
  {
    title: "Coupon Entry",
    path: "/draw-entry",
    icon: Gift,
  },
  {
    title: "My Shift",
    path: "/dashboard",
    icon: Home,
    end: true,
  },
];

interface SidebarProps {
  isOpen: boolean;
  isMini?: boolean;
  onClose: () => void;
}

export default function Sidebar({ isOpen, isMini = false, onClose }: SidebarProps) {
  const { hasRole } = useCurrentUser();
  const { t } = useLanguage();
  const isAdminOrManager = hasRole("ADMIN", "MANAGER");
  const location = useLocation();

  const isAllowed = (roles?: UserRole[]) =>
    !roles || roles.length === 0 || hasRole(...roles);

  const isItemActive = (path: string, end?: boolean): boolean => {
    const [targetPath, targetQuery] = path.split("?");
    if (end) {
      return location.pathname === targetPath || location.pathname === `${targetPath}/`;
    }
    if (location.pathname !== targetPath) return false;
    const currentTab = new URLSearchParams(location.search).get("tab");
    if (targetQuery) {
      return currentTab === new URLSearchParams(targetQuery).get("tab");
    }
    return !currentTab;
  };

  const handleNavClick = () => {
    if (window.innerWidth < 768) {
      onClose();
    }
  };

  const visibleItems = isAdminOrManager
    ? MANAGER_OWNER_NAV_ITEMS.filter((item) => isAllowed(item.allowedRoles))
    : ATTENDANT_NAV_ITEMS;

  return (
    <>
      {/* Mobile overlay backdrop */}
      <div
        className={`fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] md:hidden transition-opacity duration-200 ${isOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
          }`}
        onClick={onClose}
      />

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex flex-col border-r border-[#D1D5DB] bg-white text-[#111827] font-sans transition-all duration-200 ${isMini ? "md:w-[68px]" : "w-[240px] md:w-[224px]"
          } ${isOpen ? "translate-x-0 md:ml-0" : "-translate-x-full md:-ml-[224px]"
          } md:static md:z-30`}
      >
        {/* Mobile Drawer Header */}
        <div className="flex md:hidden h-14 items-center justify-between border-b border-[#D1D5DB] bg-white px-4 text-[#111827]">
          <div className="flex items-center gap-2 min-w-0">
            <Fuel size={18} strokeWidth={2.25} className="text-[#C2410C]" />
            <span className="text-sm font-bold tracking-tight truncate">PumpLedgerAI</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg h-10 w-10 flex items-center justify-center hover:bg-[#F5F6F8] text-[#111827] cursor-pointer"
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        </div>

        {/* Mobile Active Pump Switcher */}
        <div className="md:hidden px-3 py-2.5 border-b border-[#D1D5DB] bg-[#FFF7ED]/70">
          <PumpSwitcher />
        </div>

        {/* Role-Based Navigation (Blueprint Section 2) */}
        <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-1" data-no-translate="true">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const active = isItemActive(item.path, item.end);
            return (
              <NavLink
                key={item.path}
                to={item.path}
                onClick={handleNavClick}
                title={isMini ? item.subLabel || item.title : undefined}
                data-tour={item.path === "/dashboard/slips" ? "nav-slips" : undefined}
                className={`relative group flex items-center ${isMini ? "justify-center px-2" : "gap-3 px-3.5"
                  } min-h-[48px] rounded-[12px] transition-colors ${active
                    ? "bg-[#FFF7ED] text-[#C2410C] font-semibold"
                    : "text-[#111827] hover:bg-[#F5F6F8] font-medium"
                  }`}
              >
                {active && !isMini && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-2 bottom-2 w-[4px] rounded-r-full bg-[#F97316]"
                  />
                )}
                <Icon
                  size={19}
                  className={
                    active
                      ? "text-[#C2410C] shrink-0"
                      : "text-[#4B5563] group-hover:text-[#111827] shrink-0"
                  }
                />
                {!isMini && (
                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="block text-[14px] truncate">{t(item.title)}</span>
                    {item.subLabel && (
                      <span className="block text-[11px] font-normal text-[#4B5563] truncate">
                        {item.subLabel}
                      </span>
                    )}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* Subtle Footer */}
        {!isMini && (
          <div className="border-t border-[#D1D5DB] px-4 py-2.5 flex items-center justify-between text-[11px] text-[#4B5563]">
            <span>PumpLedgerAI</span>
            <span className="h-2 w-2 rounded-full bg-[#15803D]" title="Online" />
          </div>
        )}
      </aside>
    </>
  );
}
