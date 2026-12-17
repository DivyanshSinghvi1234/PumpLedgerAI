import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Upload } from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import inventoryService from "@/features/inventory/services/inventoryService";
import { getTodayDateString } from "@/lib/utils";
import {
  parseAgsReport,
  SAMPLE_AGS_CSV,
  type AgsParsedRow,
} from "../agsReportParser";

interface AgsImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported?: () => void;
}

export default function AgsImportDialog({
  open,
  onOpenChange,
  onImported,
}: AgsImportDialogProps) {
  const queryClient = useQueryClient();
  const [readingDate, setReadingDate] = useState(() => getTodayDateString());
  const [rawText, setRawText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [nozzleOverrides, setNozzleOverrides] = useState<Record<string, string>>({});

  const bulkFormQuery = useQuery({
    queryKey: ["bulk-readings", readingDate],
    queryFn: () => inventoryService.getBulkReadingsForm(readingDate),
    enabled: open,
  });

  const stationNozzles = bulkFormQuery.data?.items ?? [];
  const parsed = useMemo(() => parseAgsReport(rawText), [rawText]);

  // Auto-match parsed rows to station nozzles by name/index/fuel type
  useEffect(() => {
    if (parsed.rows.length === 0 || stationNozzles.length === 0) return;
    setNozzleOverrides((prev) => {
      const next = { ...prev };
      const used = new Set<string>();
      parsed.rows.forEach((row, idx) => {
        if (next[row.id]) {
          used.add(next[row.id]);
          return;
        }
        const exact = stationNozzles.find(
          (n) =>
            !used.has(n.nozzle_uuid) &&
            n.nozzle_name.toLowerCase() === row.nozzleLabel.toLowerCase()
        );
        const byFuel = stationNozzles.find(
          (n) => !used.has(n.nozzle_uuid) && n.fuel_type === row.fuelType
        );
        const fallback = stationNozzles[idx];
        const chosen = exact ?? byFuel ?? fallback;
        if (chosen) {
          next[row.id] = chosen.nozzle_uuid;
          used.add(chosen.nozzle_uuid);
        }
      });
      return next;
    });
  }, [parsed.rows, stationNozzles]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    if (/\.(xlsx|pdf)$/i.test(file.name)) {
      toast.info("For .xlsx or .pdf files, save as CSV in Excel or copy-paste the table rows below.");
      return;
    }
    const text = await file.text();
    setNozzleOverrides({});
    setRawText(text);
  };

  const postMutation = useMutation({
    mutationFn: async () => {
      const readings = parsed.rows
        .map((row: AgsParsedRow) => {
          const nozzleUuid = nozzleOverrides[row.id];
          const target = stationNozzles.find((n) => n.nozzle_uuid === nozzleUuid);
          if (!target) return null;

          const opening = row.opening ?? Number(target.opening_reading ?? 0);
          const closing =
            row.closing !== null
              ? row.closing
              : opening + Number(row.netLiters ?? 0) + Number(row.testing ?? 0);

          return {
            nozzle_uuid: target.nozzle_uuid,
            opening_reading: opening,
            closing_reading: Number(closing.toFixed(2)),
            testing_liters: Number(row.testing ?? 0),
          };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null);

      if (readings.length === 0) {
        throw new Error("Map at least one AGS row to a station nozzle before posting.");
      }

      return inventoryService.postBulkReadings({
        reading_date: readingDate,
        readings,
      });
    },
    onSuccess: (saved) => {
      toast.success(`Imported ${saved.length} AGS nozzle reading(s) into Daily Register.`);
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["command-center"] });
      queryClient.invalidateQueries({ queryKey: ["daily-snapshot"] });
      queryClient.invalidateQueries({ queryKey: ["bulk-readings"] });
      onImported?.();
      onOpenChange(false);
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || err?.message || "Failed to import AGS readings");
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(95vw,760px)] max-w-3xl max-h-[88vh] overflow-y-auto bg-white text-[#111827] border-[#E5E7EB]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-[#111827]">
            <FileSpreadsheet className="h-5 w-5 text-[#F97316]" />
            Import BPCL AGS Automation Report
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 text-xs">
          {/* Date + File Upload + Sample */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block font-semibold text-[#374151] mb-1">
                Reading Date
              </label>
              <input
                type="date"
                value={readingDate}
                onChange={(e) => setReadingDate(e.target.value)}
                className="w-full h-9 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 text-xs"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#374151] mb-1">
                Upload AGS Export (.csv, .tsv, .xls)
              </label>
              <label className="flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-[#F97316]/60 bg-[#FFF7ED] px-3 font-semibold text-[#EA580C] hover:bg-[#FFEDD5]/70 transition">
                <Upload size={14} />
                <span className="truncate">{fileName || "Choose AGS File"}</span>
                <input
                  type="file"
                  accept=".csv,.tsv,.txt,.xls,.html,.xlsx,.pdf"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setFileName("sample_ags_shift.csv");
                setNozzleOverrides({});
                setRawText(SAMPLE_AGS_CSV);
              }}
              className="h-9 border-[#E5E7EB] text-[#374151] hover:bg-[#F9FAFB]"
            >
              Load Sample AGS CSV
            </Button>
          </div>

          {/* Paste Box */}
          <div>
            <label className="block font-semibold text-[#374151] mb-1">
              Or paste table rows directly from AGS / Excel / PDF
            </label>
            <textarea
              rows={4}
              value={rawText}
              onChange={(e) => {
                setNozzleOverrides({});
                setRawText(e.target.value);
              }}
              placeholder="Paste CSV or tab-separated rows from AGS Back-Office (Nozzle, Product, Opening, Closing, Testing, Net Liters, Rate, Amount)..."
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-2.5 font-mono text-[11px] focus:outline-none focus:ring-2 focus:ring-[#F97316]/30"
            />
          </div>

          {/* Parse Warnings */}
          {rawText.trim() && parsed.warnings.length > 0 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-amber-800 flex items-start gap-2">
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <span>{parsed.warnings.join(" ")}</span>
            </div>
          )}

          {/* Preview Table */}
          {parsed.rows.length > 0 && (
            <div className="rounded-xl border border-[#E5E7EB] overflow-hidden">
              <div className="bg-[#F9FAFB] px-3 py-2 flex items-center justify-between border-b border-[#E5E7EB]">
                <span className="font-semibold text-[#111827] flex items-center gap-1.5">
                  <CheckCircle2 size={14} className="text-[#16A34A]" />
                  {parsed.rows.length} nozzle row(s) detected · {parsed.totalLiters.toFixed(1)} L
                </span>
                {parsed.totalAmount > 0 && (
                  <span className="font-bold text-[#F97316]">
                    ₹{Math.round(parsed.totalAmount).toLocaleString("en-IN")}
                  </span>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[11.5px]">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] text-[#6B7280]">
                      <th className="py-2 px-2.5">AGS Nozzle</th>
                      <th className="py-2 px-2.5">Map to Station Nozzle</th>
                      <th className="py-2 px-2.5 text-right">Opening</th>
                      <th className="py-2 px-2.5 text-right">Closing</th>
                      <th className="py-2 px-2.5 text-right">Net (L)</th>
                      <th className="py-2 px-2.5">Check</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3F4F6]">
                    {parsed.rows.map((row) => (
                      <tr key={row.id}>
                        <td className="py-2 px-2.5 font-medium text-[#111827]">
                          {row.nozzleLabel}
                          <span className="ml-1.5 rounded bg-[#FFF7ED] px-1.5 py-0.5 text-[10px] text-[#EA580C]">
                            {row.fuelType}
                          </span>
                        </td>
                        <td className="py-2 px-2.5">
                          <select
                            value={nozzleOverrides[row.id] ?? ""}
                            onChange={(e) =>
                              setNozzleOverrides((p) => ({ ...p, [row.id]: e.target.value }))
                            }
                            className="w-full rounded border border-[#E5E7EB] bg-white px-2 py-1 text-[11px]"
                          >
                            <option value="">-- Skip row --</option>
                            {stationNozzles.map((n) => (
                              <option key={n.nozzle_uuid} value={n.nozzle_uuid}>
                                {n.dispenser_name} · {n.nozzle_name} ({n.fuel_type})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 px-2.5 text-right tabular-nums">
                          {row.opening !== null ? row.opening.toFixed(2) : "Auto"}
                        </td>
                        <td className="py-2 px-2.5 text-right tabular-nums font-semibold">
                          {row.closing !== null ? row.closing.toFixed(2) : `+${row.netLiters}`}
                        </td>
                        <td className="py-2 px-2.5 text-right tabular-nums font-semibold text-[#16A34A]">
                          {row.netLiters.toFixed(2)}
                        </td>
                        <td className="py-2 px-2.5">
                          {row.mathWarning ? (
                            <span className="text-amber-600 font-medium">{row.mathWarning}</span>
                          ) : (
                            <span className="text-[#16A34A]">OK</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#F3F4F6]">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="border-[#E5E7EB]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={parsed.rows.length === 0 || postMutation.isPending}
              onClick={() => postMutation.mutate()}
              className="bg-[#F97316] hover:bg-[#EA580C] text-white"
            >
              {postMutation.isPending ? "Importing..." : "Post to Daily Register"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
