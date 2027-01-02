import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudOff,
  Hand,
  Moon,
  Plus,
  Printer,
  Trash2,
  Zap,
} from "lucide-react";

import BankAccountSelect from "@/components/common/BankAccountSelect";
import UpiAccountSelect from "@/components/common/UpiAccountSelect";
import { VoiceInputButton } from "@/components/common/VoiceInputButton";
import { BigButton, StatusBanner } from "@/components/common";
import CustomerAutocomplete from "@/features/customers/components/CustomerAutocomplete";
import VehicleAutocomplete from "@/features/vehicles/components/VehicleAutocomplete";
import inventoryService from "@/features/inventory/services/inventoryService";
import { useVoucherSuggestion } from "@/features/vouchers/hooks/useVoucherSuggestion";
import VoucherSuggestionBanner from "@/features/vouchers/components/VoucherSuggestionBanner";
import { invoiceImageUrl } from "@/features/vouchers/utils/invoiceImage";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  evalMathExpression,
  formatVehiclePlate,
  numberToIndianWords,
} from "@/lib/formatters";
import { getTodayDateString } from "@/lib/utils";
import type { FuelType, PaymentMode } from "@/types/voucher";

export interface SlipItemDraft {
  fuel_type: FuelType;
  quantity_liters: string;
  rate_per_liter: string;
  total_amount: string;
}

export interface SlipFormSubmission {
  invoice_number: string;
  invoice_date: string;
  vehicle_number?: string;
  customer_name?: string;
  customer_uuid?: string;
  payment_mode: PaymentMode;
  total_amount: number;
  fuel_type?: FuelType;
  quantity_liters?: number;
  rate_per_liter?: number;
  items: {
    fuel_type: FuelType;
    quantity_liters: number;
    rate_per_liter: number;
    total_amount: number;
  }[];
  bank_account_uuid?: string;
  upi_account_uuid?: string;
  remarks?: string;
  image_path?: string | null;
}

export interface SlipOcrContext {
  ocr: any;
  validation?: { warnings?: string[]; errors?: string[] };
  onOpenImage?: (imageUrl: string | null, invoiceNumber: string) => void;
}

interface SlipEntryFormProps {
  mode: "manual" | "ocr";
  ocrContext?: SlipOcrContext;
  isSubmitting?: boolean;
  externalError?: string;
  saveFlash?: boolean;
  offlineCount?: number;
  leftHanded?: boolean;
  onToggleLeftHanded?: () => void;
  onPrint?: (preview: {
    dateStr: string;
    fuelType: FuelType;
    quantityLiters: number;
    ratePerLiter: number;
    totalAmount: number;
    paymentMode: PaymentMode;
    vehicleNumber: string | null;
    customerName: string | null;
  }) => void;
  resetSignal?: number;
  onSubmitSlip: (payload: SlipFormSubmission, meta: { isMismatch: boolean; itemsTotal: number }) => void;
}

const FUEL_BUTTONS: { label: string; value: FuelType }[] = [
  { label: "Diesel", value: "DIESEL" },
  { label: "Petrol", value: "PETROL" },
  { label: "Speed", value: "SPEED" },
  { label: "Lube", value: "LUBRICANT" },
];

const MODE_BUTTONS: { label: string; value: PaymentMode }[] = [
  { label: "Credit", value: "CREDIT" },
  { label: "Cash", value: "CASH" },
  { label: "UPI", value: "UPI" },
  { label: "Card", value: "CARD" },
  { label: "BPCL Card", value: "BPCL" },
];

const PRESET_AMOUNTS = ["500", "1000", "2000", "5000"];

type FieldErrors = Record<string, string>;

function makeInitialItems(ocr?: any): SlipItemDraft[] {
  if (ocr?.items?.length > 0) {
    return ocr.items.map((it: any) => ({
      fuel_type: (it.fuel_type || "DIESEL") as FuelType,
      quantity_liters: it.quantity_liters ? String(it.quantity_liters) : "",
      rate_per_liter: it.rate_per_liter ? String(it.rate_per_liter) : "",
      total_amount: it.total_amount ? String(it.total_amount) : "",
    }));
  }
  if (ocr) {
    return [
      {
        fuel_type: (ocr.fuel_type || "DIESEL") as FuelType,
        quantity_liters: ocr.quantity_liters ? String(ocr.quantity_liters) : "",
        rate_per_liter: ocr.rate_per_liter ? String(ocr.rate_per_liter) : "",
        total_amount: ocr.total_amount ? String(ocr.total_amount) : "",
      },
    ];
  }
  return [{ fuel_type: "DIESEL", quantity_liters: "", rate_per_liter: "", total_amount: "" }];
}

export default function SlipEntryForm({
  mode,
  ocrContext,
  isSubmitting = false,
  externalError = "",
  saveFlash = false,
  offlineCount = 0,
  leftHanded = false,
  onToggleLeftHanded,
  onPrint,
  resetSignal = 0,
  onSubmitSlip,
}: SlipEntryFormProps) {
  const isOcr = mode === "ocr";
  const ocr = ocrContext?.ocr;
  const validation = ocrContext?.validation ?? { warnings: [], errors: [] };
  const imagePath: string | null = ocr?.image_path ?? null;
  const imageUrl = invoiceImageUrl(imagePath);

  const today = getTodayDateString();
  const yesterday = useMemo(() => getTodayDateString(new Date(Date.now() - 86_400_000)), []);
  const isAfterMidnightShift = new Date().getHours() < 6;

  const [assignYesterday, setAssignYesterday] = useState(!isOcr && isAfterMidnightShift);
  const [invoiceDate, setInvoiceDate] = useState<string>(
    isOcr ? ocr?.invoice_date || today : isAfterMidnightShift ? yesterday : today
  );
  const [invoiceNumber, setInvoiceNumber] = useState<string>(ocr?.invoice_number ?? "");
  const [paymentMode, setPaymentMode] = useState<PaymentMode>(
    (ocr?.payment_mode as PaymentMode) || "CREDIT"
  );
  const [customerName, setCustomerName] = useState<string>(ocr?.customer_name ?? "");
  const [customerUuid, setCustomerUuid] = useState<string>("");
  const [vehicleNumber, setVehicleNumber] = useState<string>(ocr?.vehicle_number ?? "");
  const [remarks, setRemarks] = useState<string>(ocr?.remarks ?? "");
  const [upiUuid, setUpiUuid] = useState("");
  const [upiTag, setUpiTag] = useState("");
  const [bankUuid, setBankUuid] = useState("");

  const [items, setItems] = useState<SlipItemDraft[]>(() => makeInitialItems(ocr));
  // For single-item, total_amount follows item 0; for OCR multi-item/mismatch, user can edit scanned total explicitly.
  const [scannedTotal, setScannedTotal] = useState<string>(() => {
    if (!isOcr) return "";
    if (ocr?.total_amount) return String(ocr.total_amount);
    const sum = makeInitialItems(ocr).reduce((s, it) => s + (parseFloat(it.total_amount) || 0), 0);
    return sum > 0 ? String(Number(sum.toFixed(2))) : "";
  });
  const [entryFocus, setEntryFocus] = useState<"AMOUNT" | "LITERS">("AMOUNT");
  const [keypadOpen, setKeypadOpen] = useState(false);
  const [showMoreDetails, setShowMoreDetails] = useState(isOcr);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [autoNotes, setAutoNotes] = useState<string[]>([]);

  const { data: schedules } = useQuery({
    queryKey: ["priceSchedules"],
    queryFn: () => inventoryService.getPriceSchedules(),
    staleTime: 60_000,
  });

  const getScheduledRate = (ft: FuelType): number | null => {
    const match = schedules?.find((s) => s.fuel_type === ft && s.is_applied);
    return match ? Number(match.rate) : null;
  };

  // Auto-fill primary rate when schedules load and rate is empty
  useEffect(() => {
    if (!schedules?.length) return;
    setItems((prev) => {
      let changed = false;
      const next = prev.map((it) => {
        if (it.rate_per_liter && parseFloat(it.rate_per_liter) > 0) return it;
        const r = getScheduledRate(it.fuel_type);
        if (!r) return it;
        changed = true;
        return { ...it, rate_per_liter: String(r) };
      });
      return changed ? next : prev;
    });
  }, [schedules]);

  // Reset form after manual save
  useEffect(() => {
    if (!resetSignal || isOcr) return;
    const primaryFuel = items[0]?.fuel_type ?? "DIESEL";
    const r = getScheduledRate(primaryFuel);
    setItems([
      {
        fuel_type: primaryFuel,
        quantity_liters: "",
        rate_per_liter: r ? String(r) : items[0]?.rate_per_liter ?? "",
        total_amount: "",
      },
    ]);
    setVehicleNumber("");
    setCustomerName("");
    setCustomerUuid("");
    setInvoiceNumber("");
    setRemarks("");
    setFieldErrors({});
  }, [resetSignal]);

  const fieldConfidences: Record<string, number> = ocr?.field_confidences ?? {};
  const overallConfidence: number = Number(ocr?.confidence ?? 1);
  const isFieldDoubtful = (fieldKey: string, value: unknown): boolean => {
    if (!isOcr) return false;
    if (value === null || value === undefined || String(value).trim() === "" || Number(value) === 0) {
      return true;
    }
    const fc = fieldConfidences[fieldKey];
    if (typeof fc === "number" && fc < 0.85) return true;
    return overallConfidence < 0.85;
  };

  const primary = items[0];
  const isMultiItem = items.length > 1;
  const itemsTotal = useMemo(
    () =>
      Number(
        items
          .reduce((sum, it) => sum + (evalMathExpression(it.total_amount) ?? (parseFloat(it.total_amount) || 0)), 0)
          .toFixed(2)
      ),
    [items]
  );

  const effectiveTotal = isOcr ? parseFloat(scannedTotal) || 0 : itemsTotal;
  const mismatchDiff = Number(Math.abs(effectiveTotal - itemsTotal).toFixed(2));
  const isMismatch = isOcr && mismatchDiff > 0.05;

  const primaryScheduledRate = getScheduledRate(primary.fuel_type);
  const rateDiffWarning = useMemo(() => {
    const r = parseFloat(primary.rate_per_liter);
    if (!primaryScheduledRate || isNaN(r) || r <= 0) return null;
    const diff = Math.abs(r - primaryScheduledRate);
    if (diff > 2) {
      return `Entered rate ₹${r.toFixed(2)} differs from today's schedule (₹${primaryScheduledRate.toFixed(2)}) by ₹${diff.toFixed(2)}/L.`;
    }
    return null;
  }, [primary.rate_per_liter, primaryScheduledRate]);

  const mathMismatchWarning = useMemo(() => {
    const l = parseFloat(primary.quantity_liters);
    const r = parseFloat(primary.rate_per_liter);
    const t = parseFloat(primary.total_amount);
    if (isNaN(l) || isNaN(r) || isNaN(t) || l <= 0 || r <= 0 || t <= 0) return null;
    const expected = l * r;
    if (Math.abs(expected - t) > 1.5) {
      return `Item 1: Qty × Rate = ₹${expected.toFixed(2)}, but Amount is ₹${t.toFixed(2)}.`;
    }
    return null;
  }, [primary.quantity_liters, primary.rate_per_liter, primary.total_amount]);

  // Suggestions in OCR mode (existing vehicle/customer/rate memory)
  const { suggestion } = useVoucherSuggestion({
    vehicle_number: isOcr ? vehicleNumber : "",
    customer_uuid: isOcr ? customerUuid || null : null,
    customer_name: isOcr ? customerName : "",
    fuel_type: isOcr ? primary.fuel_type : null,
    quantity_liters: isOcr && parseFloat(primary.quantity_liters) > 0 ? parseFloat(primary.quantity_liters) : null,
    total_amount: isOcr && effectiveTotal > 0 ? effectiveTotal : null,
    invoice_date: invoiceDate,
  });

  useEffect(() => {
    if (!isOcr || !suggestion) return;
    const notes: string[] = [];
    if (!customerUuid && suggestion.customer_uuid && suggestion.customer_name && suggestion.customer_confidence >= 0.8) {
      setCustomerUuid(suggestion.customer_uuid);
      setCustomerName(suggestion.customer_name);
      notes.push(`Linked customer: ${suggestion.customer_name}`);
    }
    if (!ocr?.payment_mode && suggestion.payment_mode && suggestion.payment_mode_confidence >= 0.8) {
      setPaymentMode(suggestion.payment_mode as PaymentMode);
      notes.push(`Mode: ${suggestion.payment_mode}`);
    }
    if (suggestion.rate_per_liter && !(parseFloat(items[0].rate_per_liter) > 0)) {
      const rateNum = Number(suggestion.rate_per_liter);
      setItems((prev) => {
        const next = [...prev];
        const q = parseFloat(next[0].quantity_liters) || 0;
        next[0] = {
          ...next[0],
          rate_per_liter: String(rateNum),
          total_amount: q > 0 ? (q * rateNum).toFixed(2) : next[0].total_amount,
        };
        return next;
      });
      notes.push(`Rate: ₹${rateNum}`);
    }
    if (notes.length > 0) setAutoNotes(notes);
  }, [suggestion]);

  const clearError = (key: string) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const updateItemField = (index: number, field: keyof SlipItemDraft, value: string) => {
    setItems((prev) => {
      const next = [...prev];
      const cur = { ...next[index], [field]: value };
      const r = parseFloat(cur.rate_per_liter);
      if (field === "fuel_type") {
        const sched = getScheduledRate(value as FuelType);
        if (sched && (!cur.rate_per_liter || !isOcr)) {
          cur.rate_per_liter = String(sched);
        }
      } else if (field === "quantity_liters") {
        const q = parseFloat(value);
        if (!isNaN(q) && !isNaN(r) && r > 0) {
          cur.total_amount = (q * r).toFixed(2);
        }
      } else if (field === "total_amount") {
        const a = parseFloat(value);
        if (!isNaN(a) && !isNaN(r) && r > 0) {
          cur.quantity_liters = (a / r).toFixed(2);
        }
      } else if (field === "rate_per_liter" && isOcr) {
        const q = parseFloat(cur.quantity_liters);
        if (!isNaN(q) && !isNaN(r) && r > 0) {
          cur.total_amount = (q * r).toFixed(2);
        }
      }
      next[index] = cur;
      return next;
    });
    clearError(`item_${index}`);
  };

  const addItem = () => {
    const nextFuel: FuelType = items.some((i) => i.fuel_type === "DIESEL") ? "PETROL" : "DIESEL";
    const sched = getScheduledRate(nextFuel);
    setItems((prev) => [
      ...prev,
      {
        fuel_type: nextFuel,
        quantity_liters: "",
        rate_per_liter: sched ? String(sched) : "",
        total_amount: "",
      },
    ]);
  };

  const removeItem = (index: number) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  const toggleYesterday = () => {
    const next = !assignYesterday;
    setAssignYesterday(next);
    setInvoiceDate(next ? yesterday : today);
  };

  const validateAndSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const errs: FieldErrors = {};

    const finalInvoiceNumber =
      invoiceNumber.trim() ||
      (isOcr
        ? ""
        : `QE-${invoiceDate.replace(/-/g, "")}-${new Date().toTimeString().slice(0, 8).replace(/:/g, "")}${Math.floor(100 + Math.random() * 900)}`);

    if (!finalInvoiceNumber) errs.invoice_number = "Invoice / slip number is required.";
    if (!invoiceDate.trim()) errs.invoice_date = "Date is required.";
    if (paymentMode === "CREDIT" && !customerUuid && !customerName.trim()) {
      errs.customer_name = "Customer is required for Credit slips.";
    }
    if (paymentMode === "UPI" && !bankUuid) {
      errs.bank_account_uuid = "Select a UPI handle or linked bank account.";
    }

    const parsedItems = items.map((it, idx) => {
      const qty = parseFloat(it.quantity_liters) || 0;
      const r = parseFloat(it.rate_per_liter) || 0;
      const amt = evalMathExpression(it.total_amount) ?? (parseFloat(it.total_amount) || 0);
      if (qty <= 0 || r <= 0 || amt <= 0) {
        errs[`item_${idx}`] = `Item ${idx + 1}: enter valid liters, rate & amount.`;
      }
      return {
        fuel_type: it.fuel_type,
        quantity_liters: qty,
        rate_per_liter: r,
        total_amount: amt,
      };
    });

    const finalTotal = isOcr ? parseFloat(scannedTotal) || 0 : parsedItems.reduce((s, i) => s + i.total_amount, 0);
    if (finalTotal <= 0) errs.total_amount = "Total amount must be greater than 0.";

    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const finalRemarks =
      paymentMode === "UPI" && upiTag
        ? remarks.trim().startsWith(upiTag)
          ? remarks.trim()
          : [upiTag, remarks.trim()].filter(Boolean).join(" · ")
        : remarks.trim() || undefined;

    const isSingle = parsedItems.length === 1;
    const payload: SlipFormSubmission = {
      invoice_number: finalInvoiceNumber,
      invoice_date: invoiceDate,
      vehicle_number: vehicleNumber.trim() ? formatVehiclePlate(vehicleNumber.trim()) : undefined,
      customer_name: customerName.trim() || undefined,
      customer_uuid: customerUuid || undefined,
      payment_mode: paymentMode,
      total_amount: Number(finalTotal.toFixed(2)),
      ...(isSingle
        ? {
            fuel_type: parsedItems[0].fuel_type,
            quantity_liters: parsedItems[0].quantity_liters,
            rate_per_liter: parsedItems[0].rate_per_liter,
          }
        : {}),
      items: parsedItems,
      bank_account_uuid:
        (paymentMode === "UPI" || paymentMode === "CARD" || paymentMode === "BPCL" || paymentMode === "BANK") && bankUuid
          ? bankUuid
          : undefined,
      upi_account_uuid: paymentMode === "UPI" && upiUuid ? upiUuid : undefined,
      remarks: finalRemarks,
      ...(isOcr ? { image_path: imagePath } : {}),
    };

    onSubmitSlip(payload, { isMismatch, itemsTotal });
  };

  function DoubtBadge({ fieldKey, value }: { fieldKey: string; value: unknown }) {
    if (!isFieldDoubtful(fieldKey, value)) return null;
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
        ⚠ Please Check
      </span>
    );
  }

  return (
    <Card
      className={`glass border-hairline transition-all ${
        saveFlash ? "ring-2 ring-emerald-500 bg-emerald-500/5" : ""
      }`}
    >
      <CardHeader className="pb-3 border-b border-hairline flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-sm font-bold text-ink flex items-center gap-2">
          <Zap size={16} className="text-fuel-amber" />
          {isOcr ? "Review Scanned Slip" : "New Forecourt Slip"}
        </CardTitle>
        <div className="flex items-center gap-1.5">
          {offlineCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[10px] font-bold text-amber-500">
              <CloudOff size={10} /> {offlineCount} waiting
            </span>
          )}
          {onPrint && (
            <button
              type="button"
              onClick={() =>
                onPrint({
                  dateStr: invoiceDate,
                  fuelType: primary.fuel_type,
                  quantityLiters: Number(primary.quantity_liters || 0),
                  ratePerLiter: Number(primary.rate_per_liter || 0),
                  totalAmount: effectiveTotal,
                  paymentMode,
                  vehicleNumber: vehicleNumber.trim() || null,
                  customerName: customerName.trim() || null,
                })
              }
              className="min-h-[36px] rounded-lg border border-hairline bg-surface-2 px-2.5 py-1 text-xs font-semibold text-ink hover:bg-surface-3 cursor-pointer"
              title="Thermal Print / Share Slip"
            >
              <Printer size={12} className="inline mr-1 text-[#C2410C]" />Print
            </button>
          )}
          <button
            type="button"
            onClick={() => setKeypadOpen((v) => !v)}
            className={`min-h-[36px] rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer ${
              keypadOpen
                ? "bg-[#2563EB] text-white border-[#2563EB]"
                : "bg-surface-2 text-ink-muted border-hairline"
            }`}
            title="Toggle Large Numeric Keypad"
          >
            <Calculator size={12} className="inline mr-1" />Keypad
          </button>
          {onToggleLeftHanded && (
            <button
              type="button"
              onClick={onToggleLeftHanded}
              className={`min-h-[36px] rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                leftHanded
                  ? "bg-indigo-600 text-white border-indigo-600"
                  : "bg-surface-2 text-ink-muted border-hairline"
              }`}
              title="Flip Left/Right-Handed Layout"
            >
              <Hand size={12} className="inline mr-1" />{leftHanded ? "Left" : "Right"}
            </button>
          )}
        </div>
      </CardHeader>

      <CardContent className="pt-4">
        <form
          onSubmit={validateAndSubmit}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !isSubmitting) {
              e.preventDefault();
              validateAndSubmit();
            }
          }}
          className="space-y-4"
        >
          {/* Slip photo preview when scanning */}
          {isOcr && imageUrl && (
            <div className="rounded-xl border border-hairline bg-surface-2/60 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-ink">Slip Photo</span>
                {ocrContext?.onOpenImage && (
                  <button
                    type="button"
                    onClick={() => ocrContext.onOpenImage?.(imageUrl, invoiceNumber)}
                    className="text-xs font-bold text-[#C2410C] hover:underline cursor-pointer"
                  >
                    View Full Photo
                  </button>
                )}
              </div>
              <img
                src={imageUrl}
                alt="Scanned fuel slip"
                onClick={() => ocrContext?.onOpenImage?.(imageUrl, invoiceNumber)}
                className="max-h-56 w-full rounded-lg object-contain bg-surface-1 cursor-pointer"
              />
            </div>
          )}

          {/* OCR validation banners & suggestions */}
          {isOcr && (validation.errors?.length || validation.warnings?.length) ? (
            <div className="space-y-2">
              {validation.errors?.map((msg, i) => (
                <StatusBanner key={`e-${i}`} tone="problem" title={msg} />
              ))}
              {validation.warnings?.map((msg, i) => (
                <StatusBanner key={`w-${i}`} tone="warning" title={msg} />
              ))}
            </div>
          ) : null}

          {isOcr && (
            <VoucherSuggestionBanner
              suggestion={suggestion}
              autoAppliedNotes={autoNotes}
              onPickFuzzyCustomer={(cand) => {
                setCustomerUuid(cand.customer_uuid);
                setCustomerName(cand.customer_name);
              }}
            />
          )}

          {/* Voice Fill (Mic) */}
          <VoiceInputButton
            onParsed={(parsed) => {
              if (parsed.fuelType) updateItemField(0, "fuel_type", parsed.fuelType);
              if (parsed.paymentMode) setPaymentMode(parsed.paymentMode);
              const targetFuel = (parsed.fuelType ?? primary.fuel_type) as FuelType;
              const targetRate = getScheduledRate(targetFuel) ?? (parseFloat(primary.rate_per_liter) || 0);
              if (parsed.amount !== undefined) {
                updateItemField(0, "total_amount", String(parsed.amount));
                if (isOcr) setScannedTotal(String(parsed.amount));
                if (targetRate > 0) updateItemField(0, "quantity_liters", (parsed.amount / targetRate).toFixed(2));
              } else if (parsed.liters !== undefined) {
                updateItemField(0, "quantity_liters", String(parsed.liters));
                if (targetRate > 0) {
                  const tot = (parsed.liters * targetRate).toFixed(2);
                  updateItemField(0, "total_amount", tot);
                  if (isOcr) setScannedTotal(tot);
                }
              }
              if (parsed.vehicleHint) setVehicleNumber(parsed.vehicleHint);
              if (parsed.customerHint) {
                setCustomerName(parsed.customerHint);
                setCustomerUuid("");
              }
            }}
          />

          {/* Business Date + Night-Shift toggle */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-surface-2 px-3 py-2 text-xs">
              <label className="flex items-center gap-2">
                <Moon size={14} className="text-indigo-400 shrink-0" />
                <span className="font-medium text-ink shrink-0">Business Date:</span>
                <input
                  type="date"
                  aria-label="Business Date"
                  value={invoiceDate}
                  onChange={(e) => {
                    setInvoiceDate(e.target.value);
                    setAssignYesterday(e.target.value === yesterday);
                    clearError("invoice_date");
                  }}
                  className="h-7 rounded-md border border-hairline bg-surface-1 px-2 text-xs font-mono font-bold text-ink outline-none focus:border-fuel-amber cursor-pointer"
                />
              </label>
              <button
                type="button"
                onClick={toggleYesterday}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold border transition cursor-pointer ${
                  assignYesterday && isAfterMidnightShift
                    ? "bg-indigo-50 border-indigo-300 text-indigo-700"
                    : "bg-surface-1 border-hairline text-ink-muted hover:text-ink"
                }`}
              >
                {invoiceDate === yesterday
                  ? isAfterMidnightShift
                    ? "Assigned to Yesterday (Night Shift)"
                    : "Switch to Today"
                  : isAfterMidnightShift
                    ? "Assign to Yesterday (12–6 AM)"
                    : "Use Yesterday"}
              </button>
            </div>
            {isOcr && invoiceDate && invoiceDate !== today && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-700 dark:text-amber-300">
                <span>
                  ⚠ OCR read <strong>{invoiceDate.split("-").reverse().join("-")}</strong> (not today)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setAssignYesterday(false);
                    setInvoiceDate(today);
                  }}
                  className="shrink-0 font-bold underline cursor-pointer"
                >
                  Use today
                </button>
              </div>
            )}
          </div>

          {/* 1. Primary Fuel Type Pills */}
          <div className="space-y-1.5">
            <Label className="text-xs font-bold text-ink-muted">1. Fuel Type</Label>
            <div className="grid grid-cols-4 gap-2">
              {FUEL_BUTTONS.map((btn) => (
                <button
                  key={btn.value}
                  type="button"
                  onClick={() => updateItemField(0, "fuel_type", btn.value)}
                  className={`h-11 rounded-lg text-xs font-bold border transition cursor-pointer ${
                    primary.fuel_type === btn.value
                      ? "bg-[#2563EB] text-white border-[#2563EB] shadow-xs"
                      : "bg-surface-2 text-ink-muted border-hairline hover:text-ink"
                  }`}
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>

          {/* 2. Payment Mode Pills */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-bold text-ink-muted">2. Payment Mode</Label>
              <DoubtBadge fieldKey="payment_mode" value={paymentMode} />
            </div>
            <div className="grid grid-cols-4 gap-2">
              {MODE_BUTTONS.map((btn) => (
                <button
                  key={btn.value}
                  type="button"
                  onClick={() => {
                    setPaymentMode(btn.value);
                    clearError("bank_account_uuid");
                  }}
                  className={`h-10 rounded-lg text-xs font-bold border transition cursor-pointer ${
                    paymentMode === btn.value
                      ? "bg-emerald-600 text-white border-emerald-600 shadow-md"
                      : "bg-surface-2 text-ink-muted border-hairline hover:text-ink"
                  }`}
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>

          {(paymentMode === "UPI" || paymentMode === "CARD" || paymentMode === "BPCL" || paymentMode === "BANK") && (
            <div className="space-y-2 rounded-xl border border-hairline bg-surface-2/60 p-3">
              {paymentMode === "UPI" && (
                <UpiAccountSelect
                  value={upiUuid}
                  onChange={(u, linkedBank, acct) => {
                    setUpiUuid(u);
                    setUpiTag(acct ? `${acct.provider}:${acct.name}` : "");
                    if (linkedBank) setBankUuid(linkedBank);
                    clearError("bank_account_uuid");
                  }}
                />
              )}
              {(!bankUuid || paymentMode !== "UPI") && (
                <BankAccountSelect
                  value={bankUuid}
                  onChange={(v) => {
                    setBankUuid(v);
                    clearError("bank_account_uuid");
                  }}
                  label={
                    paymentMode === "UPI"
                      ? "Linked Bank Account (Required for UPI)"
                      : "Settlement Bank Account"
                  }
                />
              )}
              {fieldErrors.bank_account_uuid && (
                <p className="text-xs text-rose-500">{fieldErrors.bank_account_uuid}</p>
              )}
            </div>
          )}

          {(rateDiffWarning || mathMismatchWarning) && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300 space-y-1">
              {rateDiffWarning && (
                <div className="flex items-center gap-1.5">
                  <AlertTriangle size={13} className="shrink-0" />
                  <span>{rateDiffWarning}</span>
                </div>
              )}
              {mathMismatchWarning && (
                <div className="flex items-center gap-1.5">
                  <AlertTriangle size={13} className="shrink-0" />
                  <span>{mathMismatchWarning}</span>
                </div>
              )}
            </div>
          )}

          {/* Customer & Vehicle */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold text-ink-muted">Customer Name</Label>
                <DoubtBadge fieldKey="customer_name" value={customerName} />
              </div>
              <CustomerAutocomplete
                value={customerName}
                customerUuid={customerUuid || null}
                error={fieldErrors.customer_name}
                onChange={(name, uuid) => {
                  setCustomerName(name);
                  setCustomerUuid(uuid ?? "");
                  if (uuid) setPaymentMode("CREDIT");
                  clearError("customer_name");
                }}
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold text-ink-muted">Vehicle Number</Label>
                <DoubtBadge fieldKey="vehicle_number" value={vehicleNumber} />
              </div>
              <VehicleAutocomplete
                value={vehicleNumber}
                onChange={(num, vehicle) => {
                  const formatted = formatVehiclePlate(num);
                  setVehicleNumber(formatted);
                  try {
                    const map = JSON.parse(localStorage.getItem("vehicle_fuel_map") || "{}");
                    if (map[formatted]) updateItemField(0, "fuel_type", map[formatted]);
                  } catch {
                    /* ignore */
                  }
                  if (vehicle) {
                    setCustomerName(vehicle.customer_name);
                    setCustomerUuid(vehicle.customer_uuid);
                    setPaymentMode("CREDIT");
                  }
                }}
              />
            </div>
          </div>

          {/* Exact Amount vs Round Liters + Preset Chips */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-hairline bg-surface-2 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setEntryFocus("AMOUNT")}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  entryFocus === "AMOUNT" ? "bg-fuel-amber text-canvas" : "text-ink-muted"
                }`}
              >
                Exact Amount (₹)
              </button>
              <button
                type="button"
                onClick={() => setEntryFocus("LITERS")}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  entryFocus === "LITERS" ? "bg-fuel-amber text-canvas" : "text-ink-muted"
                }`}
              >
                Round Liters (L)
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_AMOUNTS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    updateItemField(0, "total_amount", preset);
                    if (isOcr && !isMultiItem) setScannedTotal(preset);
                  }}
                  className="rounded-md border border-hairline bg-surface-2 px-2 py-1 text-[11px] font-mono font-semibold text-ink hover:bg-surface-3 cursor-pointer"
                >
                  ₹{preset}
                </button>
              ))}
            </div>
          </div>

          {/* Primary Item Amount / Liters / Rate */}
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-bold text-ink-muted">
                {isMultiItem ? "Item 1 Amt (₹)" : "Amount (₹)"}
              </Label>
              <Input
                type="text"
                inputMode="decimal"
                placeholder="e.g. 2000 or 500+1200"
                value={primary.total_amount}
                onChange={(e) => {
                  updateItemField(0, "total_amount", e.target.value);
                  if (isOcr && !isMultiItem) {
                    setScannedTotal(e.target.value);
                  }
                }}
                onBlur={() => {
                  const evaluated = evalMathExpression(primary.total_amount);
                  if (evaluated !== null && evaluated > 0) {
                    updateItemField(0, "total_amount", String(evaluated));
                    if (isOcr && !isMultiItem) setScannedTotal(String(evaluated));
                  }
                }}
                className="h-12 text-sm font-mono font-bold"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold text-ink-muted">Liters</Label>
              <Input
                type="number"
                step="0.01"
                placeholder="e.g. 20.5"
                value={primary.quantity_liters}
                onChange={(e) => updateItemField(0, "quantity_liters", e.target.value)}
                className="h-12 text-sm font-mono font-bold"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold text-ink-muted">Rate (₹/L)</Label>
              <Input
                type="number"
                step="0.01"
                placeholder="90.50"
                value={primary.rate_per_liter}
                onChange={(e) => updateItemField(0, "rate_per_liter", e.target.value)}
                className="h-12 text-sm font-mono"
              />
            </div>
          </div>
          {fieldErrors.item_0 && <p className="text-xs text-rose-500">{fieldErrors.item_0}</p>}

          {/* Extra Line Items (multi-item slips: Diesel + Petrol / Lubricant) */}
          {items.slice(1).map((it, offset) => {
            const idx = offset + 1;
            return (
              <div
                key={`extra-item-${idx}`}
                className="rounded-xl border border-hairline bg-surface-2/60 p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {FUEL_BUTTONS.map((btn) => (
                      <button
                        key={btn.value}
                        type="button"
                        onClick={() => updateItemField(idx, "fuel_type", btn.value)}
                        className={`h-8 px-2.5 rounded-md text-[11px] font-bold border cursor-pointer ${
                          it.fuel_type === btn.value
                            ? "bg-[#2563EB] text-white border-[#2563EB]"
                            : "bg-surface-1 text-ink-muted border-hairline"
                        }`}
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeItem(idx)}
                    className="p-1.5 rounded text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    title="Remove item"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <Input
                    type="number"
                    step="0.01"
                    placeholder="Amt (₹)"
                    value={it.total_amount}
                    onChange={(e) => updateItemField(idx, "total_amount", e.target.value)}
                    className="h-10 text-xs font-mono font-bold"
                  />
                  <Input
                    type="number"
                    step="0.01"
                    placeholder="Liters"
                    value={it.quantity_liters}
                    onChange={(e) => updateItemField(idx, "quantity_liters", e.target.value)}
                    className="h-10 text-xs font-mono"
                  />
                  <Input
                    type="number"
                    step="0.01"
                    placeholder="Rate"
                    value={it.rate_per_liter}
                    onChange={(e) => updateItemField(idx, "rate_per_liter", e.target.value)}
                    className="h-10 text-xs font-mono"
                  />
                </div>
                {fieldErrors[`item_${idx}`] && (
                  <p className="text-xs text-rose-500">{fieldErrors[`item_${idx}`]}</p>
                )}
              </div>
            );
          })}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={addItem}
              className="inline-flex items-center gap-1 rounded-lg border border-dashed border-hairline bg-surface-2 px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-3 cursor-pointer"
            >
              <Plus size={13} /> Add another item
            </button>
            {isMultiItem && (
              <span className="text-xs font-mono font-bold text-ink">
                Items Total: ₹{itemsTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </span>
            )}
          </div>

          {effectiveTotal > 0 && (
            <div className="text-[11px] text-ink-muted italic">
              {numberToIndianWords(effectiveTotal)}
            </div>
          )}

          {/* Numeric Keypad */}
          {keypadOpen && (
            <div className="grid grid-cols-4 gap-2 rounded-xl border border-hairline bg-surface-2 p-2.5">
              {["7", "8", "9", "⌫", "4", "5", "6", "C", "1", "2", "3", ".", "0", "00"].map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    const field = entryFocus === "AMOUNT" ? "total_amount" : "quantity_liters";
                    const cur = primary[field];
                    const next = k === "C" ? "" : k === "⌫" ? cur.slice(0, -1) : cur + k;
                    updateItemField(0, field, next);
                    if (isOcr && entryFocus === "AMOUNT" && !isMultiItem) setScannedTotal(next);
                  }}
                  className="h-11 rounded-lg border border-hairline bg-surface-1 font-mono text-sm font-bold text-ink hover:bg-surface-3 cursor-pointer"
                >
                  {k}
                </button>
              ))}
            </div>
          )}

          {/* OCR Total vs Calculated Check */}
          {isOcr && (
            <div
              className={`rounded-xl border p-3.5 space-y-2.5 ${
                isMismatch
                  ? "border-amber-500/60 bg-amber-500/10"
                  : "border-hairline bg-surface-2/60"
              }`}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-bold text-ink">Slip Total Amount (₹) *</Label>
                    <DoubtBadge fieldKey="total_amount" value={scannedTotal} />
                  </div>
                  <Input
                    type="number"
                    step="0.01"
                    value={scannedTotal}
                    onChange={(e) => {
                      setScannedTotal(e.target.value);
                      clearError("total_amount");
                    }}
                    className="h-11 text-sm font-mono font-bold"
                  />
                  {fieldErrors.total_amount && (
                    <p className="text-xs text-rose-500">{fieldErrors.total_amount}</p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-bold text-ink-muted">Litres × Rate Hissab (Auto)</Label>
                  <div className="h-11 rounded-md border border-hairline bg-surface-1 px-3 flex items-center text-sm font-mono font-bold text-ink">
                    ₹{itemsTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </div>
                </div>
              </div>
              {isMismatch && (
                <p className="text-xs font-bold text-amber-700 dark:text-amber-300">
                  ⚠ Please Check: Slip ₹{effectiveTotal.toLocaleString("en-IN")} vs Litres × Rate ₹
                  {itemsTotal.toLocaleString("en-IN")}
                </p>
              )}
            </div>
          )}

          {/* Extra Settings: Invoice #, Invoice Date, Remarks (open by default in OCR, 1-tap toggle in manual) */}
          {fieldErrors.invoice_date && (
            <p className="text-xs text-rose-500">{fieldErrors.invoice_date}</p>
          )}

          <div className="rounded-xl border border-hairline bg-surface-2/40">
            <button
              type="button"
              onClick={() => setShowMoreDetails((v) => !v)}
              className="w-full flex items-center justify-between px-3 py-2.5 text-xs font-bold text-ink-muted hover:text-ink cursor-pointer"
            >
              <span>More details (Invoice #, Remarks)</span>
              {showMoreDetails ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>
            {showMoreDetails && (
              <div className="grid grid-cols-1 gap-3 px-3 pb-3 pt-1 border-t border-hairline">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold text-ink-muted">
                      Invoice / Slip Number {isOcr ? "*" : "(optional)"}
                    </Label>
                    <DoubtBadge fieldKey="invoice_number" value={invoiceNumber} />
                  </div>
                  <Input
                    value={invoiceNumber}
                    placeholder={isOcr ? "Slip number" : "Auto-generated if blank"}
                    onChange={(e) => {
                      setInvoiceNumber(e.target.value);
                      clearError("invoice_number");
                    }}
                    className="h-10 text-sm font-mono"
                  />
                  {fieldErrors.invoice_number && (
                    <p className="text-xs text-rose-500">{fieldErrors.invoice_number}</p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold text-ink-muted">Remarks</Label>
                  <textarea
                    rows={2}
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="Optional notes..."
                    className="w-full rounded-md border border-hairline bg-surface-1 px-3 py-2 text-xs text-ink outline-none focus:border-fuel-amber"
                  />
                </div>
              </div>
            )}
          </div>

          {externalError && <StatusBanner tone="problem" title={externalError} />}

          {/* Action Buttons */}
          {isOcr ? (
            <div className="flex flex-col sm:flex-row gap-3 pt-1">
              <BigButton
                variant="primary"
                onClick={() => validateAndSubmit()}
                loading={isSubmitting}
                className="sm:flex-1"
              >
                Save Slip
              </BigButton>
              <Link to="/dashboard/slips?tab=quick" className="sm:w-56">
                <BigButton variant="secondary" fullWidth>
                  Enter Manually
                </BigButton>
              </Link>
            </div>
          ) : (
            <Button
              type="submit"
              disabled={isSubmitting}
              className="w-full h-12 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold text-sm cursor-pointer shadow-xs"
            >
              <CheckCircle2 size={16} className="mr-2" />
              {isSubmitting ? "Saving Slip..." : "Save Slip"}
            </Button>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
