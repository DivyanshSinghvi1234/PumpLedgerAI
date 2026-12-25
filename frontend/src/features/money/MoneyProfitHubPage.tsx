import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Save } from "lucide-react";

import api from "@/api/client";

import LoadingState from "@/components/common/LoadingState";
import { HubHeader } from "@/components/common/HubHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import settingService from "@/features/settings/services/settingService";

const BankAccountsPage = lazy(() => import("@/features/admin/BankAccountsPage"));
const ProfitLossSection = lazy(() => import("@/features/reports/components/ProfitLossSection"));

type MoneyTab = "bank" | "profit";

const FUEL_TYPES = ["PETROL", "DIESEL", "SPEED", "CNG", "EV"] as const;

const TABS: { key: MoneyTab; label: string }[] = [
  { key: "bank", label: "Cash & Bank" },
  { key: "profit", label: "Profit" },
];

export default function MoneyProfitHubPage() {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");

  if (rawTab === "reports") {
    return <Navigate to="/dashboard/reports" replace />;
  }

  const activeTab: MoneyTab = rawTab === "profit" ? "profit" : "bank";

  const setTab = (tab: MoneyTab) => {
    setSearchParams(tab === "bank" ? {} : { tab }, { replace: true });
  };

  const [rates, setRates] = useState<Record<string, string>>({
    PETROL: "3.50",
    DIESEL: "2.20",
    SPEED: "4.00",
    CNG: "0",
    EV: "0",
  });

  const { data: savedCommission } = useQuery({
    queryKey: ["setting", "fuel_commission_rates"],
    queryFn: () => settingService.getSetting<Record<string, number>>("fuel_commission_rates"),
  });

  const { data: unsettledDigital } = useQuery({
    queryKey: ["unsettled-digital", 14],
    queryFn: async () => {
      const res = await api.get("/v1/bank-accounts/unsettled-digital", {
        params: { days: 14 },
      });
      return res.data as {
        days: number;
        closings_count: number;
        expected_upi: number;
        expected_card: number;
        expected_bank: number;
        expected_total: number;
        estimated_digital_settled: number;
        unsettled_gap: number;
      };
    },
  });

  useEffect(() => {
    if (!savedCommission) return;
    setRates((prev) => {
      const next = { ...prev };
      for (const ft of FUEL_TYPES) {
        if (savedCommission[ft] !== undefined) {
          next[ft] = String(savedCommission[ft]);
        }
      }
      return next;
    });
  }, [savedCommission]);

  const saveCommissionMutation = useMutation({
    mutationFn: async () => {
      const payload: Record<string, number> = {};
      for (const ft of FUEL_TYPES) {
        const num = Number(rates[ft]);
        if (!Number.isNaN(num) && num >= 0) {
          payload[ft] = num;
        }
      }
      return settingService.saveSetting("fuel_commission_rates", payload);
    },
    onSuccess: () => {
      toast.success("Fuel commission rates saved.");
      queryClient.invalidateQueries({ queryKey: ["setting", "fuel_commission_rates"] });
      queryClient.invalidateQueries({ queryKey: ["report-pnl"] });
      queryClient.invalidateQueries({ queryKey: ["daily-snapshot"] });
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || "Could not save commission rates");
    },
  });

  return (
    <div className="space-y-4">
      <HubHeader
        title="Money"
        dataTour="money-tabs"
        tabs={TABS}
        activeTab={activeTab}
        onTabChange={setTab}
      />

      <div data-tour="money-content">
        <Suspense fallback={<LoadingState />}>
          {activeTab === "bank" && (
            <div className="space-y-4">
              {unsettledDigital && unsettledDigital.expected_total > 0 && (
                <div
                  className={`rounded-[14px] border p-4 space-y-2 ${
                    unsettledDigital.unsettled_gap > 100
                      ? "border-amber-400 bg-amber-50"
                      : "border-emerald-200 bg-emerald-50/70"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-bold text-[#111827] flex items-center gap-1.5">
                      {unsettledDigital.unsettled_gap > 100 ? (
                        <AlertTriangle size={16} className="text-amber-700" />
                      ) : (
                        <CheckCircle2 size={16} className="text-emerald-700" />
                      )}
                      Unsettled Card / UPI / Bank (Last {unsettledDigital.days} Days)
                    </p>
                    <span
                      className={`text-sm font-bold font-mono ${
                        unsettledDigital.unsettled_gap > 100
                          ? "text-amber-900"
                          : "text-emerald-800"
                      }`}
                    >
                      {unsettledDigital.unsettled_gap > 0
                        ? `Gap: ₹${unsettledDigital.unsettled_gap.toLocaleString("en-IN")}`
                        : "All Settled"}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#4B5563] font-mono">
                    <span>UPI: ₹{unsettledDigital.expected_upi.toLocaleString("en-IN")}</span>
                    <span>Card: ₹{unsettledDigital.expected_card.toLocaleString("en-IN")}</span>
                    <span>Bank: ₹{unsettledDigital.expected_bank.toLocaleString("en-IN")}</span>
                    <span>
                      Expected: ₹{unsettledDigital.expected_total.toLocaleString("en-IN")}
                    </span>
                    <span>
                      Settled: ₹
                      {unsettledDigital.estimated_digital_settled.toLocaleString("en-IN")}
                    </span>
                  </div>
                </div>
              )}
              <BankAccountsPage />
            </div>
          )}

          {activeTab === "profit" && (
            <div className="space-y-5">
              {/* Commission rates live inside Profit */}
              <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-[#111827]">Fuel commission rates (₹/L)</h2>
                    <p className="text-xs text-[#4B5563]">
                      Used to estimate daily profit on Home and P&amp;L.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={saveCommissionMutation.isPending}
                    onClick={() => saveCommissionMutation.mutate()}
                    className="h-9 rounded-[10px]"
                  >
                    <Save size={14} />
                    {saveCommissionMutation.isPending ? "Saving..." : "Save rates"}
                  </Button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {FUEL_TYPES.map((ft) => (
                    <div key={ft} className="space-y-1">
                      <Label className="text-xs font-medium text-[#4B5563]">
                        {ft.charAt(0) + ft.slice(1).toLowerCase()}
                      </Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        value={rates[ft]}
                        onChange={(e) => setRates((p) => ({ ...p, [ft]: e.target.value }))}
                        className="h-10 bg-white tabular-nums"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <ProfitLossSection />
            </div>
          )}
        </Suspense>
      </div>
    </div>
  );
}
