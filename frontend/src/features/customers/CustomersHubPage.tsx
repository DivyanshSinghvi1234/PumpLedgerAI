import { lazy, Suspense, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";

import LoadingState from "@/components/common/LoadingState";
import { HubHeader } from "@/components/common/HubHeader";
import { Button } from "@/components/ui/button";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";

const CustomerListPage = lazy(() => import("@/features/customers/CustomerListPage"));
const VehicleListPage = lazy(() => import("@/features/vehicles/VehicleListPage"));
const PaymentListPage = lazy(() => import("@/features/payments/PaymentListPage"));

type CreditTab = "parties" | "vehicles" | "payments";

const TABS: { key: CreditTab; label: string }[] = [
  { key: "parties", label: "Parties" },
  { key: "vehicles", label: "Vehicles" },
  { key: "payments", label: "Payments" },
];

export default function CustomersHubPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { hasRole } = useCurrentUser();
  const canManage = hasRole("ADMIN", "MANAGER");

  const [addPartyTrigger, setAddPartyTrigger] = useState(0);
  const [addVehicleTrigger, setAddVehicleTrigger] = useState(0);
  const [addPaymentTrigger, setAddPaymentTrigger] = useState(0);

  const rawTab = searchParams.get("tab");
  const activeTab: CreditTab =
    rawTab === "payments" ? "payments" : rawTab === "vehicles" ? "vehicles" : "parties";

  const setTab = (tab: CreditTab) => {
    setSearchParams(tab === "parties" ? {} : { tab }, { replace: true });
  };

  return (
    <div className="space-y-4">
      <HubHeader
        title="Customers"
        dataTour="customers-tabs"
        action={
          canManage ? (
            activeTab === "parties" ? (
              <Button
                type="button"
                size="lg"
                onClick={() => setAddPartyTrigger((n) => n + 1)}
                className="h-10 rounded-[10px] px-4 font-semibold"
              >
                <Plus size={16} />
                Add Party
              </Button>
            ) : activeTab === "vehicles" ? (
              <Button
                type="button"
                size="lg"
                onClick={() => setAddVehicleTrigger((n) => n + 1)}
                className="h-10 rounded-[10px] px-4 font-semibold"
              >
                <Plus size={16} />
                Add Vehicle
              </Button>
            ) : (
              <Button
                type="button"
                size="lg"
                onClick={() => setAddPaymentTrigger((n) => n + 1)}
                className="h-10 rounded-[10px] px-4 font-semibold"
              >
                <Plus size={16} />
                Receive Payment
              </Button>
            )
          ) : undefined
        }
        tabs={TABS}
        activeTab={activeTab}
        onTabChange={setTab}
      />

      <div data-tour="customers-content">
        <Suspense fallback={<LoadingState />}>
          {activeTab === "parties" && (
            <CustomerListPage openAddTrigger={addPartyTrigger} />
          )}
          {activeTab === "vehicles" && (
            <VehicleListPage embedded openAddTrigger={addVehicleTrigger} />
          )}
          {activeTab === "payments" && (
            <PaymentListPage openAddTrigger={addPaymentTrigger} />
          )}
        </Suspense>
      </div>
    </div>
  );
}
