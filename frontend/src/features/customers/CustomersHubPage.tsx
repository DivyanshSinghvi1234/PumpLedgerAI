import { lazy, Suspense, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus, Truck, Users, Wallet } from "lucide-react";

import LoadingState from "@/components/common/LoadingState";
import { HubHeader } from "@/components/common/HubHeader";
import { BigButton } from "@/components/common/BigButton";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";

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
  const { hasRole } = useCurrentUser();
  const canManage = hasRole("ADMIN", "MANAGER");
  const [addPartyTrigger, setAddPartyTrigger] = useState(0);

  const rawTab = searchParams.get("tab");
  const activeTab: CustomersTab =
    rawTab === "vehicles" || rawTab === "payments" ? rawTab : "customers";

  const setTab = (tab: CustomersTab) => {
    setSearchParams(tab === "customers" ? {} : { tab }, { replace: true });
  };

  return (
    <div className="space-y-4">
      <HubHeader
        title="Customers & Fleet"
        dataTour="customers-tabs"
        action={
          activeTab === "customers" && canManage ? (
            <BigButton
              variant="primary"
              size="md"
              onClick={() => setAddPartyTrigger((n) => n + 1)}
              className="whitespace-nowrap"
            >
              <Plus size={16} /> Add Party
            </BigButton>
          ) : undefined
        }
        tabs={TABS.map((t) => {
          const Icon = t.icon;
          return { key: t.key, label: t.label, icon: <Icon className="h-4 w-4" /> };
        })}
        activeTab={activeTab}
        onTabChange={setTab}
      />

      <div data-tour="customers-content">
        <Suspense fallback={<LoadingState />}>
          {activeTab === "customers" && (
            <CustomerListPage
              openAddTrigger={addPartyTrigger}
              hideInlineAddButton
            />
          )}
          {activeTab === "vehicles" && <VehicleListPage />}
          {activeTab === "payments" && <PaymentListPage />}
        </Suspense>
      </div>
    </div>
  );
}
