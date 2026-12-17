import { useEffect, useMemo, useState } from "react";
import { Camera, CheckCircle2, PhoneCall, ShieldCheck, Truck, XCircle } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BigButton } from "@/components/common/BigButton";
import { StatusBanner } from "@/components/common/StatusBanner";
import BankAccountSelect from "@/components/common/BankAccountSelect";
import UpiAccountSelect from "@/components/common/UpiAccountSelect";
import { getTodayDateString } from "@/lib/utils";
import type { FuelTank, PurchaseIndent } from "../types";
import { evaluateDensityDiff } from "../utils/tankHelpers";

export interface TankerChecklistSubmitPayload {
  tankUuid: string;
  deliveryDate: string;
  quantityLiters: number;
  invoiceNumber: string;
  supplierName: string;
  procurementRate?: number;
  totalInvoiceAmount?: number;
  observedDensity15c?: number;
  dipBeforeLiters?: number;
  dipAfterLiters?: number;
  paymentMode: "CREDIT" | "BANK" | "UPI" | "CARD" | "CASH";
  bankAccountUuid?: string;
  ignoreCapacity: boolean;
  remarks: string;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tanks: FuelTank[];
  initialTankUuid?: string;
  indent?: PurchaseIndent | null;
  loading?: boolean;
  onSubmit: (payload: TankerChecklistSubmitPayload) => void | Promise<void>;
}

type CheckState = "PENDING" | "PASS" | "FAIL";

function CheckRow({
  label,
  hint,
  value,
  onChange,
  photoName,
  onPhotoPick,
}: {
  label: string;
  hint?: string;
  value: CheckState;
  onChange: (next: CheckState) => void;
  photoName?: string;
  onPhotoPick?: (fileName: string) => void;
}) {
  return (
    <div
      className={`rounded-[12px] border p-3 space-y-2 ${
        value === "FAIL"
          ? "border-[#B91C1C]/45 bg-[#FEE2E2]/55"
          : value === "PASS"
            ? "border-[#15803D]/35 bg-[#DCFCE7]/40"
            : "border-[#D1D5DB] bg-white"
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-bold text-[#111827]">{label}</p>
          {hint && <p className="text-xs text-[#4B5563] mt-0.5">{hint}</p>}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onChange(value === "PASS" ? "PENDING" : "PASS")}
            className={`min-h-[42px] px-3 rounded-[10px] border text-xs font-bold flex items-center gap-1 cursor-pointer ${
              value === "PASS"
                ? "bg-[#15803D] text-white border-[#15803D]"
                : "bg-white text-[#111827] border-[#D1D5DB] hover:bg-[#DCFCE7]"
            }`}
          >
            <CheckCircle2 size={14} /> Theek
          </button>
          <button
            type="button"
            onClick={() => onChange(value === "FAIL" ? "PENDING" : "FAIL")}
            className={`min-h-[42px] px-3 rounded-[10px] border text-xs font-bold flex items-center gap-1 cursor-pointer ${
              value === "FAIL"
                ? "bg-[#B91C1C] text-white border-[#B91C1C]"
                : "bg-white text-[#B91C1C] border-[#D1D5DB] hover:bg-[#FEE2E2]"
            }`}
          >
            <XCircle size={14} /> Problem
          </button>
          {onPhotoPick && (
            <label
              className="min-h-[42px] px-2.5 rounded-[10px] border border-[#D1D5DB] bg-white text-xs font-semibold text-[#4B5563] hover:bg-[#FFF7ED] flex items-center gap-1 cursor-pointer"
              title="Photo lagayein"
            >
              <Camera size={14} />
              <span className="hidden sm:inline">{photoName ? "✓" : "Photo"}</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onPhotoPick(file.name);
                }}
              />
            </label>
          )}
        </div>
      </div>
    </div>
  );
}

export default function TankerChecklistModal({
  open,
  onOpenChange,
  tanks,
  initialTankUuid,
  indent,
  loading = false,
  onSubmit,
}: Props) {
  const isIndentMode = Boolean(indent);

  // Delivery / Stock inputs
  const [tankUuid, setTankUuid] = useState("");
  const [deliveryDate, setDeliveryDate] = useState(getTodayDateString());
  const [quantityLiters, setQuantityLiters] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [procurementRate, setProcurementRate] = useState("");
  const [totalInvoiceAmount, setTotalInvoiceAmount] = useState("");
  const [dipBefore, setDipBefore] = useState("");
  const [dipAfter, setDipAfter] = useState("");
  const [paymentMode, setPaymentMode] = useState<"CREDIT" | "BANK" | "UPI" | "CARD" | "CASH">("CREDIT");
  const [bankUuid, setBankUuid] = useState("");
  const [upiUuid, setUpiUuid] = useState("");
  const [ignoreCapacity, setIgnoreCapacity] = useState(false);

  // MDG 2024 Guided Safety & Quality Checklist
  const [sealMatch, setSealMatch] = useState<CheckState>("PENDING");
  const [safetyReady, setSafetyReady] = useState<CheckState>("PENDING");
  const [salesStopped, setSalesStopped] = useState<CheckState>("PENDING");
  const [waterClear, setWaterClear] = useState<CheckState>("PENDING");
  const [retentionSamples, setRetentionSamples] = useState(false);
  const [driverDealerSigned, setDriverDealerSigned] = useState(false);
  const [post50LReminder, setPost50LReminder] = useState(false);
  const [invoiceDensity, setInvoiceDensity] = useState("");
  const [observedDensity, setObservedDensity] = useState("");
  const [shortageLiters, setShortageLiters] = useState("");
  const [sealPhotoName, setSealPhotoName] = useState("");
  const [waterPhotoName, setWaterPhotoName] = useState("");
  const [customRemarks, setCustomRemarks] = useState("");

  useEffect(() => {
    if (!open) return;
    const matchedTank =
      (initialTankUuid && tanks.find((t) => t.uuid === initialTankUuid)) ||
      (indent && tanks.find((t) => t.fuel_type === indent.fuel_type)) ||
      tanks[0];
    setTankUuid(matchedTank?.uuid ?? "");
    setDeliveryDate(getTodayDateString());
    setQuantityLiters(indent ? String(indent.ordered_liters) : "");
    setInvoiceNumber(indent ? indent.invoice_number || indent.indent_number : "");
    setSupplierName(indent ? `${indent.omc_company} (${indent.terminal_name})` : "");
    setProcurementRate(
      indent?.procurement_cost_per_liter ? String(indent.procurement_cost_per_liter) : ""
    );
    setTotalInvoiceAmount(
      indent?.total_invoice_amount ? String(indent.total_invoice_amount) : ""
    );
    setDipBefore("");
    setDipAfter("");
    setPaymentMode("CREDIT");
    setBankUuid("");
    setUpiUuid("");
    setIgnoreCapacity(false);

    // Reset MDG checklist cleanly on open
    setSealMatch("PENDING");
    setSafetyReady("PENDING");
    setSalesStopped("PENDING");
    setWaterClear("PENDING");
    setRetentionSamples(false);
    setDriverDealerSigned(false);
    setPost50LReminder(false);
    setInvoiceDensity("");
    setObservedDensity(indent?.density_at_15c ? String(indent.density_at_15c) : "");
    setShortageLiters("");
    setSealPhotoName("");
    setWaterPhotoName("");
    setCustomRemarks("");
  }, [open, initialTankUuid, indent, tanks]);

  const densityStatus = useMemo(() => {
    const invD = invoiceDensity.trim() ? Number(invoiceDensity) : null;
    const obsD = observedDensity.trim() ? Number(observedDensity) : null;
    return evaluateDensityDiff(invD, obsD);
  }, [invoiceDensity, observedDensity]);

  const anyFailedCheck =
    sealMatch === "FAIL" ||
    safetyReady === "FAIL" ||
    salesStopped === "FAIL" ||
    waterClear === "FAIL" ||
    !densityStatus.withinLimit;

  const mandatoryPending =
    sealMatch !== "PASS" ||
    safetyReady !== "PASS" ||
    salesStopped !== "PASS" ||
    waterClear !== "PASS";

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (anyFailedCheck || mandatoryPending) return;
    const qty = Number(quantityLiters || 0);
    if (!tankUuid || qty <= 0) return;

    const parts: string[] = [
      "[MDG Checklist: Seals/Docs OK, 10m Settling/Earthing OK, Tank Sales Stopped, Water Clear",
    ];
    if (densityStatus.diff !== null) {
      parts.push(`Density@15C diff ${densityStatus.diff >= 0 ? "+" : ""}${densityStatus.diff} kg/m³`);
    }
    if (Number(shortageLiters || 0) > 0) {
      parts.push(`Shortage ${Number(shortageLiters)} L noted`);
    }
    if (retentionSamples) parts.push("2 retention samples kept");
    if (driverDealerSigned) parts.push("Driver+Dealer signed");
    if (post50LReminder) parts.push("50L post-unload density check queued");
    const checklistNote = `${parts.join(" | ")}]`;

    onSubmit({
      tankUuid,
      deliveryDate,
      quantityLiters: qty,
      invoiceNumber: invoiceNumber.trim(),
      supplierName: supplierName.trim(),
      procurementRate: procurementRate.trim() ? Number(procurementRate) : undefined,
      totalInvoiceAmount: totalInvoiceAmount.trim() ? Number(totalInvoiceAmount) : undefined,
      observedDensity15c: observedDensity.trim() ? Number(observedDensity) : undefined,
      dipBeforeLiters: dipBefore.trim() ? Number(dipBefore) : undefined,
      dipAfterLiters: dipAfter.trim() ? Number(dipAfter) : undefined,
      paymentMode,
      bankAccountUuid:
        (paymentMode === "BANK" || paymentMode === "UPI" || paymentMode === "CARD") && bankUuid
          ? bankUuid
          : undefined,
      ignoreCapacity,
      remarks: customRemarks.trim() ? `${customRemarks.trim()} ${checklistNote}` : checklistNote,
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-white border border-[#D1D5DB] rounded-[16px] sm:max-w-[660px] max-h-[92vh] overflow-y-auto p-5">
        <DialogHeader>
          <DialogTitle className="text-[20px] font-bold text-[#111827] flex items-center gap-2">
            <Truck size={20} className="text-[#C2410C]" />
            Gaadi Aayi — Tanker Unload Checklist
          </DialogTitle>
          <DialogDescription className="text-sm text-[#4B5563]">
            MDG 2024 steps poore karke hi tank mein tel utarein. Koi step fail ho toh unloading rok kar call karein.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {anyFailedCheck && (
            <div className="space-y-2">
              <StatusBanner
                tone="problem"
                title="Unloading rokein! Check fail hua hai."
                description={
                  !densityStatus.withinLimit
                    ? `Density farak (${densityStatus.diff} kg/m³) ±3 kg/m³ limit se zyada hai. Unload mat karein — Malik aur OMC Sales Officer ko call karein.`
                    : "Safety ya quality check fail mark hai. Samasya theek hone ya Sales Officer ki approval ke bina unload mat karein."
                }
              />
              <div className="rounded-[12px] border border-[#B91C1C]/35 bg-[#FEE2E2]/50 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-[#B91C1C]">
                <PhoneCall size={15} />
                Call Escalation: Pump Malik (Owner) aur OMC Sales Officer se turant sampark karein.
              </div>
            </div>
          )}

          {/* Step-by-Step MDG 2024 Pre-Unload Checklist */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-bold text-[#111827] flex items-center gap-1.5">
              <ShieldCheck size={16} className="text-[#C2410C]" />
              1. Tanker & Safety Checks (Sabhi 4 "Theek" zaroori hain)
            </h3>

            <CheckRow
              label="1. Tanker number, seals, compartments & invoice quantity match"
              hint="Gaadi number, lock seal aur bill ki quantity milayein"
              value={sealMatch}
              onChange={setSealMatch}
              photoName={sealPhotoName}
              onPhotoPick={setSealPhotoName}
            />
            <CheckRow
              label="2. Level ground, 10 min settling, earthing & fire extinguisher"
              hint="Gaadi seedhi khadi ho, 10 minute settle hone dein, earthing wire lagayein"
              value={safetyReady}
              onChange={setSafetyReady}
            />
            <CheckRow
              label="3. Us tank ke sabhi nozzles par sales band ki"
              hint="Unloading ke waqt iss tank se bikri band rakhein"
              value={salesStopped}
              onChange={setSalesStopped}
            />
            <CheckRow
              label="4. Compartment dips & water-paste check clear"
              hint="Paani aur kam tel check karein (water paste pink nahi hona chahiye)"
              value={waterClear}
              onChange={setWaterClear}
              photoName={waterPhotoName}
              onPhotoPick={setWaterPhotoName}
            />
          </div>

          {/* 5. Density @ 15°C (+/- 3 kg/m3) & Shortage / Retention Samples */}
          <div className="rounded-[12px] border border-[#D1D5DB] bg-[#F5F6F8] p-3.5 space-y-3">
            <p className="text-sm font-bold text-[#111827]">
              5. Density @ 15°C Check (±3 kg/m³ limit) & Shortage Sign
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="text-xs font-semibold text-[#4B5563] block mb-1">
                  Invoice Density (kg/m³)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={invoiceDensity}
                  onChange={(e) => setInvoiceDensity(e.target.value)}
                  placeholder="e.g. 830.0"
                  className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[#4B5563] block mb-1">
                  Observed Density (kg/m³)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={observedDensity}
                  onChange={(e) => setObservedDensity(e.target.value)}
                  placeholder="e.g. 831.2"
                  className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[#4B5563] block mb-1">
                  Shortage Noted (L)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={shortageLiters}
                  onChange={(e) => setShortageLiters(e.target.value)}
                  placeholder="0"
                  className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm font-bold tabular-nums"
                />
              </div>
            </div>

            {densityStatus.diff !== null && (
              <StatusBanner
                tone={densityStatus.withinLimit ? "good" : "problem"}
                title={
                  densityStatus.withinLimit
                    ? `Density farak ${densityStatus.diff >= 0 ? "+" : ""}${densityStatus.diff} kg/m³ — ±3 limit ke andar hai.`
                    : `Density farak ${densityStatus.diff >= 0 ? "+" : ""}${densityStatus.diff} kg/m³ — ±3 kg/m³ se zyada!`
                }
              />
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-xs text-[#111827]">
              <label className="flex items-center gap-2 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={driverDealerSigned}
                  onChange={(e) => setDriverDealerSigned(e.target.checked)}
                />
                Shortage par Driver & Dealer sign
              </label>
              <label className="flex items-center gap-2 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={retentionSamples}
                  onChange={(e) => setRetentionSamples(e.target.checked)}
                />
                Retention sample (last 2 loads) rakha
              </label>
              <label className="flex items-center gap-2 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={post50LReminder}
                  onChange={(e) => setPost50LReminder(e.target.checked)}
                />
                50 L bikri ke baad nayi density leni hai
              </label>
            </div>
          </div>

          {/* Stock, Dip & Payment Details */}
          <div className="space-y-3 border-t border-[#D1D5DB] pt-3">
            <h3 className="text-sm font-bold text-[#111827]">
              2. Tank, Quantity (L) & Bill Details
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-[#4B5563] block mb-1">Tank chunein</label>
                <select
                  value={tankUuid}
                  onChange={(e) => setTankUuid(e.target.value)}
                  className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm font-semibold"
                  required
                >
                  {tanks.map((t) => (
                    <option key={t.uuid} value={t.uuid}>
                      {t.name} ({t.fuel_type}) — {Number(t.current_stock_liters ?? 0).toLocaleString("en-IN")} / {Number(t.capacity_liters ?? 0).toLocaleString("en-IN")} L
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-[#4B5563] block mb-1">Delivery Date</label>
                <input
                  type="date"
                  value={deliveryDate}
                  onChange={(e) => setDeliveryDate(e.target.value)}
                  className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-semibold text-[#4B5563] block mb-1">Quantity (Liters)</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  readOnly={isIndentMode}
                  value={quantityLiters}
                  onChange={(e) => setQuantityLiters(e.target.value)}
                  placeholder="e.g. 12000"
                  className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[#4B5563] block mb-1">Invoice / DC #</label>
                <input
                  type="text"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  placeholder="INV-2026-001"
                  className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm font-mono"
                />
              </div>
              {isIndentMode ? (
                <div>
                  <label className="text-xs font-semibold text-[#4B5563] block mb-1">Total Bill (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={totalInvoiceAmount}
                    onChange={(e) => setTotalInvoiceAmount(e.target.value)}
                    placeholder="Optional"
                    className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm tabular-nums"
                  />
                </div>
              ) : (
                <div>
                  <label className="text-xs font-semibold text-[#4B5563] block mb-1">Rate (₹/L)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={procurementRate}
                    onChange={(e) => setProcurementRate(e.target.value)}
                    placeholder="Optional"
                    className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm tabular-nums"
                  />
                </div>
              )}
            </div>

            {!isIndentMode && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#4B5563] block mb-1">Supplier</label>
                  <input
                    type="text"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder="e.g. BPCL / IOCL Depot"
                    className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#4B5563] block mb-1">Dip Before Unload (L)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={dipBefore}
                    onChange={(e) => setDipBefore(e.target.value)}
                    placeholder="Optional"
                    className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#4B5563] block mb-1">Dip After Unload (L)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={dipAfter}
                    onChange={(e) => setDipAfter(e.target.value)}
                    placeholder="Optional"
                    className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm tabular-nums"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-[#4B5563] block mb-1">Payment Mode</label>
                <select
                  value={paymentMode}
                  onChange={(e) => {
                    const mode = e.target.value as "CREDIT" | "BANK" | "UPI" | "CARD" | "CASH";
                    setPaymentMode(mode);
                    if (mode === "CREDIT" || mode === "CASH") setBankUuid("");
                  }}
                  className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm"
                >
                  <option value="CREDIT">Credit (Pay Later)</option>
                  <option value="BANK">Bank Transfer</option>
                  <option value="UPI">UPI</option>
                  <option value="CARD">Card</option>
                  <option value="CASH">Cash</option>
                </select>
              </div>
              {paymentMode === "UPI" && (
                <UpiAccountSelect
                  value={upiUuid}
                  onChange={(u, linked) => {
                    setUpiUuid(u);
                    if (linked) setBankUuid(linked);
                  }}
                />
              )}
              {(paymentMode === "BANK" || paymentMode === "UPI" || paymentMode === "CARD") && (
                <BankAccountSelect
                  value={bankUuid}
                  onChange={(id) => setBankUuid(id)}
                  label="Deduct From Bank Account"
                />
              )}
            </div>

            {!isIndentMode && (
              <label className="flex items-center gap-2 text-xs text-[#4B5563] cursor-pointer">
                <input
                  type="checkbox"
                  checked={ignoreCapacity}
                  onChange={(e) => setIgnoreCapacity(e.target.checked)}
                />
                Fill beyond capacity (override capacity check)
              </label>
            )}

            <div>
              <label className="text-xs font-semibold text-[#4B5563] block mb-1">Remarks (optional)</label>
              <input
                type="text"
                value={customRemarks}
                onChange={(e) => setCustomRemarks(e.target.value)}
                placeholder="Koi aur baat ho toh likhein..."
                className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row gap-2 pt-2 border-t border-[#D1D5DB]">
            <BigButton
              variant="secondary"
              size="md"
              onClick={() => onOpenChange(false)}
              className="sm:flex-1"
            >
              Wapas jayein
            </BigButton>
            <BigButton
              type="submit"
              variant="primary"
              size="md"
              loading={loading}
              disabled={anyFailedCheck || mandatoryPending}
              className="sm:flex-1"
            >
              {anyFailedCheck
                ? "Check Fail — Unload Roka Gaya"
                : mandatoryPending
                  ? "Pehle 4 Checks 'Theek' Karein"
                  : "Unload Confirm & Stock Jodein"}
            </BigButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
