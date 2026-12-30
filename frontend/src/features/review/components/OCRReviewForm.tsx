import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { useCreateVoucher } from "../../vouchers/hooks/useCreateVoucher";
import { uploadErrorMessage } from "../../upload/services/uploadService";
import InvoiceImageDialog from "../../vouchers/components/InvoiceImageDialog";
import { invoiceImageUrl } from "../../vouchers/utils/invoiceImage";
import CustomerAutocomplete from "../../customers/components/CustomerAutocomplete";
import VehicleAutocomplete from "../../vehicles/components/VehicleAutocomplete";
import BankAccountSelect from "@/components/common/BankAccountSelect";
import UpiAccountSelect from "@/components/common/UpiAccountSelect";
import FormDatePicker from "@/components/forms/FormDatePicker";
import { getTodayDateString } from "@/lib/utils";
import { useVoucherSuggestion } from "../../vouchers/hooks/useVoucherSuggestion";
import VoucherSuggestionBanner from "../../vouchers/components/VoucherSuggestionBanner";
import { BigButton, ConfirmSheet, StatusBanner } from "@/components/common";

type Props = {
  data: any;
  onSaved?: () => void;
};

const FUEL_TYPES = ["PETROL", "DIESEL", "LUBRICANT"];

const PAYMENT_MODES = ["CASH", "UPI", "CARD", "CREDIT"];

// Which fields must be present before a voucher can be saved.
type FieldErrors = Record<string, string>;

export default function OCRReviewForm({
  data,
  onSaved,
}: Props) {
  const navigate = useNavigate();
  const createMutation = useCreateVoucher();

  const [error, setError] = useState("");

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>(
    {},
  );

  const [showImage, setShowImage] = useState(false);
  const [showConfirmSave, setShowConfirmSave] = useState(false);
  const [amountConfirmed, setAmountConfirmed] = useState(false);
  const [ocrBankUuid, setOcrBankUuid] = useState("");
  const [ocrUpiUuid, setOcrUpiUuid] = useState("");

  // The backend returns { ocr, validation, ready_to_save }.
  const ocr = data?.ocr ?? {};
  const fieldConfidences: Record<string, number> = ocr.field_confidences ?? {};
  const overallConfidence: number = Number(ocr.confidence ?? 1);
  const isFieldDoubtful = (fieldKey: string, value: unknown): boolean => {
    if (fieldKey === "total_amount") return !amountConfirmed;
    if (value === null || value === undefined || String(value).trim() === "" || Number(value) === 0) {
      return true;
    }
    const fc = fieldConfidences[fieldKey];
    if (typeof fc === "number" && fc < 0.85) return true;
    return overallConfidence < 0.85;
  };

  const validation = data?.validation ?? {
    warnings: [],
    errors: [],
  };

  // Path to the uploaded invoice image, carried through so the saved
  // voucher keeps its source image.
  const imagePath: string | null = ocr.image_path ?? null;

  const imageUrl = invoiceImageUrl(imagePath);

  // Fallback to construct items list from legacy fields if ocr.items is empty
  const initialItems = ocr.items && ocr.items.length > 0
    ? ocr.items.map((it: any) => ({
      fuel_type: it.fuel_type || "DIESEL",
      quantity_liters: it.quantity_liters ?? 0,
      rate_per_liter: it.rate_per_liter ?? 0,
      total_amount: it.total_amount ?? 0,
    }))
    : [{
      fuel_type: ocr.fuel_type || "DIESEL",
      quantity_liters: ocr.quantity_liters ?? 0,
      rate_per_liter: ocr.rate_per_liter ?? 0,
      total_amount: ocr.total_amount ?? 0,
    }];

  const [formData, setFormData] = useState({
    invoice_number: ocr.invoice_number ?? "",
    invoice_date: ocr.invoice_date || getTodayDateString(),
    vehicle_number: ocr.vehicle_number ?? "",
    customer_name: ocr.customer_name ?? "",
    customer_uuid: null as string | null,
    payment_mode: ocr.payment_mode ?? "",
    remarks: ocr.remarks ?? "",
    // total_amount = scanned/handwritten total from the invoice (what OCR read).
    // This is the editable field that gets saved. Grand Total (qty × rate) is
    // computed separately and shown as a read-only reference.
    total_amount: ocr.total_amount ?? initialItems.reduce((sum: number, it: any) => sum + (Number(it.total_amount) || 0), 0),
    items: initialItems,
  });

  // Grand Total = auto-computed from qty × rate (read-only reference, not saved directly)
  const grandTotal = formData.items.reduce((sum: number, item: any) => sum + (Number(item.total_amount) || 0), 0);
  // total_amount = the scanned/handwritten total the user edits and saves
  const totalAmount = Number(formData.total_amount) || 0;
  // Mismatch: saved amount differs from computed qty × rate total
  const diff = Number(Math.abs(totalAmount - grandTotal).toFixed(2));
  const isMismatch = diff > 0.05;

  const [autoNotes, setAutoNotes] = useState<string[]>([]);
  const primaryItem = formData.items[0];
  const { suggestion } = useVoucherSuggestion({
    vehicle_number: formData.vehicle_number,
    customer_uuid: formData.customer_uuid,
    customer_name: formData.customer_name,
    fuel_type: primaryItem?.fuel_type || null,
    quantity_liters: Number(primaryItem?.quantity_liters) > 0 ? Number(primaryItem.quantity_liters) : null,
    total_amount: totalAmount > 0 ? totalAmount : null,
    invoice_date: formData.invoice_date,
  });

  useEffect(() => {
    if (!suggestion) return;
    const notes: string[] = [];

    setFormData((prev) => {
      let changed = false;
      const next = { ...prev };

      if (!prev.customer_uuid && suggestion.customer_uuid && suggestion.customer_name && suggestion.customer_confidence >= 0.8) {
        next.customer_uuid = suggestion.customer_uuid;
        next.customer_name = suggestion.customer_name;
        notes.push(`Linked customer: ${suggestion.customer_name}`);
        changed = true;
      }

      if (!prev.payment_mode && suggestion.payment_mode && suggestion.payment_mode_confidence >= 0.8) {
        next.payment_mode = suggestion.payment_mode;
        notes.push(`Mode: ${suggestion.payment_mode}`);
        changed = true;
      }

      if (prev.items.length > 0 && Number(prev.items[0].rate_per_liter) <= 0 && suggestion.rate_per_liter) {
        const nextItems = [...prev.items];
        const rate = Number(suggestion.rate_per_liter);
        const q = Number(nextItems[0].quantity_liters) || 0;
        nextItems[0] = {
          ...nextItems[0],
          rate_per_liter: rate,
          total_amount: q > 0 ? Number((q * rate).toFixed(2)) : nextItems[0].total_amount,
        };
        next.items = nextItems;
        notes.push(`Rate: ₹${rate}`);
        changed = true;
      }

      return changed ? next : prev;
    });

    if (notes.length > 0) {
      setAutoNotes(notes);
    }
  }, [suggestion]);

  function updateField(
    field: string,
    value: string | number | null
  ) {
    setFormData((prev) => ({
      ...prev,
      [field]: value,
    }));

    // Clear a field's error as soon as the user edits it.
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  function updateItem(index: number, field: string, value: any) {
    setFormData((prev) => {
      const nextItems = [...prev.items];
      nextItems[index] = {
        ...nextItems[index],
        [field]: value,
      };

      // Auto-compute the per-line total from qty × rate when either changes.
      // This updates the item's own total_amount (line total) but does NOT
      // overwrite the invoice-level total_amount (scanned/handwritten total).
      if (field === "quantity_liters" || field === "rate_per_liter") {
        const q = Number(nextItems[index].quantity_liters) || 0;
        const r = Number(nextItems[index].rate_per_liter) || 0;
        nextItems[index].total_amount = Number((q * r).toFixed(2));
      }

      // Do NOT update prev.total_amount — that holds the scanned/handwritten
      // invoice total and is only changed by the user explicitly.
      return {
        ...prev,
        items: nextItems,
      };
    });
  }

  function addItem() {
    setFormData((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          fuel_type: "DIESEL",
          quantity_liters: 0,
          rate_per_liter: 0,
          total_amount: 0,
        },
      ],
    }));
  }

  function removeItem(index: number) {
    setFormData((prev) => {
      const nextItems = prev.items.filter((_: any, i: number) => i !== index);
      // Do not recalculate total_amount from items — preserve scanned/handwritten total.
      return {
        ...prev,
        items: nextItems,
      };
    });
  }

  /**
   * Validate the required fields. Returns a map of field → message; empty
   * means the form is good to save.
   */
  function validateForm(): FieldErrors {
    const errors: FieldErrors = {};

    if (!String(formData.invoice_number).trim()) {
      errors.invoice_number = "Invoice number is required.";
    }

    if (!String(formData.invoice_date).trim()) {
      errors.invoice_date = "Invoice date is required.";
    }

    if (!String(formData.payment_mode).trim()) {
      errors.payment_mode = "Payment mode is required.";
    }

    if (!(Number(formData.total_amount) > 0)) {
      errors.total_amount =
        "Total amount must be greater than 0.";
    } else if (!amountConfirmed) {
      errors.amount_confirmed =
        "Handwritten/printed amount verify karke tick lagayein.";
    }

    // A CREDIT sale must be tied to a customer to post to the ledger.
    if (
      formData.payment_mode === "CREDIT" &&
      !String(formData.customer_name).trim()
    ) {
      errors.customer_name =
        "Customer is required for a credit sale.";
    }

    if (formData.items.length === 0) {
      errors.items = "At least one product line item is required.";
    }

    formData.items.forEach((item: any, i: number) => {
      if (!item.fuel_type) {
        errors[`item_${i}_fuel_type`] = "Required";
      }
      if (!(Number(item.quantity_liters) > 0)) {
        errors[`item_${i}_quantity`] = "Must be > 0";
      }
      if (!(Number(item.rate_per_liter) > 0)) {
        errors[`item_${i}_rate`] = "Must be > 0";
      }
      if (!(Number(item.total_amount) > 0)) {
        errors[`item_${i}_amount`] = "Must be > 0";
      }
    });

    return errors;
  }

  async function handleSave() {
    const errors = validateForm();

    setFieldErrors(errors);

    if (Object.keys(errors).length > 0) {
      setError("Please fix the highlighted fields before saving.");
      return;
    }

    setShowConfirmSave(true);
  }

  async function handleConfirmSave() {
    setShowConfirmSave(false);
    try {
      setError("");

      await createMutation.mutateAsync({
        ...formData,
        ...(ocrBankUuid ? { bank_account_uuid: ocrBankUuid } : {}),
        // Preserve the uploaded invoice image on the saved voucher.
        image_path: imagePath,
      } as any);

      if (onSaved) {
        onSaved();
      } else {
        navigate("/dashboard/vouchers");
      }
    } catch (err) {
      console.error(err);

      setError(uploadErrorMessage(err));
    }
  }

  // Shared input classes; red ring + border when the field has an error.
  function inputClass(field: string, doubtful = false) {
    return `w-full rounded-[12px] border bg-white px-4 py-3 text-base text-[#111827] ${fieldErrors[field]
      ? "border-[#B91C1C] ring-2 ring-[#FEE2E2]"
      : doubtful
        ? "border-[#92400E] bg-[#FEF3C7]/45 ring-1 ring-[#92400E]/30"
        : "border-[#D1D5DB]"
      }`;
  }

  function CheckLabel({ doubtful, label }: { doubtful: boolean; label: string }) {
    return (
      <div className="flex items-center justify-between gap-2 mb-1">
        <label className="text-sm font-semibold text-[#111827]">{label}</label>
        {doubtful && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2 py-0.5 text-xs font-bold text-[#92400E]">
            ⚠ Please Check
          </span>
        )}
      </div>
    );
  }

  function FieldError({ field }: { field: string }) {
    if (!fieldErrors[field]) return null;
    return (
      <p className="mt-1 text-sm text-red-600">
        {fieldErrors[field]}
      </p>
    );
  }

  return (
    <div className="space-y-5">
      {/* Slip Photo on Top (Blueprint Section 3.2) */}
      {imageUrl && (
        <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-[#111827]">Slip Photo</span>
            <button
              type="button"
              onClick={() => setShowImage(true)}
              className="text-xs font-bold text-[#C2410C] hover:underline cursor-pointer"
            >
              View Full Photo
            </button>
          </div>
          <img
            src={imageUrl}
            alt="Scanned fuel slip"
            onClick={() => setShowImage(true)}
            className="max-h-56 w-full rounded-xl object-contain bg-[#F5F6F8] cursor-pointer"
          />
        </div>
      )}

      {(validation.errors?.length > 0 ||
        validation.warnings?.length > 0) && (
          <div className="space-y-2">
            {validation.errors?.map(
              (msg: string, i: number) => (
                <StatusBanner key={`e-${i}`} tone="problem" title={msg} />
              )
            )}

            {validation.warnings?.map(
              (msg: string, i: number) => (
                <StatusBanner key={`w-${i}`} tone="warning" title={msg} />
              )
            )}
          </div>
        )}

      <VoucherSuggestionBanner
        suggestion={suggestion}
        autoAppliedNotes={autoNotes}
        onPickFuzzyCustomer={(cand) => {
          setFormData((prev) => ({
            ...prev,
            customer_uuid: cand.customer_uuid,
            customer_name: cand.customer_name,
          }));
        }}
      />

      {/* Top 4 Core Fields Card: Party, Vehicle, Fuel/Litres, Invoice Meta */}
      <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <CheckLabel
            doubtful={isFieldDoubtful("customer_name", formData.customer_name)}
            label="1. Party / Customer"
          />
          <CustomerAutocomplete
            value={formData.customer_name}
            customerUuid={formData.customer_uuid}
            error={fieldErrors.customer_name}
            onChange={(name, uuid) => {
              setFormData((prev) => ({
                ...prev,
                customer_name: name,
                customer_uuid: uuid,
                payment_mode: uuid ? "CREDIT" : prev.payment_mode,
              }));
              setFieldErrors((prev) => {
                if (!prev.customer_name) return prev;
                const next = { ...prev };
                delete next.customer_name;
                return next;
              });
            }}
          />
        </div>

        <div>
          <CheckLabel
            doubtful={isFieldDoubtful("vehicle_number", formData.vehicle_number)}
            label="2. Vehicle Number"
          />
          <VehicleAutocomplete
            value={formData.vehicle_number}
            error={fieldErrors.vehicle_number}
            onChange={(number, vehicle) => {
              setFormData((prev) => ({
                ...prev,
                vehicle_number: number,
                ...(vehicle
                  ? {
                    customer_name: vehicle.customer_name,
                    customer_uuid: vehicle.customer_uuid,
                    payment_mode: "CREDIT",
                  }
                  : {}),
              }));
            }}
          />
        </div>

        <div>
          <CheckLabel
            doubtful={isFieldDoubtful("invoice_number", formData.invoice_number)}
            label="Invoice / Slip Number *"
          />
          <input
            className={inputClass(
              "invoice_number",
              isFieldDoubtful("invoice_number", formData.invoice_number)
            )}
            value={formData.invoice_number}
            onChange={(e) =>
              updateField("invoice_number", e.target.value)
            }
          />
          <FieldError field="invoice_number" />
        </div>

        <div>
          <FormDatePicker
            label="Invoice Date"
            required
            value={formData.invoice_date}
            onChange={(e) =>
              updateField("invoice_date", e.target.value)
            }
          />
          <FieldError field="invoice_date" />
          {formData.invoice_date && formData.invoice_date !== getTodayDateString() && (
            <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-700 dark:text-amber-300">
              <span>
                ⚠️ OCR read <strong>{formData.invoice_date.split("-").reverse().join("-")}</strong> (not today)
              </span>
              <button
                type="button"
                onClick={() => updateField("invoice_date", getTodayDateString())}
                className="shrink-0 font-bold underline cursor-pointer"
              >
                Use today
              </button>
            </div>
          )}
        </div>

        <div className="sm:col-span-2 space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-2 mt-4">
            <h3 className="text-base font-bold text-ink">Product Line Items</h3>
            <button
              type="button"
              onClick={addItem}
              className="rounded bg-primary/10 border border-primary/20 px-3 py-1.5 text-xs font-bold text-primary hover:bg-primary/20 transition-all"
            >
              ➕ Add Product Line
            </button>
          </div>

          <div className="overflow-x-auto rounded border border-border bg-card">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/30 text-muted-foreground font-semibold">
                  <th className="p-3 w-1/4">Product Name *</th>
                  <th className="p-3 w-1/4">Quantity (L/Units) *</th>
                  <th className="p-3 w-1/4">Rate (₹/Unit) *</th>
                  <th className="p-3 w-1/4">Line Total (₹) *</th>
                  <th className="p-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody>
                {formData.items.map((item: any, index: number) => {
                  const fuelErr = fieldErrors[`item_${index}_fuel_type`];
                  const qtyErr = fieldErrors[`item_${index}_quantity`];
                  const rateErr = fieldErrors[`item_${index}_rate`];
                  const amtErr = fieldErrors[`item_${index}_amount`];

                  return (
                    <tr key={index} className="border-b border-border hover:bg-muted/10">
                      <td className="p-3">
                        <select
                          className={`rounded border border-hairline bg-surface-2 px-3 py-2 text-sm text-ink w-full ${fuelErr ? "border-red-500" : ""}`}
                          value={item.fuel_type}
                          onChange={(e) => updateItem(index, "fuel_type", e.target.value)}
                        >
                          {FUEL_TYPES.map((type) => (
                            <option key={type} value={type}>
                              {type}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-3">
                        <input
                          type="number"
                          step="0.001"
                          className={`rounded border border-hairline bg-surface-2 px-3 py-2 text-sm text-ink w-full ${qtyErr ? "border-red-500" : ""}`}
                          value={item.quantity_liters || ""}
                          onChange={(e) => updateItem(index, "quantity_liters", Number(e.target.value))}
                        />
                      </td>
                      <td className="p-3">
                        <input
                          type="number"
                          step="0.01"
                          className={`rounded border border-hairline bg-surface-2 px-3 py-2 text-sm text-ink w-full ${rateErr ? "border-red-500" : ""}`}
                          value={item.rate_per_liter || ""}
                          onChange={(e) => updateItem(index, "rate_per_liter", Number(e.target.value))}
                        />
                      </td>
                      <td className="p-3">
                        <input
                          type="number"
                          step="0.01"
                          className={`rounded border border-hairline bg-surface-2 px-3 py-2 text-sm text-ink w-full ${amtErr ? "border-red-500" : ""}`}
                          value={item.total_amount || ""}
                          onChange={(e) => updateItem(index, "total_amount", Number(e.target.value))}
                        />
                      </td>
                      <td className="p-3 text-center">
                        <button
                          type="button"
                          onClick={() => removeItem(index)}
                          disabled={formData.items.length <= 1}
                          className="rounded p-2 text-red-600 hover:bg-red-50 disabled:opacity-30 disabled:hover:bg-transparent transition-colors flex items-center justify-center mx-auto min-w-[36px] min-h-[36px]"
                          title="Remove product line"
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5">
                            <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
                          </svg>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {fieldErrors.items && (
            <p className="text-sm text-red-600 font-semibold">{fieldErrors.items}</p>
          )}
        </div>

        <div>
          <label>Payment Mode *</label>

          <select
            className={inputClass("payment_mode")}
            value={formData.payment_mode}
            onChange={(e) =>
              updateField(
                "payment_mode",
                e.target.value
              )
            }
          >
            <option value="" className="bg-surface-2 text-ink">Select payment mode</option>

            {PAYMENT_MODES.map((mode) => (
              <option key={mode} value={mode} className="bg-surface-2 text-ink">
                {mode}
              </option>
            ))}
          </select>
          <FieldError field="payment_mode" />
        </div>

        {(formData.payment_mode === "UPI" ||
          formData.payment_mode === "BANK" ||
          formData.payment_mode === "CARD" ||
          formData.payment_mode === "SPLIT") && (
            <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-hairline bg-surface-2/60 p-3">
              {formData.payment_mode === "UPI" && (
                <UpiAccountSelect
                  value={ocrUpiUuid}
                  onChange={(u, linkedBank) => {
                    setOcrUpiUuid(u);
                    if (linkedBank) setOcrBankUuid(linkedBank);
                  }}
                />
              )}
              <BankAccountSelect
                value={ocrBankUuid}
                onChange={setOcrBankUuid}
                autoSelectDefault
                label="Linked Bank Account (HDFC / SBI)"
              />
            </div>
          )}

        <div
          className={`sm:col-span-2 rounded-[14px] border p-4 space-y-3 ${!amountConfirmed
            ? "border-[#92400E] bg-[#FEF3C7]/45"
            : "border-[#15803D]/35 bg-[#DCFCE7]/25"
            }`}
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* LEFT: Scanned/Handwritten Total — editable, always confirmed by human */}
            <div>
              <CheckLabel
                doubtful={isFieldDoubtful("total_amount", formData.total_amount)}
                label="4. Total Amount (₹) *"
              />
              <input
                type="number"
                step="0.01"
                className={inputClass(
                  "total_amount",
                  isFieldDoubtful("total_amount", formData.total_amount)
                )}
                value={formData.total_amount}
                onChange={(e) => {
                  setAmountConfirmed(false);
                  updateField("total_amount", Number(e.target.value));
                }}
              />
              <FieldError field="total_amount" />
              <label className="mt-2.5 flex items-center gap-2.5 text-sm font-bold text-[#111827] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={amountConfirmed}
                  onChange={(e) => {
                    setAmountConfirmed(e.target.checked);
                    setFieldErrors((prev) => {
                      const next = { ...prev };
                      delete next.amount_confirmed;
                      return next;
                    });
                  }}
                  className="h-5 w-5 accent-[#15803D]"
                />
                <span>Maine slip photo se ₹{totalAmount.toLocaleString("en-IN")} check kar liya</span>
              </label>
              <FieldError field="amount_confirmed" />
            </div>

            {/* RIGHT: Grand Total (Qty × Rate) — auto-computed, read-only */}
            <div>
              <label className="block text-sm font-semibold mb-1 text-[#4B5563]">
                Litres × Rate Hissab (Auto)
              </label>
              <div className="w-full rounded-[12px] border border-[#D1D5DB] bg-[#F5F6F8] px-4 py-3 text-base font-bold select-all flex items-center h-[48px] tabular-nums">
                ₹{grandTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </div>
              <div className="mt-1.5 space-y-1">
                {isMismatch && (
                  <p className="text-xs font-bold text-[#92400E] flex items-center gap-1">
                    ⚠ Please Check: Slip ₹{totalAmount.toLocaleString("en-IN")} vs Litres × Rate ₹{grandTotal.toLocaleString("en-IN")}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="sm:col-span-2">
          <label className="block text-sm font-semibold text-[#111827] mb-1">Remarks</label>

          <textarea
            rows={3}
            className="w-full rounded-[12px] border border-[#D1D5DB] bg-white px-4 py-3 text-sm text-[#111827]"
            value={formData.remarks}
            onChange={(e) =>
              updateField(
                "remarks",
                e.target.value
              )
            }
          />
        </div>

        <div className="sm:col-span-2 flex flex-col sm:flex-row gap-3 pt-1">
          <BigButton
            variant="primary"
            onClick={handleSave}
            loading={createMutation.isPending}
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

        {error && (
          <div className="sm:col-span-2">
            <StatusBanner tone="problem" title={error} />
          </div>
        )}
      </div>

      <InvoiceImageDialog
        open={showImage}
        onOpenChange={setShowImage}
        imageUrl={imageUrl}
        invoiceNumber={formData.invoice_number}
      />

      <ConfirmSheet
        open={showConfirmSave}
        onOpenChange={setShowConfirmSave}
        title="Save slip?"
        description={`${formData.customer_name || "Customer"} · ${formData.payment_mode} · ₹${Number(
          formData.total_amount
        ).toLocaleString("en-IN")}`}
        consequenceNote={
          isMismatch
            ? `⚠ Slip ₹${totalAmount.toLocaleString("en-IN")} aur Litres × Rate ₹${grandTotal.toLocaleString("en-IN")} alag hain.`
            : "Save karne ke baad galat hone par Slip list se delete ya reverse kar sakte hain."
        }
        tone={isMismatch ? "warning" : "good"}
        confirmLabel="Save Slip"
        loading={createMutation.isPending}
        onConfirm={handleConfirmSave}
      />
    </div>
  );
}
