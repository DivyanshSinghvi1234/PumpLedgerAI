import { lazy, Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { Truck, Users, Wallet } from "lucide-react";

import LoadingState from "@/components/common/LoadingState";

const CustomerListPage = lazy(() => import("@/features/customers/CustomerListPage"));
const VehicleListPage = lazy(() => import("@/features/vehicles/VehicleListPage"));
const PaymentListPage = lazy(() => import("@/features/payments/PaymentListPage"));

type CustomersTab = "customers" | "vehicles" | "payments";

const TABS: { key: CustomersTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: "customers", label: "Customers & Dues", icon: Users },
  { key: "vehicles", label: "Vehicles", icon: Truck },
  { key: "payments", label: "Payments Received", icon: Wallet },
];

export default function CustomersHubPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const activeTab: CustomersTab =
    rawTab === "vehicles" || rawTab === "payments" ? rawTab : "customers";

  const setTab = (tab: CustomersTab) => {
    setSearchParams(tab === "customers" ? {} : { tab }, { replace: true });
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-ink">Customers &amp; Vehicles</h1>
        <p className="text-xs text-ink-muted mt-0.5">
          Track credit balances, vehicle-wise fuel slips, and record payments (auto-updates Cash &amp; Bank balances).
        </p>
      </div>

      <div data-tour="customers-tabs" className="flex rounded-xl border border-hairline bg-surface-2/80 p-1 gap-1 overflow-x-auto">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs sm:text-sm transition-all whitespace-nowrap cursor-pointer min-h-[38px] flex-1 sm:flex-initial ${
                active
                  ? "bg-surface-1 text-ink font-bold shadow-sm border border-hairline"
                  : "text-ink-muted hover:text-ink font-medium"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0 text-fuel-amber" />
              {t.label}
            </button>
          );
        })}
      </div>

      <div data-tour="customers-content">
        <Suspense fallback={<LoadingState />}>
          {activeTab === "customers" && <CustomerListPage />}
          {activeTab === "vehicles" && <VehicleListPage />}
          {activeTab === "payments" && <PaymentListPage />}
        </Suspense>
      </div>
    </div>
  );
}
