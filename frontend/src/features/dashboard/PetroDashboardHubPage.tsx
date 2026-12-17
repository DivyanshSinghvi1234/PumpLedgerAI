import { lazy, Suspense } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Activity,
  BarChart3,
  BookOpen,
  Camera,
  CheckCircle2,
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
  Zap,
} from "lucide-react";

import LoadingState from "@/components/common/LoadingState";
import { HubHeader } from "@/components/common/HubHeader";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";

const DashboardPage = lazy(() => import("./DashboardPage"));
const StockVarianceCard = lazy(() => import("./components/StockVarianceCard"));
const StockReconciliationTab = lazy(() => import("@/features/inventory/components/StockReconciliationTab"));
const ShiftSettlementPage = lazy(() => import("@/features/shifts/ShiftSettlementPage"));
const DebtorAgingCard = lazy(() => import("./components/DebtorAgingCard"));
const CustomerAnalyticsCard = lazy(() => import("./components/CustomerAnalyticsCard"));
const CustomerListPage = lazy(() => import("@/features/customers/CustomerListPage"));
const CommandCenterPage = lazy(() => import("@/features/command-center/CommandCenterPage"));

type PetroTab = "business" | "products" | "employees" | "customers" | "profits" | "modules";

const TABS: { key: PetroTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: "business", label: "Business", icon: Activity },
  { key: "products", label: "Products & Dip", icon: Fuel },
  { key: "employees", label: "Employees & Shifts", icon: UserCog },
  { key: "customers", label: "Customers & Credit", icon: Users },
  { key: "profits", label: "Profits & Cashflow", icon: TrendingUp },
  { key: "modules", label: "All Modules", icon: LayoutGrid },
];

const ALL_ERP_MODULES = [
  { title: "Daily Register (DSR)", desc: "Meters, Slips, Notes & Book", to: "/dashboard/register", icon: BookOpen, color: "bg-blue-600/10 text-blue-600 dark:text-sky-400" },
  { title: "Hyper Shift Closing", desc: "Shift-wise nozzle & POS tally", to: "/dashboard/hyper-shift", icon: Clock, color: "bg-indigo-600/10 text-indigo-600 dark:text-indigo-400" },
  { title: "5-Step Day Closing", desc: "Guided 8 PM audit & lock", to: "/dashboard/day-closing", icon: ClipboardCheck, color: "bg-emerald-600/10 text-emerald-600 dark:text-emerald-400" },
  { title: "Forecourt Quick Slip", desc: "Fast credit / cash / UPI entry", to: "/dashboard/slips?tab=quick", icon: Zap, color: "bg-amber-600/10 text-amber-600 dark:text-amber-400" },
  { title: "AI OCR Slip Scan", desc: "Photo to auto-filled voucher", to: "/dashboard/slips", icon: Camera, color: "bg-blue-600/10 text-blue-600 dark:text-sky-400" },
  { title: "Stored Slips & Bills", desc: "Search, settle & WhatsApp", to: "/dashboard/slips?tab=list", icon: FileText, color: "bg-slate-600/10 text-slate-700 dark:text-slate-300" },
  { title: "Tanks & Dip Readings", desc: "Underground levels & loss", to: "/dashboard/inventory", icon: Fuel, color: "bg-cyan-600/10 text-cyan-600 dark:text-cyan-400" },
  { title: "Tanker Deliveries", desc: "OMC indents & decantation", to: "/dashboard/inventory?tab=deliveries", icon: Truck, color: "bg-orange-600/10 text-orange-600 dark:text-orange-400" },
  { title: "Nozzles & 6 AM Rates", desc: "Dispensers & price schedules", to: "/dashboard/inventory?tab=setup", icon: Tag, color: "bg-violet-600/10 text-violet-600 dark:text-violet-400" },
  { title: "Credit Customers", desc: "Balances, limits & overdue", to: "/dashboard/customers", icon: Users, color: "bg-rose-600/10 text-rose-600 dark:text-rose-400" },
  { title: "Fleet Vehicles", desc: "Vehicle-wise fuel consumption", to: "/dashboard/customers?tab=vehicles", icon: Truck, color: "bg-blue-600/10 text-blue-600 dark:text-sky-400" },
  { title: "Receive Payments", desc: "Cash, UPI, RTGS collections", to: "/dashboard/customers?tab=payments", icon: Wallet, color: "bg-emerald-600/10 text-emerald-600 dark:text-emerald-400" },
  { title: "Cash & Bank Accounts", desc: "Balances, deposits & CSV match", to: "/dashboard/money", icon: Landmark, color: "bg-blue-600/10 text-blue-600 dark:text-sky-400" },
  { title: "DSR & 7 Reports", desc: "P&L, Aging, Cashflow, Ledger", to: "/dashboard/money?tab=reports", icon: BarChart3, color: "bg-indigo-600/10 text-indigo-600 dark:text-indigo-400" },
  { title: "Staff & Payroll", desc: "Attendance, advances & salary", to: "/dashboard/settings", icon: UserCog, color: "bg-teal-600/10 text-teal-600 dark:text-teal-400" },
  { title: "Tally Prime Export", desc: "Download XML vouchers & stock", to: "/dashboard/settings?tab=tally", icon: FileCode, color: "bg-purple-600/10 text-purple-600 dark:text-purple-400" },
  { title: "Activity Audit Log", desc: "Tamper-proof change history", to: "/dashboard/settings?tab=audit", icon: History, color: "bg-slate-600/10 text-slate-700 dark:text-slate-300" },
  { title: "Users & Backup", desc: "Roles, PINs & DB snapshots", to: "/dashboard/settings?tab=users", icon: ShieldCheck, color: "bg-emerald-600/10 text-emerald-600 dark:text-emerald-400" },
];

export default function PetroDashboardHubPage() {
  const { hasRole } = useCurrentUser();
  const isAdminOrManager = hasRole("ADMIN", "MANAGER");
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const activeTab: PetroTab =
    rawTab === "products" ||
    rawTab === "employees" ||
    rawTab === "customers" ||
    rawTab === "profits" ||
    rawTab === "modules"
      ? rawTab
      : "business";

  const setTab = (tab: PetroTab) => {
    setSearchParams(tab === "business" ? {} : { tab }, { replace: true });
  };

  return (
    <div className="space-y-5">
      <HubHeader<PetroTab>
        eyebrow="PETRO ERP · 5-DASHBOARD CONTROL CENTER"
        title="Station Dashboards & Modules"
        description="Switch seamlessly between Business Overview, Petroleum & Dip, Employees & Hyper Shifts, Credit Customers, and Profits."
        tabs={TABS.map((t) => {
          const Icon = t.icon;
          return { key: t.key, label: t.label, icon: <Icon className="h-4 w-4" /> };
        })}
        activeTab={activeTab}
        onTabChange={setTab}
        action={
          <Link
            to="/dashboard/register"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] px-3.5 min-h-[40px] sm:min-h-[36px] text-xs font-semibold text-white shadow-xs transition"
          >
            <BookOpen className="h-4 w-4" />
            Open Daily Register
          </Link>
        }
      />

      {/* Quick Module Launch Bar (1-tap jump to top ERP operations) */}
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
        {ALL_ERP_MODULES.slice(0, 8).map((mod) => {
          const Icon = mod.icon;
          return (
            <Link
              key={mod.to}
              to={mod.to}
              className="surface-card shrink-0 flex items-center gap-2 px-3 py-2 min-h-[44px] hover:border-[#F97316]/40 transition"
            >
              <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${mod.color}`}>
                <Icon className="h-3.5 w-3.5" />
              </span>
              <span className="text-xs font-semibold text-ink whitespace-nowrap">{mod.title}</span>
            </Link>
          );
        })}
      </div>

      <Suspense fallback={<LoadingState />}>
        {activeTab === "business" && <DashboardPage />}

        {activeTab === "products" && (
          <div className="space-y-5">
            <StockVarianceCard />
            <StockReconciliationTab isAdminOrManager={isAdminOrManager} />
          </div>
        )}

        {activeTab === "employees" && <ShiftSettlementPage />}

        {activeTab === "customers" && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <DebtorAgingCard />
              <CustomerAnalyticsCard />
            </div>
            <CustomerListPage />
          </div>
        )}

        {activeTab === "profits" && <CommandCenterPage />}

        {activeTab === "modules" && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {ALL_ERP_MODULES.map((mod) => {
              const Icon = mod.icon;
              return (
                <Link
                  key={mod.title}
                  to={mod.to}
                  className="surface-card p-4 flex flex-col justify-between gap-3 hover:border-[#F97316]/40 hover:shadow-sm transition min-h-[116px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${mod.color}`}>
                      <Icon className="h-5 w-5" />
                    </span>
                    <CheckCircle2 className="h-3.5 w-3.5 text-ink-tertiary opacity-40" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-ink leading-snug">{mod.title}</p>
                    <p className="text-[11px] text-ink-muted mt-0.5 line-clamp-2">{mod.desc}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </Suspense>
    </div>
  );
}
