import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Fuel } from "lucide-react";

import { ThermalReceiptSheet } from "@/components/common/ThermalReceiptSheet";
import type { ThermalSlipData } from "@/lib/thermalPrint";
import { usePreferences } from "@/lib/preferences";
import { formatVehiclePlate, playSaveChime } from "@/lib/formatters";
import {
  enqueueOfflineTransaction,
  generateIdempotencyKey,
  getOfflineQueue,
  subscribeOfflineQueue,
} from "@/lib/offlineQueue";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import voucherService from "@/features/vouchers/services/voucherService";
import inventoryService from "@/features/inventory/services/inventoryService";
import { useVoucherList } from "@/features/vouchers/hooks/useVoucherList";
import SlipEntryForm, {
  type SlipFormSubmission,
} from "@/features/vouchers/components/SlipEntryForm";
import { formatCurrency, getTodayDateString } from "@/lib/utils";

export default function QuickEntryPage() {
  const today = getTodayDateString();
  const queryClient = useQueryClient();
  const { soundEnabled, leftHanded, setLeftHanded } = usePreferences();

  const [saveFlash, setSaveFlash] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [offlineCount, setOfflineCount] = useState<number>(() => getOfflineQueue().length);
  const [thermalSlip, setThermalSlip] = useState<ThermalSlipData | null>(null);
  const [thermalOpen, setThermalOpen] = useState(false);

  useEffect(() => {
    return subscribeOfflineQueue((q) => setOfflineCount(q.length));
  }, []);

  const { data: nozzleForm } = useQuery({
    queryKey: ["nozzleReadingsBulkForm", today],
    queryFn: () => inventoryService.getBulkReadingsForm(today),
  });

  const { data: recentVouchers } = useVoucherList({
    from_date: today,
    to_date: today,
    page: 1,
    page_size: 8,
  });

  const nozzleSummary = useMemo(() => {
    const items = nozzleForm?.items ?? [];
    const byFuel: Record<string, number> = {};
    for (const n of items) {
      if (n.closing_reading == null) continue;
      const net =
        Number(n.closing_reading) - Number(n.opening_reading ?? 0) - Number(n.testing ?? 0);
      if (net >= 0) byFuel[n.fuel_type] = (byFuel[n.fuel_type] || 0) + net;
    }
    return Object.entries(byFuel);
  }, [nozzleForm]);

  const createMutation = useMutation({
    mutationFn: async (submission: SlipFormSubmission) => {
      const { upi_account_uuid: _unused, ...payload } = submission;
      const idempotencyKey = generateIdempotencyKey();
      if (!navigator.onLine) {
        enqueueOfflineTransaction(
          "VOUCHER",
          "/v1/vouchers",
          payload,
          `Quick slip ${payload.invoice_number}`,
          { idempotencyKey }
        );
        return { ...payload, uuid: "", __offline: true } as any;
      }
      try {
        return await voucherService.createVoucher(payload as any, idempotencyKey);
      } catch (err: any) {
        if (!err?.response || err.response.status >= 500) {
          enqueueOfflineTransaction(
            "VOUCHER",
            "/v1/vouchers",
            payload,
            `Quick slip ${payload.invoice_number}`,
            { idempotencyKey }
          );
          return { ...payload, uuid: "", __offline: true } as any;
        }
        throw err;
      }
    },
    onSuccess: (created, submission) => {
      playSaveChime(soundEnabled);
      setSaveFlash(true);
      setTimeout(() => setSaveFlash(false), 700);
      const first = submission.items[0];
      setThermalSlip({
        stationName: "PumpLedger Fuel Station",
        slipNumber: (created as any)?.invoice_number || submission.invoice_number,
        dateStr: submission.invoice_date,
        fuelType: first?.fuel_type ?? "DIESEL",
        quantityLiters: first?.quantity_liters ?? 0,
        ratePerLiter: first?.rate_per_liter ?? 0,
        totalAmount: submission.total_amount,
        paymentMode: submission.payment_mode,
        vehicleNumber: submission.vehicle_number ?? null,
        customerName: submission.customer_name ?? null,
      });
      if (submission.vehicle_number && first) {
        try {
          const map = JSON.parse(localStorage.getItem("vehicle_fuel_map") || "{}");
          map[formatVehiclePlate(submission.vehicle_number)] = first.fuel_type;
          localStorage.setItem("vehicle_fuel_map", JSON.stringify(map));
        } catch {
          /* ignore */
        }
      }
      if ((created as any)?.__offline) {
        toast.info("Phone mein saved! Net aane par server par jayega.");
      } else {
        toast.success("Slip saved! Ready for next vehicle.", {
          duration: 8000,
          action: {
            label: "Undo",
            onClick: async () => {
              try {
                await voucherService.deleteVoucher(created.uuid);
                toast.info("Slip undone and removed.");
                queryClient.invalidateQueries({ queryKey: ["vouchers"] });
                queryClient.invalidateQueries({ queryKey: ["dashboard"] });
                queryClient.invalidateQueries({ queryKey: ["customers"] });
              } catch {
                toast.error("Could not undo slip (may require Manager/Admin).");
              }
            },
          },
        });
      }
      setResetSignal((n) => n + 1);
      queryClient.invalidateQueries({ queryKey: ["vouchers"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["customers"] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.detail || "Failed to save quick slip.");
    },
  });

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className={`lg:col-span-7 ${leftHanded ? "lg:order-2" : ""}`}>
          <SlipEntryForm
            mode="manual"
            isSubmitting={createMutation.isPending}
            saveFlash={saveFlash}
            offlineCount={offlineCount}
            leftHanded={leftHanded}
            onToggleLeftHanded={() => setLeftHanded(!leftHanded)}
            resetSignal={resetSignal}
            onPrint={(preview) => {
              setThermalSlip({
                stationName: "PumpLedger Fuel Station",
                ...preview,
              });
              setThermalOpen(true);
            }}
            onSubmitSlip={(payload) => createMutation.mutate(payload)}
          />
        </div>

        {/* Right: Today's Nozzle Totals & Recent Slips */}
        <div className="space-y-4 lg:col-span-5">
          <Card className="surface-card overflow-hidden">
            <CardHeader className="pb-2.5 bg-surface-2/60 border-b border-hairline">
              <CardTitle className="text-xs font-bold uppercase tracking-wider text-ink-muted flex items-center gap-2">
                <Fuel size={15} className="text-[#2563EB]" /> Today&apos;s Nozzle Totals
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-3 space-y-2">
              {nozzleSummary.length === 0 ? (
                <p className="text-xs text-ink-subtle italic">
                  No nozzle readings entered for today yet.
                </p>
              ) : (
                nozzleSummary.map(([ft, vol]) => (
                  <div
                    key={ft}
                    className="flex items-center justify-between rounded-lg bg-surface-2 px-3 py-2 text-xs"
                  >
                    <span className="font-bold text-ink">{ft}</span>
                    <span className="font-mono font-bold text-fuel-amber">{vol.toFixed(2)} L</span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card className="glass border-hairline">
            <CardHeader className="pb-2 border-b border-hairline">
              <CardTitle className="text-sm font-bold text-ink">Today&apos;s Recent Slips</CardTitle>
            </CardHeader>
            <CardContent className="pt-3 space-y-2">
              {!recentVouchers?.items || recentVouchers.items.length === 0 ? (
                <p className="text-xs text-ink-subtle italic">No slips recorded today yet.</p>
              ) : (
                recentVouchers.items.map((v) => (
                  <div
                    key={v.uuid}
                    className="flex items-center justify-between rounded-lg border border-hairline bg-surface-2/60 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-ink truncate">
                        {v.customer_name || "Walk-in"}
                        {v.vehicle_number ? ` · ${v.vehicle_number}` : ""}
                      </p>
                      <p className="text-[10px] font-mono text-ink-subtle">
                        {v.fuel_type} · {Number(v.quantity_liters).toFixed(1)} L
                      </p>
                    </div>
                    <div className="text-right shrink-0 ml-2">
                      <p className="font-mono font-bold text-ink">
                        {formatCurrency(v.total_amount)}
                      </p>
                      <Badge className="text-[9px] bg-surface-3 text-ink-muted border-transparent">
                        {v.payment_mode}
                      </Badge>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <ThermalReceiptSheet
        open={thermalOpen}
        onOpenChange={setThermalOpen}
        slip={thermalSlip}
      />
    </div>
  );
}
