import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  Ban,
  Copy,
  ExternalLink,
  Gift,
  Lock,
  Plus,
  QrCode,
  RefreshCw,
  Trash2,
  Trophy,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  addCampaignPrize,
  addExcludedPhone,
  createCampaign,
  deleteCampaignPrize,
  deleteExcludedPhone,
  downloadAllCustomersCsv,
  fetchCampaigns,
  fetchCampaignStats,
  freezeCampaign,
  runCampaignDraw,
  updateCampaign,
  updateWinnerClaim,
  voidDrawEntry,
  type CampaignStats,
  type DrawCampaign,
} from "./luckyDrawApi";
import LuckyDrawQrModal from "./LuckyDrawQrModal";

type TabKey = "overview" | "entries" | "settings";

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
    try {
      const list = await fetchCampaigns();
      setCampaigns(list);
      const nextUuid = pickUuid || selectedUuid || list[0]?.uuid || "";
      setSelectedUuid(nextUuid);
      if (nextUuid) {
        const s = await fetchCampaignStats(nextUuid);
        setStats(s);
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
      toast.error(err?.response?.data?.detail || "Failed to load lucky draw data.");
    } finally {
      setLoading(false);
    }
  }, [selectedUuid]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  async function refreshCurrent() {
    if (!selectedUuid) return;
    setBusy(true);
    try {
      const s = await fetchCampaignStats(selectedUuid);
      setStats(s);
      toast.success("Stats refreshed.");
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not refresh stats.");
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
      toast.success("Campaign created!");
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
        `Run the LIVE lucky draw now for "${stats.campaign.name}"?\n\nThis picks 1 winner per prize (max 1 prize per phone) and LOCKS the result permanently.`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await runCampaignDraw(stats.campaign.uuid);
      toast.success("Lucky draw completed! Winners are now live on the public page.");
      await refreshCurrent();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not run draw.");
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
          <button
            type="submit"
            disabled={busy}
            className="sm:col-span-2 h-10 rounded-xl bg-[#0F2744] text-white text-sm font-bold cursor-pointer disabled:opacity-50"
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
                  setSelectedUuid(id);
                  loadList(id);
                }}
                className="h-10 rounded-xl border border-[#D1D5DB] bg-white px-3 text-sm font-semibold"
              >
                {campaigns.map((c) => (
                  <option key={c.uuid} value={c.uuid}>
                    {c.name} ({c.status})
                  </option>
                ))}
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
            </div>

            <div className="inline-flex rounded-xl bg-white border border-[#D1D5DB] p-1">
              {(["overview", "entries", "settings"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold capitalize cursor-pointer ${
                    tab === k ? "bg-[#0F2744] text-white" : "text-[#4B5563] hover:text-[#111827]"
                  }`}
                >
                  {k === "settings" ? "Settings & Prizes" : k}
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
                        ? "Play Live Reveal Stage"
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
                    {stats.campaign.status !== "completed" && (
                      <button
                        type="button"
                        onClick={handleRunDraw}
                        disabled={busy || stats.prizes.length === 0 || stats.summary.total_coupons === 0}
                        className="h-10 px-5 rounded-xl bg-[#C2410C] hover:bg-[#9A3412] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        Start Live Draw
                      </button>
                    )}
                  </div>
                </div>
              </div>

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
                          <th className="py-2 pr-3">Claim Status</th>
                          <th className="py-2">Contact</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F3F4F6]">
                        {stats.winners.map((w) => (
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
                                </span>
                              )}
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
                            </td>
                          </tr>
                        ))}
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
            </div>
          )}

          {stats && tab === "entries" && (
            <div className="rounded-2xl border border-[#D1D5DB] bg-white p-4 overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-[#4B5563] uppercase border-b border-[#E5E7EB]">
                  <tr>
                    <th className="py-2 pr-3">Phone / Name</th>
                    <th className="py-2 pr-3">Fuel</th>
                    <th className="py-2 pr-3">Amount</th>
                    <th className="py-2 pr-3">Coupons</th>
                    <th className="py-2 pr-3">Date &amp; Time (IST)</th>
                    <th className="py-2 pr-3">Added By</th>
                    <th className="py-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3F4F6]">
                  {stats.entries.map((e) => (
                    <tr key={e.uuid} className={e.voided ? "opacity-50 line-through" : ""}>
                      <td className="py-2 pr-3 font-mono">
                        {e.phone}
                        {e.name && <span className="block font-sans text-[#4B5563]">{e.name}</span>}
                      </td>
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
            </div>
          )}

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
                  disabled={busy || stats.campaign.status === "completed"}
                  className="h-10 px-5 rounded-xl bg-[#0F2744] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  Save Settings
                </button>
              </form>

              {/* Prizes */}
              <div className="rounded-2xl border border-[#D1D5DB] bg-white p-5 space-y-3">
                <h2 className="text-sm font-bold">Prizes (Keep ≤ ₹10,000 to avoid 30% Sec 194B TDS)</h2>
                <form onSubmit={handleAddPrize} className="grid sm:grid-cols-4 gap-2">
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
                    placeholder="Prize title (e.g. Smart TV)"
                    className="sm:col-span-2 h-10 rounded-xl border border-[#D1D5DB] px-3 text-sm"
                  />
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min="0"
                      value={prizeValue}
                      onChange={(e) => setPrizeValue(e.target.value)}
                      placeholder="Value ₹"
                      className="flex-1 h-10 rounded-xl border border-[#D1D5DB] px-3 text-sm font-mono"
                    />
                    <button
                      type="submit"
                      disabled={busy || stats.campaign.status === "completed"}
                      className="h-10 px-3 rounded-xl bg-[#C2410C] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      Add
                    </button>
                  </div>
                </form>
                <div className="divide-y divide-[#F3F4F6] text-xs">
                  {stats.prizes.map((p) => (
                    <div key={p.uuid} className="py-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-bold">
                          #{p.rank} {p.title}
                        </span>
                        <span className="font-mono text-[#4B5563]">₹{p.value.toLocaleString("en-IN")}</span>
                        {p.tds_warning && (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-100 text-amber-900 px-1.5 py-0.5 text-[10px] font-bold">
                            <AlertTriangle size={10} /> TDS 30%
                          </span>
                        )}
                      </div>
                      {stats.campaign.status !== "completed" && (
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteCampaignPrize(p.uuid);
                            await refreshCurrent();
                          }}
                          className="text-red-600 p-1 cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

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
    </div>
  );
}
