import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Fuel,
  LayoutDashboard,
  LogOut,
  Search,
  Ticket,
} from "lucide-react";
import {
  getCurrentUser,
  isAuthenticated,
  logout,
} from "@/features/auth/services/authService";
import {
  createDrawEntry,
  fetchActiveCampaignStaff,
  fetchCustomerSuggestions,
  fetchRecentEntries,
  staffLookupPhone,
  type CustomerSuggestion,
  type DrawCampaign,
  type DrawEntryRow,
} from "./luckyDrawApi";

export default function DrawEntryPage() {
  const navigate = useNavigate();
  const authed = isAuthenticated();
  const user = getCurrentUser();
  const isAdminOrManager = user?.role === "ADMIN" || user?.role === "MANAGER";

  const [campaign, setCampaign] = useState<DrawCampaign | null>(null);
  const [loading, setLoading] = useState(true);
  const [recent, setRecent] = useState<DrawEntryRow[]>([]);

  // Form state
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [vehicleNo, setVehicleNo] = useState("");
  const [fuelType, setFuelType] = useState<"PETROL" | "DIESEL">("PETROL");
  const [inputMode, setInputMode] = useState<"amount" | "litres">("amount");
  const [amount, setAmount] = useState("");
  const [litres, setLitres] = useState("");
  const [rate, setRate] = useState("");

  // Autocomplete dropdown of previously entered Name/Phone
  const [suggestions, setSuggestions] = useState<CustomerSuggestion[]>([]);
  const [showSuggest, setShowSuggest] = useState(false);
  const suggestTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Submit feedback
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState<{
    coupons: number;
    range: string;
    total: number;
    phone: string;
  } | null>(null);

  // Quick check for keypad-phone villagers
  const [checkPhone, setCheckPhone] = useState("");
  const [checkResult, setCheckResult] = useState<{
    phone: string;
    name: string | null;
    total_coupons: number;
    ranges: string[];
  } | null>(null);
  const [checkErr, setCheckErr] = useState("");

  const loadData = useCallback(async () => {
    try {
      const c = await fetchActiveCampaignStaff();
      setCampaign(c);
      if (c) {
        setRate(String(c.petrol_rate_per_litre));
        const rows = await fetchRecentEntries(c.uuid);
        setRecent(rows);
      }
    } catch {
      // handled gracefully
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authed) return;
    loadData();
  }, [authed, loadData]);

  // Keep default rate synced when switching fuel type
  useEffect(() => {
    if (!campaign) return;
    setRate(
      String(fuelType === "PETROL" ? campaign.petrol_rate_per_litre : campaign.diesel_rate_per_litre)
    );
  }, [fuelType, campaign]);

  // Debounced autocomplete fetch
  useEffect(() => {
    if (!campaign || !showSuggest) return;
    const q = phone.trim() || name.trim();
    if (suggestTimer.current) clearTimeout(suggestTimer.current);
    suggestTimer.current = setTimeout(async () => {
      try {
        const list = await fetchCustomerSuggestions(q, campaign.uuid);
        setSuggestions(list);
      } catch {
        // ignore
      }
    }, 180);
    return () => {
      if (suggestTimer.current) clearTimeout(suggestTimer.current);
    };
  }, [phone, name, campaign, showSuggest]);

  const computedAmount = useMemo(() => {
    if (inputMode === "amount") return Number(amount) || 0;
    return Math.round(((Number(litres) || 0) * (Number(rate) || 0)) * 100) / 100;
  }, [inputMode, amount, litres, rate]);

  const threshold = campaign
    ? fuelType === "PETROL"
      ? campaign.petrol_per_coupon
      : campaign.diesel_per_coupon
    : 200;

  const previewCoupons = threshold > 0 ? Math.floor(computedAmount / threshold) : 0;

  if (!authed) {
    sessionStorage.setItem("redirect_after_login", "/draw-entry");
    return <Navigate to="/login" replace />;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!campaign) return;
    setError("");
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const payload =
        inputMode === "amount"
          ? {
              phone,
              name: name.trim() || undefined,
              vehicle_no: vehicleNo.trim().toUpperCase() || undefined,
              fuel_type: fuelType,
              amount: Number(amount),
              campaign_uuid: campaign.uuid,
            }
          : {
              phone,
              name: name.trim() || undefined,
              vehicle_no: vehicleNo.trim().toUpperCase() || undefined,
              fuel_type: fuelType,
              litres: Number(litres),
              rate_per_litre: Number(rate),
              campaign_uuid: campaign.uuid,
            };

      const res = await createDrawEntry(payload);
      setSuccessMsg({
        coupons: res.coupon_count,
        range: res.coupon_range,
        total: res.total_coupons_for_phone,
        phone: res.phone,
      });
      setPhone("");
      setName("");
      setVehicleNo("");
      setAmount("");
      setLitres("");
      setShowSuggest(false);
      const rows = await fetchRecentEntries(campaign.uuid);
      setRecent(rows);
    } catch (err: any) {
      setError(err?.response?.data?.detail || "Failed to save entry.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleQuickCheck(e: React.FormEvent) {
    e.preventDefault();
    setCheckErr("");
    setCheckResult(null);
    try {
      const res = await staffLookupPhone(checkPhone, campaign?.uuid);
      setCheckResult(res);
    } catch (err: any) {
      setCheckErr(err?.response?.data?.detail || "Number not found.");
    }
  }

  function handleLogout() {
    logout();
    sessionStorage.setItem("redirect_after_login", "/draw-entry");
    navigate("/login");
  }

  return (
    <div className="min-h-[100dvh] bg-[#F5F6F8] text-[#111827]">
      {/* Standalone clean header (no ERP sidebar clutter) */}
      <header className="sticky top-0 z-20 bg-[#0F2744] text-white px-4 h-14 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Link
            to="/dashboard"
            className="text-[11px] font-semibold bg-white/10 hover:bg-white/20 px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1 shrink-0"
            title="Back to Dashboard"
          >
            <ArrowLeft size={14} /> Back
          </Link>
          <Ticket size={18} className="text-amber-300 shrink-0" />
          <span className="font-bold text-sm truncate">
            {campaign ? campaign.name : "Lucky Draw Entry"}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Link
            to={campaign ? `/public/draw/${campaign.slug}` : "/public/draw"}
            className="text-[11px] font-semibold bg-white/10 hover:bg-white/20 px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1"
          >
            QR Page <ExternalLink size={12} />
          </Link>
          {isAdminOrManager && (
            <Link
              to="/dashboard/lucky-draw"
              className="text-[11px] font-semibold bg-white/10 hover:bg-white/20 px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1"
            >
              <LayoutDashboard size={12} /> Admin
            </Link>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="text-[11px] font-semibold bg-white/10 hover:bg-red-500/80 px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1 cursor-pointer"
            title={`Signed in as ${user?.full_name || user?.username}`}
          >
            <LogOut size={12} />
          </button>
        </div>
      </header>

      <main className="max-w-xl mx-auto p-4 space-y-4 pb-12">
        {loading ? (
          <p className="text-center py-12 text-sm text-[#4B5563]">Loading...</p>
        ) : !campaign ? (
          <div className="rounded-2xl border border-[#D1D5DB] bg-white p-6 text-center space-y-3">
            <Fuel className="h-10 w-10 text-[#C2410C] mx-auto" />
            <h2 className="text-lg font-bold">No active lucky draw</h2>
            <p className="text-sm text-[#4B5563]">
              Ask the owner/manager to create a campaign in Lucky Draw Admin.
            </p>
            {isAdminOrManager && (
              <Link
                to="/dashboard/lucky-draw"
                className="inline-flex h-11 items-center justify-center rounded-xl bg-[#C2410C] px-5 text-sm font-bold text-white"
              >
                Open Lucky Draw Admin
              </Link>
            )}
          </div>
        ) : (
          <>
            {/* Status bar */}
            <div className="flex items-center justify-between text-xs text-[#4B5563] px-1">
              <span>
                Staff: <strong className="text-[#111827]">{user?.full_name || user?.username}</strong>
              </span>
              <span className="font-semibold">
                {campaign.status === "active" ? (
                  <span className="text-emerald-700">● Accepting Entries</span>
                ) : (
                  <span className="text-amber-700">● {campaign.status.toUpperCase()}</span>
                )}
              </span>
            </div>

            {/* Instant Success Banner */}
            {successMsg && (
              <div className="rounded-2xl border-2 border-emerald-400 bg-emerald-50 p-4 flex items-start gap-3">
                <CheckCircle2 className="h-6 w-6 text-emerald-700 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-base font-bold text-emerald-900">
                    +{successMsg.coupons} coupon{successMsg.coupons > 1 ? "s" : ""} added ({successMsg.range})
                  </p>
                  <p className="text-xs font-medium text-emerald-800 mt-0.5">
                    Phone {successMsg.phone} · Total now: <strong>{successMsg.total} coupons</strong>
                  </p>
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                {error}
              </div>
            )}

            {/* Main Entry Form */}
            <form
              onSubmit={handleSubmit}
              className="rounded-2xl border border-[#D1D5DB] bg-white p-5 space-y-4 shadow-xs"
            >
              {/* Phone with autocomplete dropdown */}
              <div className="relative space-y-1">
                <label className="text-xs font-bold uppercase tracking-wider text-[#4B5563]">
                  Mobile Number *
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  required
                  value={phone}
                  onFocus={() => setShowSuggest(true)}
                  onBlur={() => setTimeout(() => setShowSuggest(false), 180)}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    setShowSuggest(true);
                  }}
                  placeholder="98290XXXXX (or type name)"
                  className="w-full h-12 rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] px-4 text-base font-mono outline-none focus:border-[#C2410C] focus:ring-2 focus:ring-[#C2410C]/15"
                />
                {showSuggest && suggestions.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-1 z-30 rounded-xl border border-[#D1D5DB] bg-white shadow-lg max-h-56 overflow-y-auto divide-y divide-[#F3F4F6]">
                    {suggestions.map((s) => (
                      <button
                        key={s.phone}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setPhone(s.phone);
                          if (s.name) setName(s.name);
                          setShowSuggest(false);
                        }}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-[#FFF7ED] flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-mono font-semibold text-[#111827]">{s.phone}</p>
                          {s.name && <p className="text-xs text-[#4B5563] truncate">{s.name}</p>}
                        </div>
                        <span className="text-xs font-semibold text-[#C2410C] shrink-0">
                          {s.total_coupons} cpns
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Optional Name */}
              <div className="space-y-1">
                <label className="text-xs font-bold uppercase tracking-wider text-[#4B5563]">
                  Customer Name (Optional)
                </label>
                <input
                  type="text"
                  value={name}
                  onFocus={() => setShowSuggest(true)}
                  onBlur={() => setTimeout(() => setShowSuggest(false), 180)}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Optional — saves queue time"
                  className="w-full h-11 rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] px-4 text-sm outline-none focus:border-[#C2410C] focus:ring-2 focus:ring-[#C2410C]/15"
                />
              </div>

              {/* Optional Vehicle No. (last 4 digits or full) */}
              <div className="space-y-1">
                <label className="text-xs font-bold uppercase tracking-wider text-[#4B5563]">
                  Vehicle No. / Last 4 Digits (Optional)
                </label>
                <input
                  type="text"
                  maxLength={20}
                  value={vehicleNo}
                  onChange={(e) => setVehicleNo(e.target.value.toUpperCase())}
                  placeholder="e.g. 4521 or RJ14AB4521"
                  className="w-full h-11 rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] px-4 text-sm font-mono uppercase outline-none focus:border-[#C2410C] focus:ring-2 focus:ring-[#C2410C]/15"
                />
              </div>

              {/* Petrol / Diesel Toggle */}
              <div className="grid grid-cols-2 gap-2.5">
                {(["PETROL", "DIESEL"] as const).map((ft) => {
                  const active = fuelType === ft;
                  const ratePer =
                    ft === "PETROL" ? campaign.petrol_per_coupon : campaign.diesel_per_coupon;
                  return (
                    <button
                      key={ft}
                      type="button"
                      onClick={() => setFuelType(ft)}
                      className={`h-14 rounded-xl border-2 font-bold text-sm transition cursor-pointer ${
                        active
                          ? ft === "PETROL"
                            ? "border-[#C2410C] bg-[#FFF7ED] text-[#C2410C]"
                            : "border-[#0F2744] bg-[#EFF6FF] text-[#0F2744]"
                          : "border-[#D1D5DB] bg-white text-[#4B5563]"
                      }`}
                    >
                      <span className="block">{ft}</span>
                      <span className="block text-[11px] font-normal">₹{ratePer}/coupon</span>
                    </button>
                  );
                })}
              </div>

              {/* Direct Amount OR Litres × Rate */}
              <div className="space-y-2">
                <div className="inline-flex rounded-lg bg-[#F3F4F6] p-1">
                  <button
                    type="button"
                    onClick={() => setInputMode("amount")}
                    className={`px-3 py-1.5 text-xs font-bold rounded-md cursor-pointer ${
                      inputMode === "amount" ? "bg-white shadow-xs text-[#111827]" : "text-[#4B5563]"
                    }`}
                  >
                    ₹ Direct Amount
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputMode("litres")}
                    className={`px-3 py-1.5 text-xs font-bold rounded-md cursor-pointer ${
                      inputMode === "litres" ? "bg-white shadow-xs text-[#111827]" : "text-[#4B5563]"
                    }`}
                  >
                    Litres × Rate
                  </button>
                </div>

                {inputMode === "amount" ? (
                  <input
                    type="number"
                    inputMode="decimal"
                    min="1"
                    step="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder={`Enter ₹ amount (min ₹${threshold})`}
                    className="w-full h-12 rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] px-4 text-lg font-mono font-bold outline-none focus:border-[#C2410C] focus:ring-2 focus:ring-[#C2410C]/15"
                  />
                ) : (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] font-semibold text-[#4B5563]">Litres</label>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0.1"
                        step="0.01"
                        required
                        value={litres}
                        onChange={(e) => setLitres(e.target.value)}
                        placeholder="e.g. 12.5"
                        className="w-full h-12 rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] px-3 text-base font-mono font-bold outline-none focus:border-[#C2410C]"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-[#4B5563]">Rate (₹/L)</label>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="1"
                        step="0.01"
                        required
                        value={rate}
                        onChange={(e) => setRate(e.target.value)}
                        className="w-full h-12 rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] px-3 text-base font-mono font-bold outline-none focus:border-[#C2410C]"
                      />
                    </div>
                  </div>
                )}

                {/* Live coupon preview */}
                <div
                  className={`rounded-xl px-3.5 py-2.5 text-sm font-semibold flex items-center justify-between ${
                    computedAmount === 0
                      ? "bg-[#F9FAFB] text-[#4B5563]"
                      : previewCoupons >= 1
                        ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                        : "bg-amber-50 text-amber-800 border border-amber-200"
                  }`}
                >
                  <span>Amount: ₹{computedAmount.toFixed(0)}</span>
                  <span className="font-mono">
                    {computedAmount === 0
                      ? `Min ₹${threshold} for 1 coupon`
                      : previewCoupons >= 1
                        ? `${previewCoupons} coupon${previewCoupons > 1 ? "s" : ""}`
                        : `Not eligible (< ₹${threshold})`}
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || campaign.status !== "active" || previewCoupons < 1}
                className="w-full h-13 rounded-xl bg-[#C2410C] hover:bg-[#9A3412] text-white text-base font-bold transition disabled:opacity-50 cursor-pointer"
              >
                {submitting
                  ? "Saving..."
                  : previewCoupons >= 1
                    ? `Add +${previewCoupons} Coupon${previewCoupons > 1 ? "s" : ""}`
                    : "Add Coupon Entry"}
              </button>
            </form>

            {/* Quick Phone Check (for keypad-phone / elderly villagers) */}
            <section className="rounded-2xl border border-[#D1D5DB] bg-white p-4 space-y-3">
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                <Search size={15} className="text-[#C2410C]" />
                Quick Check (For Keypad Phone Customers)
              </h3>
              <form onSubmit={handleQuickCheck} className="flex gap-2">
                <input
                  type="tel"
                  inputMode="numeric"
                  value={checkPhone}
                  onChange={(e) => setCheckPhone(e.target.value)}
                  placeholder="Enter phone number"
                  className="flex-1 h-11 rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] px-3 text-sm font-mono outline-none focus:border-[#C2410C]"
                />
                <button
                  type="submit"
                  className="h-11 px-4 rounded-xl bg-[#0F2744] text-white text-xs font-bold cursor-pointer"
                >
                  Check
                </button>
              </form>
              {checkErr && <p className="text-xs font-semibold text-red-700">{checkErr}</p>}
              {checkResult && (
                <div className="rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] p-3 text-sm space-y-1">
                  <p className="font-bold">
                    {checkResult.name || checkResult.phone}:{" "}
                    <span className="text-[#C2410C]">{checkResult.total_coupons} coupons</span>
                  </p>
                  {checkResult.ranges.length > 0 && (
                    <p className="text-xs font-mono text-[#4B5563]">
                      {checkResult.ranges.join(", ")}
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* Recent Entries */}
            {recent.length > 0 && (
              <section className="rounded-2xl border border-[#D1D5DB] bg-white p-4 space-y-2.5">
                <h3 className="text-sm font-bold">Recent Entries</h3>
                <div className="divide-y divide-[#F3F4F6]">
                  {recent.slice(0, 10).map((r) => (
                    <div
                      key={r.uuid}
                      className={`py-2 flex items-center justify-between gap-2 text-xs ${
                        r.voided ? "opacity-50 line-through" : ""
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-mono font-semibold text-[#111827] truncate">
                          {r.phone} {r.name ? `· ${r.name}` : ""}
                        </p>
                        <p className="text-[#4B5563]">
                          {r.fuel_type} · ₹{r.amount.toFixed(0)} · {r.coupon_range}
                          {r.vehicle_no ? ` · Veh: ${r.vehicle_no}` : ""}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-md bg-[#FFF7ED] text-[#C2410C] font-bold px-2 py-1">
                        +{r.coupon_count}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
