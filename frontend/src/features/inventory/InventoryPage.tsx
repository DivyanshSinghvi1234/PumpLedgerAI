import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Fuel, Package, ShieldCheck, Tag, Truck } from "lucide-react";
import { HubHeader } from "@/components/common/HubHeader";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import DispenserTab from "./components/DispenserTab";
import PriceSchedulesTab from "./components/PriceSchedulesTab";
import StockReconciliationTab from "./components/StockReconciliationTab";
import { TankMarginAnalyticsCard } from "./components/TankMarginAnalyticsCard";
import LubricantsTab from "./components/LubricantsTab";
import PurchaseIndentsTab from "./components/PurchaseIndentsTab";
import MorningCheckTab from "./components/MorningCheckTab";

type InventoryTab = "tanks" | "deliveries" | "morning" | "setup";

export default function InventoryPage() {
  const { hasRole } = useCurrentUser();
  const isAdminOrManager = hasRole("ADMIN", "MANAGER");

  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const activeTab: InventoryTab =
    rawTab === "deliveries" || rawTab === "setup" || rawTab === "morning" ? rawTab : "tanks";

  const setActiveTab = (tab: InventoryTab) => {
    setSearchParams(tab === "tanks" ? {} : { tab }, { replace: true });
  };
  const [showLubricants, setShowLubricants] = useState(false);

  return (
    <div className="space-y-6">
      <HubHeader<InventoryTab>
        eyebrow="INVENTORY · FORECOURT ASSETS"
        title="Tanks & Pricing"
        description="Manage underground fuel tanks, tanker deliveries, selling prices, and pump nozzles. Daily meter entry lives on the Daily Register."
        dataTour="inventory-tabs"
        tabs={[
          { key: "tanks", label: "Tanks & Stock", icon: <Fuel className="h-4 w-4" /> },
          { key: "morning", label: "Morning Check & Density", icon: <ShieldCheck className="h-4 w-4" /> },
          { key: "deliveries", label: "Tanker Deliveries", icon: <Truck className="h-4 w-4" /> },
          { key: "setup", label: "Prices & Nozzles", icon: <Tag className="h-4 w-4" /> },
        ]}
        activeTab={activeTab}
        onTabChange={setActiveTab}
      />

      {/* Tab Panels */}
      <div data-tour="inventory-content">
        {activeTab === "tanks" && (
          <div className="space-y-6">
            <StockReconciliationTab isAdminOrManager={isAdminOrManager} />
            {isAdminOrManager && <TankMarginAnalyticsCard />}

            <div className="rounded-xl border border-hairline bg-surface-1 p-4">
              <button
                type="button"
                onClick={() => setShowLubricants((prev) => !prev)}
                className="flex items-center gap-2 text-xs font-semibold text-ink-muted hover:text-ink cursor-pointer"
              >
                <Package className="h-4 w-4 text-fuel-amber" />
                {showLubricants ? "Hide Packaged Lube & DEF Stock" : "Show Packaged Lube & DEF Stock"}
              </button>
              {showLubricants && (
                <div className="mt-4">
                  <LubricantsTab isAdminOrManager={isAdminOrManager} />
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === "morning" && (
          <MorningCheckTab isAdminOrManager={isAdminOrManager} />
        )}

        {activeTab === "deliveries" && (
          <PurchaseIndentsTab isAdminOrManager={isAdminOrManager} />
        )}

        {activeTab === "setup" && (
          <div className="space-y-8">
            <PriceSchedulesTab isAdminOrManager={isAdminOrManager} />
            <DispenserTab isAdminOrManager={isAdminOrManager} />
          </div>
        )}
      </div>
    </div>
  );
}
