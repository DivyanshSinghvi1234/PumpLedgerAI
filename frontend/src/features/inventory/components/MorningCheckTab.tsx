import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, Download, Droplets, Gauge, ShieldCheck } from "lucide-react";
import api from "@/api/client";
import { getTodayDateString } from "@/lib/utils";
import { BigButton } from "@/components/common/BigButton";
import { StatusBanner } from "@/components/common/StatusBanner";
import LoadingState from "@/components/common/LoadingState";

interface TankMorningRow {
  tank_uuid: string;
  tank_name: string;
  fuel_type: string;
  capacity_liters: number;
  current_stock_liters: number;
  logged: boolean;
  density_at_15c: number | null;
  temperature_c: number | null;
  product_dip_cm: number | null;
  product_dip_liters: number | null;
  water_dip_mm: number;
  is_before_10am: boolean | null;
}

interface NozzleMorningRow {
  nozzle_uuid: string;
  nozzle_name: string;
  fuel_type: string;
  logged: boolean;
  measure_ml_diff: number | null;
  wm_seal_status: string | null;
  action_required: string | null;
}

interface MorningSummary {
  check_date: string;
  is_past_10am_ist: boolean;
  tanks_total: number;
  tanks_logged: number;
  nozzles_total: number;
  nozzles_logged: number;
  any_stop_nozzle: boolean;
  any_recalibrate_15d: boolean;
  any_water_detected: boolean;
  tanks: TankMorningRow[];
  nozzles: NozzleMorningRow[];
}

export default function MorningCheckTab({ isAdminOrManager }: { isAdminOrManager: boolean }) {
  const queryClient = useQueryClient();
  const [checkDate, setCheckDate] = useState(getTodayDateString());

  // Local editable drafts per tank & nozzle
  const [tankForms, setTankForms] = useState<
    Record<string, { density15: string; temp: string; dipCm: string; dipLiters: string; waterMm: string }>
  >({});
  const [nozzleForms, setNozzleForms] = useState<
    Record<string, { mlDiff: string; seal: "INTACT" | "PROBLEM" }>
  >({});

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["morning-check", checkDate],
    queryFn: async () => {
      const res = await api.get<MorningSummary>("/v1/compliance/morning-check", {
        params: { check_date: checkDate },
      });
      return res.data;
    },
  });

  const saveDensityMutation = useMutation({
    mutationFn: async (payload: {
      tank_uuid: string;
      check_date: string;
      density_at_15c: number;
      temperature_c?: number;
      product_dip_cm?: number;
      product_dip_liters?: number;
      water_dip_mm: number;
    }) => {
      const res = await api.post("/v1/compliance/morning-density", payload);
      return res.data;
    },
    onSuccess: (_, vars) => {
      toast.success(
        vars.water_dip_mm > 0
          ? "Saved — ⚠ Water dip 0 se zyada hai, tank drain check karein!"
          : "Subah density & dip save ho gaya."
      );
      queryClient.invalidateQueries({ queryKey: ["morning-check", checkDate] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail || "Save nahi ho paya."),
  });

  const saveNozzleMutation = useMutation({
    mutationFn: async (payload: {
      nozzle_uuid: string;
      check_date: string;
      measure_ml_diff: number;
      wm_seal_status: "INTACT" | "PROBLEM";
    }) => {
      const res = await api.post("/v1/compliance/nozzle-test", payload);
      return res.data;
    },
    onSuccess: (row: NozzleMorningRow) => {
      if (row.action_required === "STOP_NOZZLE") {
        toast.error("⛔ Nozzle band karein! 5L test fail ya W&M seal problem hai.");
      } else if (row.action_required === "RECALIBRATE_15D") {
        toast.warning("⚠ 10–25 ml farak: 15 din mein recalibration zaroori hai.");
      } else {
        toast.success("5L test aur W&M seal check save ho gaya.");
      }
      queryClient.invalidateQueries({ queryKey: ["morning-check", checkDate] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail || "Save nahi ho paya."),
  });

  const handleDownloadCsv = async () => {
    try {
      const res = await api.get("/v1/compliance/density-register/export", {
        params: { to_date: checkDate },
        responseType: "blob",
      });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `morning_density_register_${checkDate}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Register export fail hua.");
    }
  };

  if (isLoading) return <LoadingState />;
  if (isError || !data) {
    return (
      <div className="space-y-3">
        <StatusBanner
          tone="problem"
          title="Subah check load nahi ho paya"
          description="Server se density data nahi mila — dobara try karein."
        />
        <BigButton variant="secondary" size="md" onClick={() => refetch()}>
          Dobara try karein
        </BigButton>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header + 10 AM Deadline Banner */}
      <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#111827] flex items-center gap-2">
            <ShieldCheck size={20} className="text-[#C2410C]" />
            Subah Check &amp; Density Register (MDG 2024)
          </h2>
          <p className="text-xs text-[#4B5563] mt-0.5">
            Har subah 10:00 AM se pehle reference density, product/water dip, 5L nozzle measure aur W&amp;M seal check zaroori hai.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={checkDate}
            onChange={(e) => setCheckDate(e.target.value)}
            className="min-h-[42px] rounded-[10px] border border-[#D1D5DB] bg-[#F5F6F8] px-3 text-sm font-semibold text-[#111827]"
          />
          {isAdminOrManager && (
            <BigButton variant="secondary" size="md" onClick={handleDownloadCsv}>
              <Download size={15} /> Density Register CSV
            </BigButton>
          )}
        </div>
      </div>

      {data.tanks_logged < data.tanks_total && (
        <StatusBanner
          tone={data.is_past_10am_ist ? "problem" : "warning"}
          title={
            data.is_past_10am_ist
              ? `10:00 AM beet chuka — ${data.tanks_total - data.tanks_logged} tank ki Subah Density baaki hai!`
              : `Subah Check Reminder: ${data.tanks_total - data.tanks_logged} tank ki density 10:00 AM se pehle bharein`
          }
          description="MDG 2024 ke mutabik reference density na record karna major irregularity maana jata hai."
        />
      )}

      {data.any_stop_nozzle && (
        <StatusBanner
          tone="problem"
          title="Nozzle Band Karein!"
          description="Ek ya zyada nozzle 5 L measure mein ±25 ml se bahar hai ya W&M seal mein problem hai. Delivery rok kar report karein."
        />
      )}

      {data.any_water_detected && (
        <StatusBanner
          tone="problem"
          title="Tank mein paani (Water Dip > 0 mm) mila!"
          description="Turant water drain check karein."
        />
      )}

      {/* 1. Per-Tank Density & Product/Water Dip */}
      <div className="space-y-3">
        <h3 className="text-base font-bold text-[#111827] flex items-center gap-2">
          <Droplets size={18} className="text-[#C2410C]" />
          1. Tank Morning Density @ 15°C &amp; Dip ({data.tanks_logged}/{data.tanks_total} poore)
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {data.tanks.map((t) => {
            const draft = tankForms[t.tank_uuid] ?? {
              density15: t.density_at_15c !== null ? String(t.density_at_15c) : "",
              temp: t.temperature_c !== null ? String(t.temperature_c) : "",
              dipCm: t.product_dip_cm !== null ? String(t.product_dip_cm) : "",
              dipLiters: t.product_dip_liters !== null ? String(t.product_dip_liters) : "",
              waterMm: String(t.water_dip_mm ?? 0),
            };
            const updateDraft = (patch: Partial<typeof draft>) =>
              setTankForms((prev) => ({ ...prev, [t.tank_uuid]: { ...draft, ...patch } }));

            return (
              <div
                key={t.tank_uuid}
                className="rounded-[14px] border border-[#D1D5DB] bg-white p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-base font-bold text-[#111827]">{t.tank_name}</p>
                    <p className="text-xs text-[#4B5563]">
                      {t.fuel_type} · Stock {Number(t.current_stock_liters).toLocaleString("en-IN")} L
                    </p>
                  </div>
                  {t.logged ? (
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                        t.is_before_10am
                          ? "bg-[#DCFCE7] text-[#15803D]"
                          : "bg-[#FEF3C7] text-[#92400E]"
                      }`}
                    >
                      {t.is_before_10am ? "✓ 10 AM se pehle" : "⚠ Late entry"}
                    </span>
                  ) : (
                    <span className="rounded-full bg-[#FEF3C7] px-2.5 py-1 text-xs font-bold text-[#92400E]">
                      Pending
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-xs font-semibold text-[#4B5563] block mb-1">
                      Density @ 15°C *
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      placeholder="e.g. 830.5"
                      value={draft.density15}
                      onChange={(e) => updateDraft({ density15: e.target.value })}
                      className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] px-2.5 text-sm font-bold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#4B5563] block mb-1">
                      Temp (°C)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      placeholder="e.g. 28.0"
                      value={draft.temp}
                      onChange={(e) => updateDraft({ temp: e.target.value })}
                      className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] px-2.5 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#4B5563] block mb-1">
                      Water Dip (mm)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={draft.waterMm}
                      onChange={(e) => updateDraft({ waterMm: e.target.value })}
                      className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] px-2.5 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#4B5563] block mb-1">
                      Product Dip (cm)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      value={draft.dipCm}
                      onChange={(e) => updateDraft({ dipCm: e.target.value })}
                      className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] px-2.5 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#4B5563] block mb-1">
                      Product Dip (L)
                    </label>
                    <input
                      type="number"
                      step="1"
                      value={draft.dipLiters}
                      onChange={(e) => updateDraft({ dipLiters: e.target.value })}
                      className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] px-2.5 text-sm tabular-nums"
                    />
                  </div>
                  <div className="flex items-end">
                    <BigButton
                      variant="primary"
                      size="md"
                      loading={saveDensityMutation.isPending}
                      onClick={() => {
                        const d15 = Number(draft.density15);
                        if (!Number.isFinite(d15) || d15 <= 500) {
                          toast.error("Sahi Density @ 15°C (e.g. 745 ya 830) daalein.");
                          return;
                        }
                        saveDensityMutation.mutate({
                          tank_uuid: t.tank_uuid,
                          check_date: checkDate,
                          density_at_15c: d15,
                          temperature_c: draft.temp ? Number(draft.temp) : undefined,
                          product_dip_cm: draft.dipCm ? Number(draft.dipCm) : undefined,
                          product_dip_liters: draft.dipLiters ? Number(draft.dipLiters) : undefined,
                          water_dip_mm: Number(draft.waterMm || 0),
                        });
                      }}
                      className="w-full"
                    >
                      Save
                    </BigButton>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Per-Nozzle 5 L Measure Test & W&M Seal */}
      <div className="space-y-3">
        <h3 className="text-base font-bold text-[#111827] flex items-center gap-2">
          <Gauge size={18} className="text-[#C2410C]" />
          2. 5-Litre Nozzle Test &amp; W&amp;M Seal ({data.nozzles_logged}/{data.nozzles_total} poore)
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {data.nozzles.map((n) => {
            const draft = nozzleForms[n.nozzle_uuid] ?? {
              mlDiff: n.measure_ml_diff !== null ? String(n.measure_ml_diff) : "0",
              seal: (n.wm_seal_status === "PROBLEM" ? "PROBLEM" : "INTACT") as "INTACT" | "PROBLEM",
            };
            const updateDraft = (patch: Partial<typeof draft>) =>
              setNozzleForms((prev) => ({ ...prev, [n.nozzle_uuid]: { ...draft, ...patch } }));

            return (
              <div
                key={n.nozzle_uuid}
                className="rounded-[14px] border border-[#D1D5DB] bg-white p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-bold text-[#111827]">{n.nozzle_name}</p>
                    <p className="text-xs text-[#4B5563]">{n.fuel_type}</p>
                  </div>
                  {n.logged ? (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        n.action_required === "STOP_NOZZLE"
                          ? "bg-[#FEE2E2] text-[#B91C1C]"
                          : n.action_required === "RECALIBRATE_15D"
                            ? "bg-[#FEF3C7] text-[#92400E]"
                            : "bg-[#DCFCE7] text-[#15803D]"
                      }`}
                    >
                      {n.action_required === "STOP_NOZZLE"
                        ? "⛔ Band karein"
                        : n.action_required === "RECALIBRATE_15D"
                          ? "⚠ 15d Recalibrate"
                          : "✓ Theek"}
                    </span>
                  ) : (
                    <span className="rounded-full bg-[#F5F6F8] px-2.5 py-0.5 text-xs font-semibold text-[#4B5563]">
                      Not checked
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs font-semibold text-[#4B5563] block mb-1">
                      5L Farak (ml)
                    </label>
                    <input
                      type="number"
                      step="1"
                      value={draft.mlDiff}
                      onChange={(e) => updateDraft({ mlDiff: e.target.value })}
                      className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] px-2.5 text-sm font-bold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#4B5563] block mb-1">
                      W&amp;M Seal
                    </label>
                    <select
                      value={draft.seal}
                      onChange={(e) => updateDraft({ seal: e.target.value as "INTACT" | "PROBLEM" })}
                      className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] px-2 text-xs font-bold"
                    >
                      <option value="INTACT">✓ Intact (Theek)</option>
                      <option value="PROBLEM">⛔ Problem / Broken</option>
                    </select>
                  </div>
                </div>

                <BigButton
                  variant="secondary"
                  size="md"
                  loading={saveNozzleMutation.isPending}
                  onClick={() =>
                    saveNozzleMutation.mutate({
                      nozzle_uuid: n.nozzle_uuid,
                      check_date: checkDate,
                      measure_ml_diff: Number(draft.mlDiff || 0),
                      wm_seal_status: draft.seal,
                    })
                  }
                  className="w-full"
                >
                  <CheckCircle2 size={15} /> Test Save Karein
                </BigButton>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
