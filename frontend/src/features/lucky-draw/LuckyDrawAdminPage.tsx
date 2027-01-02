import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  Ban,
  Camera,
  Check,
  Copy,
  ExternalLink,
  Gift,
  Lock,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  Trash2,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { invoiceImageUrl } from "@/features/vouchers/utils/invoiceImage";
import {
  addCampaignPrize,
  addExcludedPhone,
  applyCampaignPrizes,
  clearCampaignPrizes,
  createCampaign,
  createPrizePreset,
  deleteCampaign,
  deleteCampaignPrize,
  deleteExcludedPhone,
  deletePrizePreset,
  deleteWinnerPhoto,
  downloadAllCustomersCsv,
  fetchCampaigns,
  fetchCampaignEntries,
  fetchCampaignStats,
  fetchPrizePresets,
  finalizeCampaignDraw,
  freezeCampaign,
  rerollCampaignWinner,
  runCampaignDraw,
  updateCampaign,
  updateCampaignPrize,
  updatePrizePreset,
  updateWinnerClaim,
  uploadWinnerPhoto,
  voidDrawEntry,
  type CampaignStats,
  type DrawCampaign,
  type DrawPrize,
  type DrawPrizeInput,
  type PrizePreset,
} from "./luckyDrawApi";
import LuckyDrawQrModal from "./LuckyDrawQrModal";
import PrizePresetModal from "./PrizePresetModal";
import {
  BUILTIN_PRIZE_PRESETS,
  formatTierRange,
  groupPrizesIntoTiers,
  type PrizeTier,
} from "./prizeTiers";

type TabKey = "overview" | "entries" | "prizes" | "settings";

function formatShortDate(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}

function toLocalInputValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function LuckyDrawAdminPage() {
  const [campaigns, setCampaigns] = useState<DrawCampaign[]>([]);
  const [selectedUuid, setSelectedUuid] = useState<string>("");
  const [stats, setStats] = useState<CampaignStats | null>(null);
  const [extraEntries, setExtraEntries] = useState<CampaignStats["entries"]>([]);
  const [loadingMoreEntries, setLoadingMoreEntries] = useState(false);
  const [tab, setTab] = useState<TabKey>("overview");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Create campaign modal-inline state
  const [showCreate, setShowCreate] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [newName, setNewName] = useState("Fuel & Win — Free Coupon Offer");
  const [newPetrolPer, setNewPetrolPer] = useState("200");
  const [newDieselPer, setNewDieselPer] = useState("1000");
  const [newDrawAt, setNewDrawAt] = useState("");
  const [newPresetId, setNewPresetId] = useState("");

  // Prize presets & tier builder modal
  const [savedPresets, setSavedPresets] = useState<PrizePreset[]>([]);
  const [copyFromUuid, setCopyFromUuid] = useState("");
  const [showAllPrizeRows, setShowAllPrizeRows] = useState(false);
  const [presetModal, setPresetModal] = useState<{
    mode: "create" | "edit" | "save-current";
    presetId?: string;
    initialName?: string;
    initialTiers?: PrizeTier[];
  } | null>(null);
  const [editingPrizeUuid, setEditingPrizeUuid] = useState<string | null>(null);
  const [editPrizeForm, setEditPrizeForm] = useState({ rank: "", title: "", value: "" });

  const selectedUuidRef = useRef("");
  const reqIdRef = useRef(0);

  // Edit settings state
  const [settingsForm, setSettingsForm] = useState({
    name: "",
    petrol_per_coupon: "200",
    diesel_per_coupon: "1000",
    petrol_rate_per_litre: "100",
    diesel_rate_per_litre: "90",
    daily_fill_cap_per_phone: "0",
    entry_cutoff_at: "",
    draw_at: "",
    whatsapp_channel_url: "",
    rules_text: "",
  });

  // Prize & exclusion forms
  const [prizeRank, setPrizeRank] = useState("1");
  const [prizeTitle, setPrizeTitle] = useState("");
  const [prizeValue, setPrizeValue] = useState("");
  const [exclPhone, setExclPhone] = useState("");
  const [exclLabel, setExclLabel] = useState("");

  const loadList = useCallback(async (pickUuid?: string) => {
    const reqId = ++reqIdRef.current;
    try {
      const [list, presets] = await Promise.all([
        fetchCampaigns(),
        fetchPrizePresets().catch(() => [] as PrizePreset[]),
      ]);
      if (reqId !== reqIdRef.current) return;
      setCampaigns(list);
      setSavedPresets(presets);
      const preferred = pickUuid !== undefined ? pickUuid : selectedUuidRef.current;
      const nextUuid = list.some((c) => c.uuid === preferred)
        ? preferred
        : list[0]?.uuid || "";
      selectedUuidRef.current = nextUuid;
      setSelectedUuid(nextUuid);
      if (nextUuid) {
        const s = await fetchCampaignStats(nextUuid);
        if (reqId !== reqIdRef.current) return;
        setStats(s);
        setExtraEntries([]);
        setSettingsForm({
          name: s.campaign.name,
          petrol_per_coupon: String(s.campaign.petrol_per_coupon),
          diesel_per_coupon: String(s.campaign.diesel_per_coupon),
          petrol_rate_per_litre: String(s.campaign.petrol_rate_per_litre),
          diesel_rate_per_litre: String(s.campaign.diesel_rate_per_litre),
          daily_fill_cap_per_phone: String(s.campaign.daily_fill_cap_per_phone),
          entry_cutoff_at: toLocalInputValue(s.campaign.entry_cutoff_at),
          draw_at: toLocalInputValue(s.campaign.draw_at),
          whatsapp_channel_url: s.campaign.whatsapp_channel_url || "",
          rules_text: s.campaign.rules_text || "",
        });
      } else {
        setStats(null);
      }
    } catch (err: any) {
      if (reqId !== reqIdRef.current) return;
      toast.error(err?.response?.data?.detail || "Failed to load lucky draw data.");
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadList();
  }, [loadList]);

  async function refreshCurrent() {
    const id = selectedUuidRef.current;
    if (!id) return;
    setBusy(true);
    try {
      await loadList(id);
    } finally {
      setBusy(false);
    }
  }

  async function exportCustomersCsv() {
    if (!stats) return;
    try {
      await downloadAllCustomersCsv(stats.campaign.uuid, stats.campaign.slug);
      toast.success("All customers exported to CSV.");
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not export CSV.");
    }
  }

  async function handleCreateCampaign(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const c = await createCampaign({
        name: newName.trim(),
        petrol_per_coupon: Number(newPetrolPer) || 200,
        diesel_per_coupon: Number(newDieselPer) || 1000,
        draw_at: newDrawAt ? new Date(newDrawAt).toISOString() : null,
      });
      const preset = [...savedPresets, ...BUILTIN_PRIZE_PRESETS].find(
        (p) => p.id === newPresetId
      );
      if (preset) {
        await applyCampaignPrizes(c.uuid, { prizes: preset.prizes, replace: false });
        toast.success(`Campaign created with "${preset.name}" (${preset.total_winners} prizes)!`);
      } else {
        toast.success("Campaign created!");
      }
      setShowCreate(false);
      await loadList(c.uuid);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not create campaign.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!stats) return;
    setBusy(true);
    try {
      await updateCampaign(stats.campaign.uuid, {
        name: settingsForm.name.trim(),
        petrol_per_coupon: Number(settingsForm.petrol_per_coupon),
        diesel_per_coupon: Number(settingsForm.diesel_per_coupon),
        petrol_rate_per_litre: Number(settingsForm.petrol_rate_per_litre),
        diesel_rate_per_litre: Number(settingsForm.diesel_rate_per_litre),
        daily_fill_cap_per_phone: Number(settingsForm.daily_fill_cap_per_phone),
        entry_cutoff_at: settingsForm.entry_cutoff_at
          ? new Date(settingsForm.entry_cutoff_at).toISOString()
          : null,
        draw_at: settingsForm.draw_at ? new Date(settingsForm.draw_at).toISOString() : null,
        whatsapp_channel_url: settingsForm.whatsapp_channel_url || null,
        rules_text: settingsForm.rules_text || null,
      });
      toast.success("Campaign settings saved.");
      await refreshCurrent();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not save settings.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddPrize(e: React.FormEvent) {
    e.preventDefault();
    if (!stats || !prizeTitle.trim()) return;
    setBusy(true);
    try {
      await addCampaignPrize(stats.campaign.uuid, {
        rank: Number(prizeRank) || 1,
        title: prizeTitle.trim(),
        value: Number(prizeValue) || 0,
      });
      setPrizeTitle("");
      setPrizeValue("");
      setPrizeRank(String((stats.prizes.length || 0) + 2));
      toast.success("Prize added.");
      await refreshCurrent();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to add prize.");
    } finally {
      setBusy(false);
    }
  }

  const allPresets = [...savedPresets, ...BUILTIN_PRIZE_PRESETS];

  async function handleApplyPresetObj(preset: PrizePreset) {
    if (!stats) return;
    if (
      stats.prizes.length > 0 &&
      !window.confirm(
        `Replace all ${stats.prizes.length} current prizes with "${preset.name}" (${preset.total_winners} winners, ₹${preset.total_value.toLocaleString("en-IN")})?`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await applyCampaignPrizes(stats.campaign.uuid, {
        prizes: preset.prizes,
        replace: true,
      });
      toast.success(`Loaded "${preset.name}" (${preset.total_winners} prizes).`);
      await loadList(stats.campaign.uuid);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not apply preset.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSavePresetModal(name: string, prizes: DrawPrizeInput[], applyNow: boolean) {
    if (presetModal?.mode === "edit" && presetModal.presetId) {
      await updatePrizePreset(presetModal.presetId, { name, prizes });
      toast.success(`Updated preset "${name}".`);
    } else {
      await createPrizePreset({ name, prizes });
      toast.success(`Saved preset "${name}".`);
    }
    if (applyNow && stats) {
      await applyCampaignPrizes(stats.campaign.uuid, { prizes, replace: true });
      toast.success(`Applied "${name}" to ${stats.campaign.name}.`);
    }
    await loadList(stats?.campaign.uuid);
  }

  async function handleDeletePresetObj(preset: PrizePreset) {
    if (!window.confirm(`Delete saved preset "${preset.name}"?`)) return;
    setBusy(true);
    try {
      await deletePrizePreset(preset.id);
      setSavedPresets(await fetchPrizePresets());
      toast.success("Preset deleted.");
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not delete preset.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyFromCampaign() {
    if (!stats || !copyFromUuid) return;
    setBusy(true);
    try {
      const other = await fetchCampaignStats(copyFromUuid);
      if (other.prizes.length === 0) {
        toast.error("Selected campaign has no prizes to copy.");
        return;
      }
      if (
        stats.prizes.length > 0 &&
        !window.confirm(
          `Replace current prizes with ${other.prizes.length} prizes from "${other.campaign.name}"?`
        )
      ) {
        return;
      }
      await applyCampaignPrizes(stats.campaign.uuid, {
        prizes: other.prizes.map((p) => ({
          rank: p.rank,
          title: p.title,
          value: p.value,
          draw_order: p.draw_order,
        })),
        replace: true,
      });
      toast.success(`Copied ${other.prizes.length} prizes from "${other.campaign.name}".`);
      setCopyFromUuid("");
      await loadList(stats.campaign.uuid);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not copy prizes.");
    } finally {
      setBusy(false);
    }
  }

  function startEditPrize(p: DrawPrize) {
    setEditingPrizeUuid(p.uuid);
    setEditPrizeForm({ rank: String(p.rank), title: p.title, value: String(p.value) });
  }

  async function handleSaveEditPrize(prizeUuid: string) {
    setBusy(true);
    try {
      await updateCampaignPrize(prizeUuid, {
        rank: Number(editPrizeForm.rank) || 1,
        title: editPrizeForm.title.trim() || "Prize",
        value: Number(editPrizeForm.value) || 0,
      });
      setEditingPrizeUuid(null);
      toast.success("Prize updated.");
      await loadList(stats?.campaign.uuid);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not update prize.");
    } finally {
      setBusy(false);
    }
  }

  async function handleClearAllPrizes() {
    if (!stats || stats.prizes.length === 0) return;
    if (!window.confirm(`Remove all ${stats.prizes.length} prizes from "${stats.campaign.name}"?`)) {
      return;
    }
    setBusy(true);
    try {
      await clearCampaignPrizes(stats.campaign.uuid);
      toast.success("All prizes cleared.");
      await loadList(stats.campaign.uuid);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not clear prizes.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddExclusion(e: React.FormEvent) {
    e.preventDefault();
    if (!stats || !exclPhone.trim()) return;
    setBusy(true);
    try {
      await addExcludedPhone(stats.campaign.uuid, {
        phone: exclPhone.trim(),
        label: exclLabel.trim() || undefined,
      });
      setExclPhone("");
      setExclLabel("");
      toast.success("Excluded number added.");
      await refreshCurrent();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to add exclusion.");
    } finally {
      setBusy(false);
    }
  }

  async function handleFreeze() {
    if (!stats) return;
    if (!window.confirm("Freeze entries now? Attendants won't be able to add more coupons.")) return;
    setBusy(true);
    try {
      await freezeCampaign(stats.campaign.uuid);
      toast.success("Pool frozen and snapshot hash locked.");
      await refreshCurrent();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to freeze pool.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRunDraw() {
    if (!stats) return;
    if (
      !window.confirm(
        `Draw tentative winners now for "${stats.campaign.name}"?\n\nResults stay PRIVATE in Review Mode so you can verify CCTV/entries and re-roll any mismatch before publishing live.`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await runCampaignDraw(stats.campaign.uuid);
      toast.success("Tentative winners drawn (private). Verify & finalize when ready.");
      await refreshCurrent();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not run draw.");
    } finally {
      setBusy(false);
    }
  }

  async function handleReroll(winnerUuid: string, prizeTitle: string) {
    const reason = window.prompt(
      `Optional reason for re-rolling ${prizeTitle} (leave blank to re-roll anyway; old phone will be disqualified):`,
      ""
    );
    if (reason === null) return;
    setBusy(true);
    try {
      const res = await rerollCampaignWinner(winnerUuid, reason.trim());
      toast.success(
        `Re-rolled ${prizeTitle}: new winner ${res.winning_coupon} (${res.phone}). Previous phone disqualified.`
      );
      await loadList(stats?.campaign.uuid);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not re-roll winner.");
    } finally {
      setBusy(false);
    }
  }

  async function handleFinalize() {
    if (!stats) return;
    if (
      !window.confirm(
        `FINALIZE & PUBLISH "${stats.campaign.name}"?\n\nWinners will go LIVE on the public QR page immediately and can NEVER be re-rolled again.`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await finalizeCampaignDraw(stats.campaign.uuid);
      toast.success("Winners finalized and published LIVE on the public page!");
      await refreshCurrent();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not finalize draw.");
    } finally {
      setBusy(false);
    }
  }

  async function handleVoid(entryUuid: string) {
    const reason = window.prompt("Reason for voiding this entry:");
    if (!reason || reason.trim().length < 2) return;
    setBusy(true);
    try {
      await voidDrawEntry(entryUuid, reason.trim());
      toast.success("Entry voided.");
      await refreshCurrent();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not void entry.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteCampaign(target?: DrawCampaign) {
    const camp = target || stats?.campaign;
    if (!camp) return;
    const confirmed = window.confirm(
      `Permanently DELETE "${camp.name}" (${camp.status})?\n\nThis will delete all its entries, coupons, prizes, and winners (including winner photos). This cannot be undone.`
    );
    if (!confirmed) return;
    setBusy(true);
    try {
      await deleteCampaign(camp.uuid);
      toast.success("Campaign deleted.");
      await loadList(camp.uuid === selectedUuidRef.current ? "" : selectedUuidRef.current);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not delete campaign.");
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadWinnerPhoto(winnerUuid: string, file: File) {
    setBusy(true);
    try {
      await uploadWinnerPhoto(winnerUuid, file);
      toast.success("Winner photo uploaded! Visible on the public page.");
      await refreshCurrent();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not upload photo.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteWinnerPhoto(winnerUuid: string) {
    if (!window.confirm("Remove this winner photo?")) return;
    setBusy(true);
    try {
      await deleteWinnerPhoto(winnerUuid);
      toast.success("Winner photo removed.");
      await refreshCurrent();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not remove photo.");
    } finally {
      setBusy(false);
    }
  }

  const publicUrl = stats
    ? `${window.location.origin}/public/draw/${stats.campaign.slug}`
    : `${window.location.origin}/public/draw`;
  const attendantUrl = `${window.location.origin}/draw-entry`;

  if (loading) {
    return <div className="p-6 text-sm text-[#4B5563]">Loading Lucky Draw admin...</div>;
  }

  return (
    <div className="space-y-4 pb-10">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#111827] flex items-center gap-2">
            <Gift className="text-[#C2410C]" size={22} />
            Lucky Draw Manager
          </h1>
          <p className="text-xs text-[#4B5563]">
            Separate from Today&apos;s Closing &amp; Slips. Controls coupon rates, entries, and live draw.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/draw-entry"
            className="h-10 px-3.5 rounded-xl bg-[#C2410C] hover:bg-[#9A3412] text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            Attendant Form <ExternalLink size={13} />
          </Link>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="h-10 px-3.5 rounded-xl border border-[#D1D5DB] bg-white hover:bg-[#F9FAFB] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus size={14} /> New Campaign
          </button>
        </div>
      </div>

      {/* Create Campaign Form */}
      {showCreate && (
        <form
          onSubmit={handleCreateCampaign}
          className="rounded-2xl border border-[#D1D5DB] bg-white p-4 grid sm:grid-cols-4 gap-3 items-end"
        >
          <div className="sm:col-span-2">
            <label className="text-xs font-semibold text-[#4B5563]">Campaign Name</label>
            <input
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="mt-1 w-full h-10 rounded-xl border border-[#D1D5DB] px-3 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-[#4B5563]">Petrol ₹/Coupon</label>
            <input
              type="number"
              required
              value={newPetrolPer}
              onChange={(e) => setNewPetrolPer(e.target.value)}
              className="mt-1 w-full h-10 rounded-xl border border-[#D1D5DB] px-3 text-sm font-mono"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-[#4B5563]">Diesel ₹/Coupon</label>
            <input
              type="number"
              required
              value={newDieselPer}
              onChange={(e) => setNewDieselPer(e.target.value)}
              className="mt-1 w-full h-10 rounded-xl border border-[#D1D5DB] px-3 text-sm font-mono"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="text-xs font-semibold text-[#4B5563]">Scheduled Draw Time</label>
            <input
              type="datetime-local"
              value={newDrawAt}
              onChange={(e) => setNewDrawAt(e.target.value)}
              className="mt-1 w-full h-10 rounded-xl border border-[#D1D5DB] px-3 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="text-xs font-semibold text-[#4B5563]">
              Prize Preset (Optional)
            </label>
            <select
              value={newPresetId}
              onChange={(e) => setNewPresetId(e.target.value)}
              className="mt-1 w-full h-10 rounded-xl border border-[#D1D5DB] bg-white px-3 text-sm"
            >
              <option value="">None (add prizes later)</option>
              {savedPresets.length > 0 && (
                <optgroup label="Your Saved Presets">
                  {savedPresets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — ₹{p.total_value.toLocaleString("en-IN")}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Starter Templates">
                {BUILTIN_PRIZE_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            </select>
            {(() => {
              const chosen = allPresets.find((p) => p.id === newPresetId);
              if (!chosen) return null;
              return (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {groupPrizesIntoTiers(chosen.prizes).map((t, i) => (
                    <span
                      key={i}
                      className="rounded-md bg-[#FFF7ED] border border-orange-200 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-[#9A3412]"
                    >
                      {formatTierRange(t)}: ₹{t.value.toLocaleString("en-IN")}
                    </span>
                  ))}
                </div>
              );
            })()}
          </div>
          <button
            type="submit"
            disabled={busy}
            className="sm:col-span-4 h-10 rounded-xl bg-[#0F2744] text-white text-sm font-bold cursor-pointer disabled:opacity-50"
          >
            Create Campaign
          </button>
        </form>
      )}

      {/* Empty state */}
      {campaigns.length === 0 ? (
        <div className="rounded-2xl border border-[#D1D5DB] bg-white p-8 text-center space-y-3">
          <Trophy className="h-10 w-10 text-[#C2410C] mx-auto" />
          <p className="text-base font-bold">Create your first Lucky Draw campaign</p>
          <p className="text-xs text-[#4B5563]">
            Click &ldquo;New Campaign&rdquo; above to set coupon rates, prizes, and your QR lookup link.
          </p>
        </div>
      ) : (
        <>
          {/* Campaign selector & Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <select
                value={selectedUuid}
                onChange={(e) => {
                  const id = e.target.value;
                  selectedUuidRef.current = id;
                  setSelectedUuid(id);
                  loadList(id);
                }}
                className="h-10 max-w-full sm:max-w-md rounded-xl border border-[#D1D5DB] bg-white px-3 text-xs sm:text-sm font-semibold"
              >
                {campaigns.map((c) => {
                  const dt = formatShortDate(c.created_at);
                  return (
                    <option key={c.uuid} value={c.uuid}>
                      {c.name} ({c.status} · {c.prize_count ?? 0} prizes · {c.total_coupons ?? 0} cpns{dt ? ` · ${dt}` : ""})
                    </option>
                  );
                })}
              </select>
              <button
                type="button"
                onClick={refreshCurrent}
                disabled={busy}
                className="h-10 w-10 rounded-xl border border-[#D1D5DB] bg-white flex items-center justify-center hover:bg-[#F9FAFB] cursor-pointer"
                title="Refresh stats"
              >
                <RefreshCw size={15} className={busy ? "animate-spin" : ""} />
              </button>
              {stats && (
                <button
                  type="button"
                  onClick={() => handleDeleteCampaign()}
                  disabled={busy}
                  className="h-10 px-3 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  title="Delete this campaign"
                >
                  <Trash2 size={14} />
                  <span className="hidden sm:inline">Delete</span>
                </button>
              )}
            </div>

            <div className="inline-flex rounded-xl bg-white border border-[#D1D5DB] p-1 overflow-x-auto max-w-full">
              {(
                [
                  { key: "overview", label: "Overview" },
                  { key: "entries", label: "Entries" },
                  { key: "prizes", label: stats ? `Prizes (${stats.prizes.length})` : "Prizes" },
                  { key: "settings", label: "Settings" },
                ] as const
              ).map((k) => (
                <button
                  key={k.key}
                  type="button"
                  onClick={() => setTab(k.key)}
                  className={`px-3 sm:px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer ${
                    tab === k.key ? "bg-[#0F2744] text-white" : "text-[#4B5563] hover:text-[#111827]"
                  }`}
                >
                  {k.label}
                </button>
              ))}
            </div>
          </div>

          {stats && tab === "overview" && (
            <div className="space-y-4">
              {/* KPI cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-2xl border border-[#D1D5DB] bg-white p-4">
                  <p className="text-xs font-semibold text-[#4B5563]">Coupons Issued</p>
                  <p className="mt-1 text-2xl font-bold font-mono text-[#C2410C]">
                    {stats.summary.total_coupons.toLocaleString("en-IN")}
                  </p>
                  <p className="text-[11px] text-[#4B5563] mt-0.5">
                    Today: +{stats.summary.today_coupons}
                  </p>
                </div>
                <div className="rounded-2xl border border-[#D1D5DB] bg-white p-4">
                  <p className="text-xs font-semibold text-[#4B5563]">Eligible Fills</p>
                  <p className="mt-1 text-2xl font-bold font-mono text-[#111827]">
                    {stats.summary.eligible_entries.toLocaleString("en-IN")}
                  </p>
                  <p className="text-[11px] text-[#4B5563] mt-0.5">
                    Voided: {stats.summary.voided_entries}
                  </p>
                </div>
                <div className="rounded-2xl border border-[#D1D5DB] bg-white p-4">
                  <p className="text-xs font-semibold text-[#4B5563]">Unique Phones</p>
                  <p className="mt-1 text-2xl font-bold font-mono text-[#111827]">
                    {stats.summary.unique_phones.toLocaleString("en-IN")}
                  </p>
                </div>
                <div
                  className={`rounded-2xl border p-4 ${
                    stats.summary.today_coupon_exceeds_sales
                      ? "border-red-400 bg-red-50"
                      : "border-[#D1D5DB] bg-white"
                  }`}
                >
                  <p className="text-xs font-semibold text-[#4B5563]">Fuel ₹ Entered</p>
                  <p className="mt-1 text-2xl font-bold font-mono text-[#111827]">
                    ₹{stats.summary.total_amount.toLocaleString("en-IN")}
                  </p>
                  <p className="text-[11px] text-[#4B5563] mt-0.5">
                    P: ₹{stats.summary.petrol_amount.toLocaleString("en-IN")} · D: ₹
                    {stats.summary.diesel_amount.toLocaleString("en-IN")}
                  </p>
                  {stats.summary.today_closing_sales != null && (
                    <p
                      className={`text-[11px] font-semibold mt-1 ${
                        stats.summary.today_coupon_exceeds_sales
                          ? "text-red-700"
                          : "text-emerald-700"
                      }`}
                    >
                      {stats.summary.today_coupon_exceeds_sales ? "⚠ " : "✓ "}
                      Today: ₹{stats.summary.today_amount.toLocaleString("en-IN")} / ₹
                      {stats.summary.today_closing_sales.toLocaleString("en-IN")} closing
                    </p>
                  )}
                </div>
              </div>

              {stats.summary.today_coupon_exceeds_sales && (
                <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 flex items-center gap-2 text-xs font-bold text-red-800">
                  <AlertTriangle size={16} className="shrink-0" />
                  <span>
                    Warning: Today&apos;s Coupon ₹ (₹
                    {stats.summary.today_amount.toLocaleString("en-IN")}) exceeds Today&apos;s
                    Closing fuel sales (₹
                    {stats.summary.today_closing_sales?.toLocaleString("en-IN")}). Check Entries
                    tab for wrong or fake amounts.
                  </span>
                </div>
              )}

              {/* Share links + Draw Controls */}
              <div className="grid md:grid-cols-2 gap-4">
                <div className="rounded-2xl border border-[#D1D5DB] bg-white p-4 space-y-3">
                  <h2 className="text-sm font-bold">Links for QR &amp; Attendants</h2>
                  <div className="space-y-2 text-xs">
                    <div className="rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] p-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-[#111827]">Public Customer / QR URL</p>
                        <p className="font-mono text-[#4B5563] truncate">{publicUrl}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(publicUrl);
                          toast.success("Public QR URL copied!");
                        }}
                        className="shrink-0 p-2 rounded-lg hover:bg-white border border-[#D1D5DB] cursor-pointer"
                      >
                        <Copy size={14} />
                      </button>
                    </div>
                    <div className="rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] p-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-[#111827]">Attendant Entry URL</p>
                        <p className="font-mono text-[#4B5563] truncate">{attendantUrl}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(attendantUrl);
                          toast.success("Attendant URL copied!");
                        }}
                        className="shrink-0 p-2 rounded-lg hover:bg-white border border-[#D1D5DB] cursor-pointer"
                      >
                        <Copy size={14} />
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setShowQrModal(true)}
                      className="inline-flex h-10 items-center gap-1.5 px-3.5 rounded-xl bg-[#0F2744] hover:bg-[#1E3A5F] text-white text-xs font-bold cursor-pointer"
                    >
                      <QrCode size={14} /> QR &amp; Print Poster
                    </button>
                    <Link
                      to={
                        stats.campaign.status === "completed"
                          ? `/public/draw/${stats.campaign.slug}?reveal=1`
                          : `/public/draw/${stats.campaign.slug}`
                      }
                      target="_blank"
                      className="inline-flex h-10 items-center gap-1.5 px-3.5 rounded-xl border border-[#D1D5DB] text-xs font-bold hover:bg-[#F9FAFB]"
                    >
                      {stats.campaign.status === "completed"
                        ? "Open Results & Replay"
                        : "Open Public Live Draw Page"}{" "}
                      <ExternalLink size={13} />
                    </Link>
                  </div>
                </div>

                <div className="rounded-2xl border border-[#D1D5DB] bg-white p-4 space-y-3">
                  <h2 className="text-sm font-bold flex items-center gap-1.5">
                    <Trophy size={16} className="text-[#C2410C]" />
                    Live Draw Control
                  </h2>
                  <p className="text-xs text-[#4B5563]">
                    Status: <strong className="uppercase text-[#111827]">{stats.campaign.status}</strong>
                    {stats.campaign.pool_hash && (
                      <span className="ml-2 font-mono text-[10px]">
                        <Lock size={10} className="inline mr-0.5" />
                        {stats.campaign.pool_hash.slice(0, 10)}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-[#4B5563]">
                    Prizes configured: <strong>{stats.prizes.length}</strong> · 1st Prize drawn first, max 1 reward per phone number.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {stats.campaign.status === "active" && (
                      <button
                        type="button"
                        onClick={handleFreeze}
                        disabled={busy}
                        className="h-10 px-4 rounded-xl border border-amber-400 bg-amber-50 text-amber-900 text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        Freeze Entries
                      </button>
                    )}
                    {(stats.campaign.status === "active" || stats.campaign.status === "frozen") && (
                      <button
                        type="button"
                        onClick={handleRunDraw}
                        disabled={busy || stats.prizes.length === 0 || stats.summary.total_coupons === 0}
                        className="h-10 px-5 rounded-xl bg-[#C2410C] hover:bg-[#9A3412] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        Draw Winners (Private Review)
                      </button>
                    )}
                    {stats.campaign.status === "review" && (
                      <button
                        type="button"
                        onClick={handleFinalize}
                        disabled={busy}
                        className="h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        Finalize &amp; Publish Live
                      </button>
                    )}
                    {stats.campaign.status === "completed" && (
                      <span className="inline-flex h-10 items-center rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 text-xs font-bold text-emerald-800">
                        Finalized &amp; Published Live
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {stats.campaign.status === "review" && (
                <div className="rounded-xl border border-amber-400 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>Private Review Mode:</strong> Winners below are{" "}
                    <strong>HIDDEN from customers</strong> right now. Check CCTV / staff relatives,{" "}
                    <strong>Re-roll</strong> any mismatch (disqualifies that phone), then click{" "}
                    <strong>Finalize &amp; Publish Live</strong>.
                  </span>
                </div>
              )}

              {/* Winners Table (internal full phone/name + claim tracker) */}
              {stats.winners.length > 0 && (
                <div className="rounded-2xl border border-[#D1D5DB] bg-white p-4 space-y-3">
                  <h2 className="text-sm font-bold">Winners &amp; Prize Handover (Internal)</h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="text-[#4B5563] uppercase border-b border-[#E5E7EB]">
                        <tr>
                          <th className="py-2 pr-3">Prize</th>
                          <th className="py-2 pr-3">Coupon</th>
                          <th className="py-2 pr-3">Phone / Name</th>
                          <th className="py-2 pr-3">CCTV Check (Entered By / Time IST)</th>
                          <th className="py-2 pr-3">Photo</th>
                          <th className="py-2 pr-3">Claim Status</th>
                          <th className="py-2">Contact</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F3F4F6]">
                        {stats.winners.map((w) => {
                          const photoSrc = invoiceImageUrl(w.photo_url);
                          return (
                          <tr key={w.uuid}>
                            <td className="py-2.5 pr-3 font-semibold">
                              #{w.rank} {w.prize_title}
                            </td>
                            <td className="py-2.5 pr-3 font-mono font-bold text-[#C2410C]">
                              {w.winning_coupon}
                            </td>
                            <td className="py-2.5 pr-3 font-mono">
                              {w.phone}
                              {w.name && <span className="block font-sans text-[#4B5563]">{w.name}</span>}
                              {w.claim_notes && (
                                <span className="block mt-0.5 font-sans text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 max-w-[200px]">
                                  {w.claim_notes}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 pr-3 text-[11px] leading-snug">
                              <span className="font-semibold text-[#111827]">
                                {w.entered_by_name || "Unknown"}
                              </span>
                              {w.entry_slip_no && (
                                <span className="ml-1 font-mono text-[#4B5563]">
                                  ({w.entry_slip_no})
                                </span>
                              )}
                              {w.entry_created_at && (
                                <span className="block font-mono text-[#4B5563]">
                                  {new Date(w.entry_created_at).toLocaleString("en-IN", {
                                    timeZone: "Asia/Kolkata",
                                    day: "2-digit",
                                    month: "short",
                                    year: "numeric",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                    hour12: true,
                                  })}{" "}
                                  IST
                                </span>
                              )}
                              {w.entry_fuel_type && w.entry_amount != null && (
                                <span className="block text-[#6B7280]">
                                  {w.entry_fuel_type} · ₹{w.entry_amount.toLocaleString("en-IN")}
                                  {w.entry_vehicle_no ? ` · Veh: ${w.entry_vehicle_no}` : ""}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 pr-3">
                              <div className="flex items-center gap-1.5">
                                {photoSrc ? (
                                  <>
                                    <a
                                      href={photoSrc}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="Open full photo"
                                    >
                                      <img
                                        src={photoSrc}
                                        alt={`Winner #${w.rank}`}
                                        className="h-10 w-10 rounded-lg object-cover border border-[#D1D5DB]"
                                      />
                                    </a>
                                    <div className="flex flex-col gap-1">
                                      <label
                                        className="inline-flex h-6 items-center gap-0.5 rounded border border-[#D1D5DB] bg-white hover:bg-[#F9FAFB] px-1.5 text-[10px] font-semibold text-[#111827] cursor-pointer"
                                        title="Replace photo"
                                      >
                                        <Camera size={10} /> Change
                                        <input
                                          type="file"
                                          accept="image/jpeg,image/png,image/webp"
                                          className="sr-only"
                                          disabled={busy}
                                          onChange={(e) => {
                                            const f = e.target.files?.[0];
                                            e.target.value = "";
                                            if (f) handleUploadWinnerPhoto(w.uuid, f);
                                          }}
                                        />
                                      </label>
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => handleDeleteWinnerPhoto(w.uuid)}
                                        className="inline-flex h-6 items-center gap-0.5 rounded border border-red-200 bg-red-50 hover:bg-red-100 px-1.5 text-[10px] font-semibold text-red-700 cursor-pointer disabled:opacity-50"
                                      >
                                        <X size={10} /> Remove
                                      </button>
                                    </div>
                                  </>
                                ) : (
                                  <label className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D1D5DB] bg-[#F9FAFB] hover:bg-white px-2.5 text-[11px] font-semibold text-[#111827] cursor-pointer whitespace-nowrap">
                                    <Camera size={12} /> Upload
                                    <input
                                      type="file"
                                      accept="image/jpeg,image/png,image/webp"
                                      className="sr-only"
                                      disabled={busy}
                                      onChange={(e) => {
                                        const f = e.target.files?.[0];
                                        e.target.value = "";
                                        if (f) handleUploadWinnerPhoto(w.uuid, f);
                                      }}
                                    />
                                  </label>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 pr-3">
                              <select
                                value={w.claim_status}
                                onChange={async (e) => {
                                  await updateWinnerClaim(w.uuid, {
                                    claim_status: e.target.value as any,
                                  });
                                  toast.success("Claim status updated.");
                                  await refreshCurrent();
                                }}
                                className="h-8 rounded-lg border border-[#D1D5DB] bg-white px-2 text-xs font-semibold"
                              >
                                <option value="pending">Pending</option>
                                <option value="verified">Verified</option>
                                <option value="claimed">Claimed</option>
                              </select>
                            </td>
                            <td className="py-2.5">
                              {stats.campaign.status === "review" ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleReroll(w.uuid, `#${w.rank} ${w.prize_title}`)}
                                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-300 bg-red-50 hover:bg-red-100 text-red-700 px-2.5 font-bold cursor-pointer disabled:opacity-50"
                                >
                                  <RefreshCw size={12} /> Re-roll
                                </button>
                              ) : (
                                <a
                                  href={`https://wa.me/91${w.phone}?text=${encodeURIComponent(
                                    `Congratulations! Your coupon ${w.winning_coupon} won #${w.rank} ${w.prize_title} in ${stats.campaign.name}. Please bring this phone & ID to collect your prize.`
                                  )}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex h-8 items-center rounded-lg bg-emerald-600 text-white px-2.5 font-semibold"
                                >
                                  WhatsApp Winner
                                </a>
                              )}
                            </td>
                          </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Anti-fraud summary */}
              <div className="grid md:grid-cols-2 gap-4">
                <div className="rounded-2xl border border-[#D1D5DB] bg-white p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold flex items-center gap-1.5">
                      <Users size={15} /> Saved Customers / Top Phones
                    </h3>
                    {stats.top_phones.length > 0 && (
                      <button
                        type="button"
                        onClick={exportCustomersCsv}
                        className="text-[11px] font-bold text-[#C2410C] hover:underline cursor-pointer"
                      >
                        Export CSV
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-[#F3F4F6] text-xs">
                    {stats.top_phones.slice(0, 8).map((p) => (
                      <div key={p.phone} className="py-1.5 flex items-center justify-between">
                        <span className="font-mono">
                          {p.phone} {p.name ? `· ${p.name}` : ""}
                        </span>
                        <span className="font-semibold">
                          {p.coupons} cpns ({p.fills} fills)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="rounded-2xl border border-[#D1D5DB] bg-white p-4 space-y-2">
                  <h3 className="text-sm font-bold">Entries by Attendant</h3>
                  <div className="divide-y divide-[#F3F4F6] text-xs">
                    {stats.attendants.map((a) => (
                      <div key={a.name} className="py-1.5 flex items-center justify-between">
                        <span className="font-semibold">{a.name}</span>
                        <span>
                          {a.fills} fills · {a.coupons} cpns · ₹{a.amount.toLocaleString("en-IN")}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* All Campaigns & Past Draws (quick open or delete) */}
              {campaigns.length > 0 && (
                <div className="rounded-2xl border border-[#D1D5DB] bg-white p-4 space-y-2.5">
                  <h3 className="text-sm font-bold">All Campaigns &amp; Past Draws ({campaigns.length})</h3>
                  <div className="divide-y divide-[#F3F4F6] text-xs">
                    {campaigns.map((c) => {
                      const isCurrent = c.uuid === stats.campaign.uuid;
                      const when = c.drawn_at || c.created_at;
                      return (
                        <div
                          key={c.uuid}
                          className="py-2 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-[#111827] flex items-center gap-1.5 flex-wrap">
                              <span className="truncate">{c.name}</span>
                              <span
                                className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                                  c.status === "completed"
                                    ? "bg-emerald-100 text-emerald-800"
                                    : c.status === "review"
                                      ? "bg-amber-100 text-amber-800"
                                      : "bg-sky-100 text-sky-800"
                                }`}
                              >
                                {c.status}
                              </span>
                            </p>
                            <p className="text-[11px] text-[#4B5563]">
                              {when
                                ? new Date(/[zZ]|[+-]\d{2}:\d{2}$/.test(when) ? when : `${when}Z`).toLocaleString(
                                    "en-IN",
                                    {
                                      timeZone: "Asia/Kolkata",
                                      day: "2-digit",
                                      month: "short",
                                      year: "numeric",
                                      hour: "2-digit",
                                      minute: "2-digit",
                                      hour12: true,
                                    }
                                  ) + " IST · "
                                : ""}
                              {c.total_coupons ?? 0} cpns · {c.prize_count ?? 0} prizes
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {!isCurrent && (
                              <button
                                type="button"
                                onClick={() => {
                                  selectedUuidRef.current = c.uuid;
                                  setSelectedUuid(c.uuid);
                                  loadList(c.uuid);
                                }}
                                className="h-8 px-2.5 rounded-lg border border-[#D1D5DB] bg-white hover:bg-[#F9FAFB] font-semibold cursor-pointer"
                              >
                                Open
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDeleteCampaign(c)}
                              className="h-8 px-2.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 size={12} /> Delete
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {stats && tab === "entries" && (() => {
            const visibleEntries = [...stats.entries, ...extraEntries];
            const totalEntries = stats.entries_total ?? visibleEntries.length;
            const hasMore = visibleEntries.length < totalEntries;
            return (
            <div className="rounded-2xl border border-[#D1D5DB] bg-white p-4 space-y-3 overflow-x-auto">
              <div className="flex items-center justify-between text-xs text-[#4B5563]">
                <span>
                  Showing <strong className="text-[#111827]">{visibleEntries.length}</strong> of{" "}
                  <strong className="text-[#111827]">{totalEntries}</strong> entries
                </span>
              </div>
              <table className="w-full text-xs text-left">
                <thead className="text-[#4B5563] uppercase border-b border-[#E5E7EB]">
                  <tr>
                    <th className="py-2 pr-3">Phone / Name</th>
                    <th className="py-2 pr-3">Vehicle</th>
                    <th className="py-2 pr-3">Fuel</th>
                    <th className="py-2 pr-3">Amount</th>
                    <th className="py-2 pr-3">Coupons</th>
                    <th className="py-2 pr-3">Date &amp; Time (IST)</th>
                    <th className="py-2 pr-3">Added By</th>
                    <th className="py-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3F4F6]">
                  {visibleEntries.map((e) => (
                    <tr key={e.uuid} className={e.voided ? "opacity-50 line-through" : ""}>
                      <td className="py-2 pr-3 font-mono">
                        {e.phone}
                        {e.name && <span className="block font-sans text-[#4B5563]">{e.name}</span>}
                      </td>
                      <td className="py-2 pr-3 font-mono text-[#4B5563]">{e.vehicle_no || "-"}</td>
                      <td className="py-2 pr-3">{e.fuel_type}</td>
                      <td className="py-2 pr-3 font-mono">₹{e.amount.toFixed(0)}</td>
                      <td className="py-2 pr-3 font-mono font-semibold">
                        +{e.coupon_count} ({e.coupon_range})
                      </td>
                      <td className="py-2 pr-3 font-mono whitespace-nowrap text-[#4B5563]">
                        {new Date(e.created_at).toLocaleString("en-IN", {
                          timeZone: "Asia/Kolkata",
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                          hour12: true,
                        })}
                      </td>
                      <td className="py-2 pr-3">{e.entered_by_name || "-"}</td>
                      <td className="py-2">
                        {!e.voided && stats.campaign.status !== "completed" ? (
                          <button
                            type="button"
                            onClick={() => handleVoid(e.uuid)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-red-700 font-semibold cursor-pointer"
                          >
                            <Ban size={12} /> Void
                          </button>
                        ) : e.voided ? (
                          <span className="text-red-700">{e.void_reason || "Voided"}</span>
                        ) : (
                          "-"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {hasMore && (
                <button
                  type="button"
                  disabled={loadingMoreEntries}
                  onClick={async () => {
                    setLoadingMoreEntries(true);
                    try {
                      const page = await fetchCampaignEntries(
                        stats.campaign.uuid,
                        visibleEntries.length,
                        200
                      );
                      setExtraEntries((prev) => [...prev, ...page.entries]);
                    } catch (err: any) {
                      toast.error(err?.response?.data?.detail || "Could not load more entries.");
                    } finally {
                      setLoadingMoreEntries(false);
                    }
                  }}
                  className="w-full h-10 rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] hover:bg-[#F3F4F6] text-xs font-bold text-[#111827] cursor-pointer disabled:opacity-50"
                >
                  {loadingMoreEntries
                    ? "Loading..."
                    : `Load more entries (${totalEntries - visibleEntries.length} remaining)`}
                </button>
              )}
            </div>
            );
          })()}

          {stats && tab === "prizes" && (() => {
            const isLocked = stats.campaign.status === "review" || stats.campaign.status === "completed";
            const activeTiers = groupPrizesIntoTiers(stats.prizes);
            const totalPrizeVal = stats.prizes.reduce((s, p) => s + p.value, 0);
            return (
              <div className="space-y-4">
                {/* Reusable Prize Presets */}
                <div className="rounded-2xl border border-[#D1D5DB] bg-white p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-[#111827]">
                        Prize Presets (1-Click Setup)
                      </h2>
                      <p className="text-[11px] text-[#4B5563]">
                        Create your own prize tiers once and select them directly for any campaign.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPresetModal({
                          mode: "create",
                          initialName: "",
                          initialTiers: [
                            { fromRank: 1, toRank: 1, title: "1st Prize", value: 2000 },
                            { fromRank: 2, toRank: 2, title: "2nd Prize", value: 1000 },
                            { fromRank: 3, toRank: 3, title: "3rd Prize", value: 500 },
                            { fromRank: 4, toRank: 10, title: "Cash Prize", value: 100 },
                          ],
                        })
                      }
                      className="h-9 px-3 rounded-xl bg-[#C2410C] hover:bg-[#9A3412] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus size={14} /> New Preset
                    </button>
                  </div>

                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {allPresets.map((preset) => {
                      const isCustom = savedPresets.some((p) => p.id === preset.id);
                      const tiers = groupPrizesIntoTiers(preset.prizes);
                      return (
                        <div
                          key={preset.id}
                          className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5 flex flex-col justify-between gap-3"
                        >
                          <div className="space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <span
                                  className={`inline-block text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                                    isCustom
                                      ? "bg-emerald-100 text-emerald-800"
                                      : "bg-slate-200 text-slate-700"
                                  }`}
                                >
                                  {isCustom ? "Saved" : "Template"}
                                </span>
                                <h3 className="text-sm font-bold text-[#111827] mt-1 leading-snug">
                                  {preset.name}
                                </h3>
                              </div>
                              <p className="shrink-0 font-mono text-sm font-black text-[#0F2744]">
                                {preset.total_value > 0
                                  ? `₹${preset.total_value.toLocaleString("en-IN")}`
                                  : "Items"}
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {tiers.map((t, i) => (
                                <span
                                  key={i}
                                  className="rounded-md bg-white border border-[#E5E7EB] px-1.5 py-0.5 text-[10px] font-mono text-[#374151]"
                                >
                                  {formatTierRange(t)}:{" "}
                                  {t.value > 0 ? `₹${t.value.toLocaleString("en-IN")}` : t.title}
                                </span>
                              ))}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 pt-1 border-t border-[#E5E7EB]">
                            <button
                              type="button"
                              disabled={busy || isLocked}
                              onClick={() => handleApplyPresetObj(preset)}
                              className="flex-1 h-8 rounded-lg bg-[#0F2744] hover:bg-[#1E3A5F] text-white text-xs font-bold cursor-pointer disabled:opacity-40"
                            >
                              Use Preset
                            </button>
                            {isCustom && (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    setPresetModal({
                                      mode: "edit",
                                      presetId: preset.id,
                                      initialName: preset.name,
                                      initialTiers: tiers,
                                    })
                                  }
                                  className="h-8 w-8 rounded-lg border border-[#D1D5DB] bg-white hover:bg-[#F3F4F6] flex items-center justify-center text-[#111827] cursor-pointer"
                                  title="Edit preset"
                                >
                                  <Pencil size={13} />
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleDeletePresetObj(preset)}
                                  className="h-8 w-8 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 flex items-center justify-center text-red-700 cursor-pointer"
                                  title="Delete preset"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {!isLocked && campaigns.length > 1 && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E5E7EB]">
                      <select
                        value={copyFromUuid}
                        onChange={(e) => setCopyFromUuid(e.target.value)}
                        className="h-9 flex-1 min-w-[200px] rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-xs"
                      >
                        <option value="">Or copy prizes from another campaign...</option>
                        {campaigns
                          .filter((c) => c.uuid !== stats.campaign.uuid)
                          .map((c) => (
                            <option key={c.uuid} value={c.uuid}>
                              {c.name} ({c.prize_count ?? 0} prizes · ₹{(c.total_prize_value ?? 0).toLocaleString("en-IN")})
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        disabled={busy || !copyFromUuid}
                        onClick={handleCopyFromCampaign}
                        className="h-9 px-3 rounded-lg border border-[#D1D5DB] bg-white hover:bg-[#F3F4F6] text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        Copy Prizes
                      </button>
                    </div>
                  )}
                </div>

                {/* Current Campaign Prizes */}
                <div className="rounded-2xl border border-[#D1D5DB] bg-white p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-[#111827]">
                        Current Campaign Prizes
                      </h2>
                      <p className="text-[11px] text-[#4B5563]">
                        Keep each prize ≤ ₹10,000 to avoid 30% TDS under Sec 194B.
                        {isLocked && " (Locked during review/after completion.)"}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {stats.prizes.length > 0 && (
                        <>
                          <span className="rounded-lg bg-[#FFF7ED] border border-orange-200 px-2.5 py-1 text-xs font-mono font-bold text-[#9A3412]">
                            {stats.prizes.length} winners
                            {totalPrizeVal > 0 ? ` · ₹${totalPrizeVal.toLocaleString("en-IN")}` : ""}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setPresetModal({
                                mode: "save-current",
                                initialName: `${stats.campaign.name.slice(0, 28)} ₹${totalPrizeVal.toLocaleString("en-IN")}`,
                                initialTiers: activeTiers,
                              })
                            }
                            className="h-8 px-2.5 rounded-lg border border-[#D1D5DB] bg-white hover:bg-[#F9FAFB] text-[11px] font-bold cursor-pointer"
                          >
                            Save as Preset
                          </button>
                          {!isLocked && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={handleClearAllPrizes}
                              className="h-8 px-2.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-[11px] font-bold text-red-700 cursor-pointer disabled:opacity-50"
                            >
                              Clear All
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Grouped tiers summary */}
                  {stats.prizes.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-[#F9FAFB] p-6 text-center text-xs text-[#4B5563]">
                      No prizes yet. Pick a preset above or add a single prize below.
                    </div>
                  ) : (
                    <>
                      <div className="divide-y divide-[#F3F4F6] rounded-xl border border-[#E5E7EB] overflow-hidden">
                        {activeTiers.map((t, i) => {
                          const count = t.toRank - t.fromRank + 1;
                          const subtotal = count * t.value;
                          return (
                            <div
                              key={i}
                              className="px-3.5 py-2.5 bg-white flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="shrink-0 rounded-md bg-[#0F2744] text-white px-2 py-0.5 font-mono font-bold">
                                  {formatTierRange(t)}
                                </span>
                                <span className="font-semibold text-[#111827] truncate">
                                  {t.title}
                                </span>
                                {t.value > 10000 && (
                                  <span className="inline-flex items-center gap-1 rounded bg-amber-100 text-amber-900 px-1.5 py-0.5 text-[10px] font-bold">
                                    <AlertTriangle size={10} /> TDS 30%
                                  </span>
                                )}
                              </div>
                              <div className="font-mono text-[#4B5563] whitespace-nowrap">
                                {t.value <= 0 ? (
                                  <strong className="text-[#111827]">
                                    {count > 1 ? `${count} items` : "Item"}
                                  </strong>
                                ) : count > 1 ? (
                                  <>
                                    {count} × ₹{t.value.toLocaleString("en-IN")} ={" "}
                                    <strong className="text-[#111827]">
                                      ₹{subtotal.toLocaleString("en-IN")}
                                    </strong>
                                  </>
                                ) : (
                                  <strong className="text-[#111827]">
                                    ₹{t.value.toLocaleString("en-IN")}
                                  </strong>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-between pt-1">
                        <button
                          type="button"
                          onClick={() => setShowAllPrizeRows((v) => !v)}
                          className="text-xs font-bold text-[#C2410C] hover:underline cursor-pointer"
                        >
                          {showAllPrizeRows
                            ? "Hide individual rows"
                            : `Edit individual ranks (${stats.prizes.length})`}
                        </button>
                      </div>

                      {showAllPrizeRows && (
                        <div className="divide-y divide-[#F3F4F6] border border-[#E5E7EB] rounded-xl px-3 text-xs">
                          {stats.prizes.map((p) => {
                            const isEditing = editingPrizeUuid === p.uuid;
                            return (
                              <div
                                key={p.uuid}
                                className="py-2 flex flex-wrap items-center justify-between gap-2"
                              >
                                {isEditing ? (
                                  <>
                                    <div className="flex flex-wrap items-center gap-1.5 flex-1">
                                      <input
                                        type="number"
                                        min="1"
                                        value={editPrizeForm.rank}
                                        onChange={(e) =>
                                          setEditPrizeForm({ ...editPrizeForm, rank: e.target.value })
                                        }
                                        className="w-16 h-8 rounded-lg border border-[#D1D5DB] px-2 font-mono"
                                      />
                                      <input
                                        value={editPrizeForm.title}
                                        onChange={(e) =>
                                          setEditPrizeForm({ ...editPrizeForm, title: e.target.value })
                                        }
                                        className="flex-1 min-w-[120px] h-8 rounded-lg border border-[#D1D5DB] px-2"
                                      />
                                      <input
                                        type="number"
                                        min="0"
                                        value={editPrizeForm.value}
                                        onChange={(e) =>
                                          setEditPrizeForm({ ...editPrizeForm, value: e.target.value })
                                        }
                                        className="w-24 h-8 rounded-lg border border-[#D1D5DB] px-2 font-mono"
                                      />
                                    </div>
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => handleSaveEditPrize(p.uuid)}
                                        className="h-8 w-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center cursor-pointer"
                                      >
                                        <Check size={14} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingPrizeUuid(null)}
                                        className="h-8 w-8 rounded-lg border border-[#D1D5DB] flex items-center justify-center cursor-pointer"
                                      >
                                        <X size={14} />
                                      </button>
                                    </div>
                                  </>
                                ) : (
                                  <>
                                    <div className="flex items-center gap-2">
                                      <span className="font-bold">
                                        #{p.rank} {p.title}
                                      </span>
                                      <span className="font-mono text-[#4B5563]">
                                        {p.value > 0
                                          ? `₹${p.value.toLocaleString("en-IN")}`
                                          : "Item"}
                                      </span>
                                    </div>
                                    {!isLocked && (
                                      <div className="flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => startEditPrize(p)}
                                          className="p-1.5 rounded-lg hover:bg-[#F3F4F6] text-[#4B5563] cursor-pointer"
                                          title="Edit prize"
                                        >
                                          <Pencil size={13} />
                                        </button>
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={async () => {
                                            await deleteCampaignPrize(p.uuid);
                                            await loadList(stats.campaign.uuid);
                                          }}
                                          className="p-1.5 rounded-lg hover:bg-red-50 text-red-600 cursor-pointer"
                                          title="Delete prize"
                                        >
                                          <Trash2 size={13} />
                                        </button>
                                      </div>
                                    )}
                                  </>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}

                  {/* Add single prize */}
                  {!isLocked && (
                    <form onSubmit={handleAddPrize} className="grid sm:grid-cols-4 gap-2 pt-2 border-t border-[#E5E7EB]">
                      <input
                        type="number"
                        min="1"
                        value={prizeRank}
                        onChange={(e) => setPrizeRank(e.target.value)}
                        placeholder="Rank"
                        className="h-10 rounded-xl border border-[#D1D5DB] px-3 text-sm font-mono"
                      />
                      <input
                        required
                        value={prizeTitle}
                        onChange={(e) => setPrizeTitle(e.target.value)}
                        placeholder="Cash or any item (e.g. Engine Oil 1L, Helmet, ₹500)"
                        className="sm:col-span-2 h-10 rounded-xl border border-[#D1D5DB] px-3 text-sm"
                      />
                      <div className="flex gap-2">
                        <input
                          type="number"
                          min="0"
                          value={prizeValue}
                          onChange={(e) => setPrizeValue(e.target.value)}
                          placeholder="₹ (optional)"
                          className="flex-1 h-10 rounded-xl border border-[#D1D5DB] px-3 text-sm font-mono"
                        />
                        <button
                          type="submit"
                          disabled={busy}
                          className="h-10 px-3 rounded-xl bg-[#C2410C] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          Add
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            );
          })()}

          {stats && tab === "settings" && (
            <div className="space-y-4">
              {/* Settings Form */}
              <form
                onSubmit={handleSaveSettings}
                className="rounded-2xl border border-[#D1D5DB] bg-white p-5 space-y-4"
              >
                <h2 className="text-sm font-bold">Campaign &amp; Coupon Rules</h2>
                <div className="grid sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-3">
                    <label className="text-xs font-semibold text-[#4B5563]">Campaign Name</label>
                    <input
                      value={settingsForm.name}
                      onChange={(e) => setSettingsForm({ ...settingsForm, name: e.target.value })}
                      className="mt-1 w-full h-10 rounded-xl border border-[#D1D5DB] px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#4B5563]">Petrol ₹ / Coupon</label>
                    <input
                      type="number"
                      value={settingsForm.petrol_per_coupon}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, petrol_per_coupon: e.target.value })
                      }
                      className="mt-1 w-full h-10 rounded-xl border border-[#D1D5DB] px-3 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#4B5563]">Diesel ₹ / Coupon</label>
                    <input
                      type="number"
                      value={settingsForm.diesel_per_coupon}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, diesel_per_coupon: e.target.value })
                      }
                      className="mt-1 w-full h-10 rounded-xl border border-[#D1D5DB] px-3 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#4B5563]">
                      Max Fills / Phone / Day (0 = off)
                    </label>
                    <input
                      type="number"
                      value={settingsForm.daily_fill_cap_per_phone}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          daily_fill_cap_per_phone: e.target.value,
                        })
                      }
                      className="mt-1 w-full h-10 rounded-xl border border-[#D1D5DB] px-3 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#4B5563]">Petrol Rate (₹/L)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={settingsForm.petrol_rate_per_litre}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, petrol_rate_per_litre: e.target.value })
                      }
                      className="mt-1 w-full h-10 rounded-xl border border-[#D1D5DB] px-3 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#4B5563]">Diesel Rate (₹/L)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={settingsForm.diesel_rate_per_litre}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, diesel_rate_per_litre: e.target.value })
                      }
                      className="mt-1 w-full h-10 rounded-xl border border-[#D1D5DB] px-3 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#4B5563]">Entry Cutoff Time</label>
                    <input
                      type="datetime-local"
                      value={settingsForm.entry_cutoff_at}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, entry_cutoff_at: e.target.value })
                      }
                      className="mt-1 w-full h-10 rounded-xl border border-[#D1D5DB] px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#4B5563]">Live Draw Time</label>
                    <input
                      type="datetime-local"
                      value={settingsForm.draw_at}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, draw_at: e.target.value })
                      }
                      className="mt-1 w-full h-10 rounded-xl border border-[#D1D5DB] px-3 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-xs font-semibold text-[#4B5563]">
                      WhatsApp Channel URL (Optional)
                    </label>
                    <input
                      value={settingsForm.whatsapp_channel_url}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, whatsapp_channel_url: e.target.value })
                      }
                      placeholder="https://whatsapp.com/channel/..."
                      className="mt-1 w-full h-10 rounded-xl border border-[#D1D5DB] px-3 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="text-xs font-semibold text-[#4B5563]">
                      Extra Rules / Hindi Note (Optional)
                    </label>
                    <textarea
                      rows={3}
                      value={settingsForm.rules_text}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, rules_text: e.target.value })
                      }
                      className="mt-1 w-full rounded-xl border border-[#D1D5DB] p-3 text-sm"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busy || stats.campaign.status === "review" || stats.campaign.status === "completed"}
                  className="h-10 px-5 rounded-xl bg-[#0F2744] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  Save Settings
                </button>
              </form>

              {/* Excluded Staff Numbers */}
              <div className="rounded-2xl border border-[#D1D5DB] bg-white p-5 space-y-3">
                <h2 className="text-sm font-bold">Excluded Phones (Staff &amp; Family)</h2>
                <form onSubmit={handleAddExclusion} className="flex flex-wrap gap-2">
                  <input
                    required
                    value={exclPhone}
                    onChange={(e) => setExclPhone(e.target.value)}
                    placeholder="10-digit phone"
                    className="h-10 flex-1 min-w-[160px] rounded-xl border border-[#D1D5DB] px-3 text-sm font-mono"
                  />
                  <input
                    value={exclLabel}
                    onChange={(e) => setExclLabel(e.target.value)}
                    placeholder="Label (e.g. Staff - Raju)"
                    className="h-10 flex-1 min-w-[160px] rounded-xl border border-[#D1D5DB] px-3 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="h-10 px-4 rounded-xl bg-[#0F2744] text-white text-xs font-bold cursor-pointer"
                  >
                    Exclude
                  </button>
                </form>
                <div className="divide-y divide-[#F3F4F6] text-xs">
                  {stats.exclusions.map((x) => (
                    <div key={x.uuid} className="py-2 flex items-center justify-between">
                      <span className="font-mono">
                        {x.phone} {x.label ? `· ${x.label}` : ""}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteExcludedPhone(x.uuid);
                          await refreshCurrent();
                        }}
                        className="text-red-600 p-1 cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {showQrModal && stats && (
        <LuckyDrawQrModal
          campaign={stats.campaign}
          prizes={stats.prizes}
          defaultUrl={publicUrl}
          onClose={() => setShowQrModal(false)}
        />
      )}

      {presetModal && (
        <PrizePresetModal
          title={
            presetModal.mode === "edit"
              ? "Edit Prize Preset"
              : presetModal.mode === "save-current"
                ? "Save Current Prizes as Preset"
                : "Create New Prize Preset"
          }
          initialName={presetModal.initialName}
          initialTiers={presetModal.initialTiers}
          canApplyNow={
            Boolean(stats) &&
            stats?.campaign.status !== "review" &&
            stats?.campaign.status !== "completed" &&
            presetModal.mode !== "save-current"
          }
          onSave={handleSavePresetModal}
          onClose={() => setPresetModal(null)}
        />
      )}
    </div>
  );
}
