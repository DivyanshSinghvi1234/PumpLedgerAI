import { lazy, Suspense, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowLeft, ChevronRight, Package, ShieldCheck } from "lucide-react";

import LoadingState from "@/components/common/LoadingState";
import { HubHeader } from "@/components/common/HubHeader";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import StockReconciliationTab from "./components/StockReconciliationTab";
import { TankMarginAnalyticsCard } from "./components/TankMarginAnalyticsCard";
import LubricantsTab from "./components/LubricantsTab";
import PurchaseIndentsTab from "./components/PurchaseIndentsTab";
import MorningCheckTab from "./components/MorningCheckTab";

const PriceSchedulesTab = lazy(() => import("./components/PriceSchedulesTab"));
const DispenserTab = lazy(() => import("./components/DispenserTab"));

type TanksTab = "stock" | "deliveries" | "setup";

const TABS: { key: TanksTab; label: string }[] = [
  { key: "stock", label: "Stock" },
  { key: "deliveries", label: "Deliveries" },
  { key: "setup", label: "Prices & Nozzles" },
];

export default function InventoryPage() {
  const { hasRole } = useCurrentUser();
  const isAdminOrManager = hasRole("ADMIN", "MANAGER");

  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const [showMorningCheck, setShowMorningCheck] = useState(rawTab === "morning");
  const [showLubricants, setShowLubricants] = useState(false);

  const activeTab: TanksTab =
    rawTab === "deliveries" ? "deliveries" : rawTab === "setup" ? "setup" : "stock";

  const setActiveTab = (tab: TanksTab) => {
    setShowMorningCheck(false);
    setSearchParams(tab === "stock" ? {} : { tab }, { replace: true });
  };

  if (showMorningCheck) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setShowMorningCheck(false);
              if (rawTab === "morning") setSearchParams({}, { replace: true });
            }}
            className="h-10 inline-flex items-center gap-1.5 rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm font-semibold text-[#111827] hover:bg-[#F5F6F8] cursor-pointer"
          >
            <ArrowLeft size={16} />
            Back
          </button>
          <h1 className="text-xl font-bold text-[#111827]">Morning check</h1>
        </div>
        <MorningCheckTab isAdminOrManager={isAdminOrManager} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <HubHeader<TanksTab>
        title="Tanks"
        dataTour="inventory-tabs"
        tabs={TABS}
        activeTab={activeTab}
        onTabChange={setActiveTab}
      />

      <div data-tour="inventory-content">
        {activeTab === "stock" && (
          <div className="space-y-4">
            {/* Morning check card opening full screen */}
            <button
              type="button"
              onClick={() => setShowMorningCheck(true)}
              className="w-full rounded-[14px] border border-[#D1D5DB] bg-white p-4 flex items-center justify-between gap-3 text-left hover:bg-[#F9FAFB] transition cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-10 w-10 rounded-xl bg-[#FFF7ED] text-[#C2410C] flex items-center justify-center shrink-0">
                  <ShieldCheck size={20} />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#111827]">Morning check</p>
                  <p className="text-xs text-[#4B5563]">
                    Density, product/water dip, 5L test &amp; W&amp;M seals
                  </p>
                </div>
              </div>
              <ChevronRight size={18} className="text-[#4B5563] shrink-0" />
            </button>

            <StockReconciliationTab isAdminOrManager={isAdminOrManager} />
            {isAdminOrManager && <TankMarginAnalyticsCard />}

            <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-4">
              <button
                type="button"
                onClick={() => setShowLubricants((prev) => !prev)}
                className="flex items-center gap-2 text-sm font-semibold text-[#111827] hover:text-[#C2410C] cursor-pointer"
              >
                <Package className="h-4 w-4 text-[#C2410C]" />
                {showLubricants ? "Hide lube & DEF stock" : "Show lube & DEF stock"}
              </button>
              {showLubricants && (
                <div className="mt-4">
                  <LubricantsTab isAdminOrManager={isAdminOrManager} />
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === "deliveries" && (
          <PurchaseIndentsTab isAdminOrManager={isAdminOrManager} />
        )}

        {activeTab === "setup" && (
          <Suspense fallback={<LoadingState />}>
            <div className="space-y-6">
              <PriceSchedulesTab isAdminOrManager={isAdminOrManager} />
              <DispenserTab isAdminOrManager={isAdminOrManager} />
            </div>
          </Suspense>
        )}
      </div>
    </div>
  );
}
