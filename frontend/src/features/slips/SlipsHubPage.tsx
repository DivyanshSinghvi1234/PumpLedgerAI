import { lazy, Suspense, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowLeft, Camera, Keyboard } from "lucide-react";

import LoadingState from "@/components/common/LoadingState";
import { HubHeader } from "@/components/common/HubHeader";

const UploadPage = lazy(() => import("@/features/upload/UploadPage"));
const QuickEntryPage = lazy(() => import("@/features/vouchers/QuickEntryPage"));
const VoucherListPage = lazy(() => import("@/features/vouchers/VoucherListPage"));

type SlipsTab = "new" | "stored";
type NewSlipMode = "pick" | "photo" | "type";

const TABS: { key: SlipsTab; label: string }[] = [
  { key: "new", label: "New slip" },
  { key: "stored", label: "Stored" },
];

export default function SlipsHubPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");

  const activeTab: SlipsTab =
    rawTab === "list" || rawTab === "stored" ? "stored" : "new";

  const [newMode, setNewMode] = useState<NewSlipMode>(() =>
    rawTab === "quick" ? "type" : rawTab === "scan" ? "photo" : "pick"
  );

  useEffect(() => {
    if (rawTab === "quick") setNewMode("type");
    else if (rawTab === "scan") setNewMode("photo");
  }, [rawTab]);

  const setTab = (tab: SlipsTab) => {
    if (tab === "new") setNewMode("pick");
    setSearchParams(tab === "new" ? {} : { tab: "stored" }, { replace: true });
  };

  return (
    <div className="space-y-4">
      <HubHeader
        title="Slips"
        dataTour="slips-tabs"
        tabs={TABS}
        activeTab={activeTab}
        onTabChange={setTab}
      />

      <div data-tour="slips-content">
        <Suspense fallback={<LoadingState />}>
          {activeTab === "new" && newMode === "pick" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 max-w-2xl pt-1">
              <button
                type="button"
                onClick={() => setNewMode("photo")}
                className="min-h-[120px] rounded-[16px] bg-[#C2410C] hover:bg-[#9A3412] text-white p-6 flex flex-col items-center justify-center gap-2.5 text-center transition cursor-pointer"
              >
                <Camera size={28} />
                <span className="text-lg font-bold">Take photo</span>
                <span className="text-xs text-white/85">Scan a slip with camera</span>
              </button>

              <button
                type="button"
                onClick={() => setNewMode("type")}
                className="min-h-[120px] rounded-[16px] border border-[#D1D5DB] bg-white hover:bg-[#F9FAFB] text-[#111827] p-6 flex flex-col items-center justify-center gap-2.5 text-center transition cursor-pointer"
              >
                <Keyboard size={28} className="text-[#C2410C]" />
                <span className="text-lg font-bold">Type it</span>
                <span className="text-xs text-[#4B5563]">Enter slip details manually</span>
              </button>
            </div>
          )}

          {activeTab === "new" && (newMode === "photo" || newMode === "type") && (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => {
                  setNewMode("pick");
                  if (rawTab === "quick" || rawTab === "scan") {
                    setSearchParams({}, { replace: true });
                  }
                }}
                className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm font-semibold text-[#111827] hover:bg-[#F5F6F8] cursor-pointer"
              >
                <ArrowLeft size={16} />
                Back
              </button>

              {newMode === "photo" ? <UploadPage /> : <QuickEntryPage />}
            </div>
          )}

          {activeTab === "stored" && <VoucherListPage />}
        </Suspense>
      </div>
    </div>
  );
}
