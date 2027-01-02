import { useMemo, useRef, useState } from "react";
import { AlertTriangle, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import type { DrawPrizeInput } from "./luckyDrawApi";
import { expandTiersToPrizes, formatTierRange, type PrizeTier } from "./prizeTiers";

interface PrizePresetModalProps {
  title: string;
  initialName?: string;
  initialTiers?: PrizeTier[];
  canApplyNow?: boolean;
  onSave: (name: string, prizes: DrawPrizeInput[], applyNow: boolean) => Promise<void>;
  onClose: () => void;
}

const DEFAULT_TIERS: PrizeTier[] = [
  { fromRank: 1, toRank: 1, title: "1st Prize", value: 2000 },
  { fromRank: 2, toRank: 2, title: "2nd Prize", value: 1000 },
  { fromRank: 3, toRank: 3, title: "3rd Prize", value: 500 },
];

export default function PrizePresetModal({
  title,
  initialName = "",
  initialTiers,
  canApplyNow = false,
  onSave,
  onClose,
}: PrizePresetModalProps) {
  const [name, setName] = useState(initialName);
  const [tiers, setTiers] = useState<PrizeTier[]>(
    initialTiers && initialTiers.length > 0 ? initialTiers : DEFAULT_TIERS
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const nameInputRef = useRef<HTMLInputElement>(null);

  const summary = useMemo(() => {
    let winners = 0;
    let total = 0;
    let hasTds = false;
    for (const t of tiers) {
      const from = Math.max(1, Math.floor(t.fromRank || 0));
      const to = Math.max(from, Math.floor(t.toRank || from));
      const count = to - from + 1;
      const val = Math.max(0, Number(t.value) || 0);
      winners += count;
      total += count * val;
      if (val > 10000) hasTds = true;
    }
    return { winners, total, hasTds };
  }, [tiers]);

  function addTier() {
    const last = tiers[tiers.length - 1];
    const nextRank = last ? Math.max(last.fromRank, last.toRank) + 1 : 1;
    setTiers((prev) => [
      ...prev,
      { fromRank: nextRank, toRank: nextRank, title: "Prize / Item", value: 0 },
    ]);
  }

  function updateTier(idx: number, patch: Partial<PrizeTier>) {
    setTiers((prev) => prev.map((t, i) => (i === idx ? { ...t, ...patch } : t)));
  }

  function removeTier(idx: number) {
    setTiers((prev) => prev.filter((_, i) => i !== idx));
  }

  function fail(msg: string, focusName = false) {
    setError(msg);
    toast.error(msg);
    if (focusName) {
      nameInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      nameInputRef.current?.focus();
    }
  }

  async function submit(applyNow: boolean) {
    setError("");
    const cleanName = name.trim();
    if (cleanName.length < 2) {
      fail("Please enter a Preset Name first (at least 2 characters).", true);
      return;
    }
    if (tiers.length === 0) {
      fail("Add at least one prize tier.");
      return;
    }
    for (const t of tiers) {
      if (!t.fromRank || !t.toRank || t.toRank < t.fromRank) {
        fail(`Invalid rank range (${t.fromRank}–${t.toRank}).`);
        return;
      }
    }
    const expanded = expandTiersToPrizes(tiers);
    if (expanded.length > 200) {
      fail("Maximum 200 winners allowed in a single preset.");
      return;
    }

    setSaving(true);
    try {
      await onSave(cleanName, expanded, applyNow);
      onClose();
    } catch (err: any) {
      const msg =
        err?.response?.data?.detail ||
        err?.message ||
        "Could not save preset. Please try again.";
      fail(typeof msg === "string" ? msg : JSON.stringify(msg));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-xl max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white border border-[#D1D5DB] shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#0F2744] text-white px-5 py-3.5 flex items-center justify-between gap-2 shrink-0">
          <div>
            <p className="text-[10px] font-mono uppercase tracking-widest text-amber-300">
              Prize Tier Builder
            </p>
            <h3 className="text-base font-bold">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-[#4B5563]">
                Preset Name <span className="text-red-600">*</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  setName(`₹${summary.total.toLocaleString("en-IN")} (${summary.winners} Winners)`);
                  setError("");
                }}
                className="text-[11px] font-bold text-[#C2410C] hover:underline cursor-pointer"
              >
                Use Auto Name
              </button>
            </div>
            <input
              ref={nameInputRef}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError("");
              }}
              placeholder={`e.g. Monthly ₹${summary.total.toLocaleString("en-IN")} (${summary.winners} Winners)`}
              className={`mt-1 w-full h-11 rounded-xl border px-3 text-sm font-medium outline-none ${
                error && name.trim().length < 2
                  ? "border-red-500 ring-2 ring-red-200 bg-red-50/40"
                  : "border-[#D1D5DB] focus:border-[#C2410C]"
              }`}
            />
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-wider text-[#4B5563]">
                Prize Tiers
              </p>
              <button
                type="button"
                onClick={addTier}
                className="h-8 px-3 rounded-lg bg-[#FFF7ED] border border-orange-200 text-[#C2410C] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus size={13} /> Add Tier
              </button>
            </div>

            {tiers.map((t, idx) => {
              const count = Math.max(1, Math.floor(t.toRank || t.fromRank) - Math.floor(t.fromRank || 1) + 1);
              const sub = count * (Number(t.value) || 0);
              return (
                <div
                  key={idx}
                  className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3 space-y-2"
                >
                  <div className="grid grid-cols-12 gap-2 items-end">
                    <div className="col-span-3 sm:col-span-2">
                      <label className="text-[10px] font-semibold text-[#4B5563]">From #</label>
                      <input
                        type="number"
                        min="1"
                        max="500"
                        value={t.fromRank === 0 ? "" : t.fromRank}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const v = raw === "" ? 0 : Math.max(1, Math.floor(Number(raw) || 1));
                          updateTier(idx, {
                            fromRank: v,
                            toRank: v > 0 ? Math.max(v, t.toRank || v) : t.toRank,
                          });
                        }}
                        className="mt-0.5 w-full h-10 rounded-lg border border-[#D1D5DB] bg-white px-2 text-sm font-mono"
                      />
                    </div>
                    <div className="col-span-3 sm:col-span-2">
                      <label className="text-[10px] font-semibold text-[#4B5563]">To #</label>
                      <input
                        type="number"
                        min={t.fromRank || 1}
                        max="500"
                        value={t.toRank === 0 ? "" : t.toRank}
                        onChange={(e) => {
                          const raw = e.target.value;
                          updateTier(idx, {
                            toRank: raw === "" ? 0 : Math.max(1, Math.floor(Number(raw) || 1)),
                          });
                        }}
                        className="mt-0.5 w-full h-10 rounded-lg border border-[#D1D5DB] bg-white px-2 text-sm font-mono"
                      />
                    </div>
                    <div className="col-span-6 sm:col-span-4">
                      <label className="text-[10px] font-semibold text-[#4B5563]">Prize / Item Name</label>
                      <input
                        value={t.title}
                        onChange={(e) => updateTier(idx, { title: e.target.value })}
                        placeholder="e.g. Engine Oil 1L, Cash"
                        className="mt-0.5 w-full h-10 rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-sm"
                      />
                    </div>
                    <div className="col-span-9 sm:col-span-3">
                      <label className="text-[10px] font-semibold text-[#4B5563]">₹ Value (opt.)</label>
                      <input
                        type="number"
                        min="0"
                        value={t.value === 0 ? "" : t.value}
                        placeholder="Item / 0"
                        onChange={(e) => updateTier(idx, { value: Number(e.target.value) || 0 })}
                        className="mt-0.5 w-full h-10 rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-sm font-mono"
                      />
                    </div>
                    <div className="col-span-3 sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => removeTier(idx)}
                        className="h-10 w-10 rounded-lg border border-red-200 bg-red-50 text-red-700 flex items-center justify-center cursor-pointer"
                        aria-label="Remove tier"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#4B5563]">
                    <span>
                      <strong className="font-mono text-[#111827]">{formatTierRange(t)}</strong> ·{" "}
                      {count} winner{count > 1 ? "s" : ""}
                    </span>
                    <span className="font-mono font-bold text-[#111827]">
                      {t.value > 0 ? `Subtotal: ₹${sub.toLocaleString("en-IN")}` : "Non-cash item"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="rounded-xl bg-[#0F2744] text-white px-4 py-3 flex items-center justify-between">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-sky-300 font-semibold">
                Preset Total
              </p>
              <p className="text-sm font-bold">
                {summary.winners} Winner{summary.winners === 1 ? "" : "s"}
              </p>
            </div>
            <p className="text-xl font-black font-mono text-amber-300">
              {summary.total > 0 ? `₹${summary.total.toLocaleString("en-IN")}` : "Item Prizes"}
            </p>
          </div>

          {summary.hasTds && (
            <p className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 flex items-center gap-1.5">
              <AlertTriangle size={14} className="shrink-0" />
              A prize above ₹10,000 triggers 30% TDS under Section 194B.
            </p>
          )}
        </div>

        <div className="border-t border-[#E5E7EB] bg-white p-4 space-y-2.5 shrink-0">
          {error && (
            <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => submit(false)}
              className="flex-1 h-11 rounded-xl border border-[#D1D5DB] bg-white hover:bg-[#F9FAFB] text-xs font-bold text-[#111827] cursor-pointer disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save Preset"}
            </button>
            {canApplyNow && (
              <button
                type="button"
                disabled={saving}
                onClick={() => submit(true)}
                className="flex-1 h-11 rounded-xl bg-[#C2410C] hover:bg-[#9A3412] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save & Apply Now"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
