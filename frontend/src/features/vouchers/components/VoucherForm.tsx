import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";

import settingService from "@/features/settings/services/settingService";
import type { LubricantItem } from "@/features/inventory/components/LubricantsTab";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import { StatusBanner } from "@/components/common/StatusBanner";

import FormActions from "@/components/forms/FormActions";
import FormInput from "@/components/forms/FormInput";
import FormSelect from "@/components/forms/FormSelect";
import FormTextarea from "@/components/forms/FormTextarea";
import FormDatePicker from "@/components/forms/FormDatePicker";
import BankAccountSelect from "@/components/common/BankAccountSelect";
import UpiAccountSelect from "@/components/common/UpiAccountSelect";
import CustomerAutocomplete from "@/features/customers/components/CustomerAutocomplete";
import VehicleAutocomplete from "@/features/vehicles/components/VehicleAutocomplete";
import api from "@/api/client";
import { getTodayDateString } from "@/lib/utils";
import { enqueueOfflineTransaction } from "@/lib/offlineQueue";
import { toast } from "sonner";
import { useVoucherSuggestion } from "../hooks/useVoucherSuggestion";
import VoucherSuggestionBanner from "./VoucherSuggestionBanner";



import type {
  CreateVoucherRequest,
  FuelType,
  PaymentMode,
} from "@/types/voucher";

// Enum values mirror the backend (app/core/enums.py).
const FUEL_OPTIONS: { label: string; value: FuelType }[] = [
  { label: "Petrol", value: "PETROL" },
  { label: "Speed", value: "SPEED" },
  { label: "Diesel", value: "DIESEL" },
  { label: "Lubricant", value: "LUBRICANT" },
];

const PAYMENT_OPTIONS: { label: string; value: PaymentMode }[] = [
  { label: "Cash", value: "CASH" },
  { label: "UPI", value: "UPI" },
  { label: "Card", value: "CARD" },
  { label: "BPCL Card", value: "BPCL" },
  { label: "Bank Transfer", value: "BANK" },
  { label: "Credit", value: "CREDIT" },
  { label: "Split (Multi-Payment)", value: "SPLIT" },
];


const voucherSchema = z
  .object({
    invoice_number: z
      .string()
      .min(1, "Invoice number is required"),

    invoice_date: z
      .string()
      .min(1, "Invoice date is required"),

    vehicle_number: z.string().optional().or(z.literal("")),

    customer_name: z.string().optional(),

    customer_uuid: z.string().optional(),

    employee_uuid: z.string().optional(),

    fuel_type: z.enum(["PETROL", "SPEED", "DIESEL", "LUBRICANT"]),

    quantity_liters: z.coerce
      .number()
      .positive("Quantity must be greater than 0"),

    rate_per_liter: z.coerce
      .number()
      .positive("Rate must be greater than 0"),

    total_amount: z.coerce
      .number()
      .positive("Total must be greater than 0"),

    payment_mode: z.enum(["CASH", "UPI", "CARD", "BPCL", "BANK", "CREDIT", "SPLIT"]),

    bank_account_uuid: z.string().optional(),

    override_credit_limit: z.boolean().optional(),

    cash_amount: z.coerce.number().min(0).optional(),
    upi_amount: z.coerce.number().min(0).optional(),
    card_amount: z.coerce.number().min(0).optional(),
    credit_amount: z.coerce.number().min(0).optional(),

    remarks: z.string().optional(),
    edit_reason: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    // 1. Amount mismatch check (Quantity * Rate matches Total within ₹1)
    if (data.quantity_liters && data.rate_per_liter && data.total_amount) {
      const expected = data.quantity_liters * data.rate_per_liter;
      if (Math.abs(expected - data.total_amount) > 1.0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Total amount doesn't match Quantity x Rate (expected: ₹${expected.toFixed(2)})`,
          path: ["total_amount"],
        });
      }
    }

    // 2. Split payment validation
    if (data.payment_mode === "SPLIT") {
      const cash = Number(data.cash_amount || 0);
      const upi = Number(data.upi_amount || 0);
      const card = Number(data.card_amount || 0);
      const credit = Number(data.credit_amount || 0);
      const sum = cash + upi + card + credit;
      const total = Number(data.total_amount || 0);

      if (Math.abs(sum - total) > 0.05) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Sum of split amounts (₹${sum.toFixed(2)}) must equal Total Amount (₹${total.toFixed(2)})`,
          path: ["cash_amount"],
        });
      }
    }
  });

type VoucherFormData = z.output<typeof voucherSchema>;

type VoucherFormInput = z.input<typeof voucherSchema>;

interface Props {
  defaultValues?: Partial<VoucherFormData>;

  /** If the currently attached attendant has left, keep showing their name. */
  assignedEmployeeLabel?: string | null;

  loading?: boolean;

  onCancel?(): void;

  onSubmit(
    data: CreateVoucherRequest,
    editReason?: string
  ): void | Promise<void>;
}

export default function VoucherForm({
  defaultValues,
  assignedEmployeeLabel,
  loading = false,
  onCancel,
  onSubmit,
}: Props) {

  const queryClient = useQueryClient();
  const { hasRole } = useCurrentUser();
  const canOverrideLimit = hasRole("ADMIN", "MANAGER");
  const [overrideReason, setOverrideReason] = useState("");
  const [selectedLubeId, setSelectedLubeId] = useState("");

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: {
      errors,
      dirtyFields,
    },
  } = useForm<
    VoucherFormInput,
    unknown,
    VoucherFormData
  >({
    resolver: zodResolver(voucherSchema),

    defaultValues: {
      fuel_type: "PETROL",
      payment_mode: "CASH",
      cash_amount: 0,
      upi_amount: 0,
      card_amount: 0,
      credit_amount: 0,
      invoice_date: getTodayDateString(),
      ...defaultValues,
    },
  });

  const customerName = watch("customer_name") ?? "";
  const customerUuid = watch("customer_uuid") ?? "";
  const vehicleNumber = watch("vehicle_number") ?? "";
  const invoiceDate = watch("invoice_date") ?? "";
  const fuelType = watch("fuel_type");

  const paymentMode = watch("payment_mode");
  const [selectedUpiUuid, setSelectedUpiUuid] = useState("");
  const qty = watch("quantity_liters") ?? 0;
  const rate = watch("rate_per_liter") ?? 0;
  const totalAmount = watch("total_amount") ?? 0;

  const { data: lubeItemsRaw } = useQuery({
    queryKey: ["settings", "lubricant_inventory"],
    queryFn: () => settingService.getSetting<LubricantItem[]>("lubricant_inventory"),
    enabled: fuelType === "LUBRICANT",
  });
  const lubeItems = lubeItemsRaw ?? [];

  const { data: employeesRaw } = useQuery({
    queryKey: ["employees", "active-picker"],
    queryFn: async () => {
      const res = await api.get<{ uuid: string; full_name: string; role: string }[]>("/v1/employees");
      return res.data ?? [];
    },
    enabled: canOverrideLimit,
    staleTime: 60_000,
  });
  const activeEmployees = employeesRaw ?? [];
  const currentEmpUuid = watch("employee_uuid") ?? "";
  const assignedMissing =
    Boolean(currentEmpUuid) &&
    !activeEmployees.some((e) => e.uuid === currentEmpUuid);

  const isEditMode = Boolean(defaultValues && defaultValues.invoice_number);
  const [autoNotes, setAutoNotes] = useState<string[]>([]);
  const lastVehicleRef = useRef<string>("");

  const { suggestion } = useVoucherSuggestion(
    {
      vehicle_number: vehicleNumber,
      customer_uuid: customerUuid || null,
      customer_name: customerName || null,
      fuel_type: fuelType,
      quantity_liters: Number(qty) > 0 ? Number(qty) : null,
      total_amount: Number(totalAmount) > 0 ? Number(totalAmount) : null,
      invoice_date: invoiceDate || null,
    },
    !isEditMode
  );

  useEffect(() => {
    if (!suggestion || isEditMode) return;
    const notes: string[] = [];

    const vehicleChanged = vehicleNumber.trim() !== lastVehicleRef.current;
    if (vehicleChanged) {
      lastVehicleRef.current = vehicleNumber.trim();
    }

    if (
      suggestion.customer_uuid &&
      suggestion.customer_name &&
      suggestion.customer_confidence >= 0.8 &&
      (!customerUuid || vehicleChanged)
    ) {
      setValue("customer_uuid", suggestion.customer_uuid, { shouldValidate: true });
      setValue("customer_name", suggestion.customer_name, { shouldValidate: true });
      notes.push(`Customer: ${suggestion.customer_name}`);
    }

    if (
      suggestion.fuel_type &&
      suggestion.fuel_type_confidence >= 0.8 &&
      !dirtyFields.fuel_type
    ) {
      setValue("fuel_type", suggestion.fuel_type, { shouldValidate: true });
      notes.push(`Fuel: ${suggestion.fuel_type}`);
    }

    if (
      suggestion.rate_per_liter &&
      Number(suggestion.rate_per_liter) > 0 &&
      !dirtyFields.rate_per_liter
    ) {
      const nextRate = Number(suggestion.rate_per_liter);
      setValue("rate_per_liter", nextRate, { shouldValidate: true });
      notes.push(`Rate: ₹${nextRate}`);
      if (Number(qty) > 0 && !dirtyFields.total_amount) {
        setValue("total_amount", Number((Number(qty) * nextRate).toFixed(2)), {
          shouldValidate: true,
        });
      }
    }

    if (
      suggestion.payment_mode &&
      suggestion.payment_mode_confidence >= 0.8 &&
      !dirtyFields.payment_mode
    ) {
      setValue("payment_mode", suggestion.payment_mode, { shouldValidate: true });
      notes.push(`Mode: ${suggestion.payment_mode}`);
    }

    setAutoNotes(notes);
  }, [
    suggestion,
    isEditMode,
    vehicleNumber,
    customerUuid,
    qty,
    dirtyFields.fuel_type,
    dirtyFields.rate_per_liter,
    dirtyFields.total_amount,
    dirtyFields.payment_mode,
    setValue,
  ]);

  const cashAmt = watch("cash_amount") ?? 0;
  const upiAmt = watch("upi_amount") ?? 0;
  const cardAmt = watch("card_amount") ?? 0;
  const creditAmt = watch("credit_amount") ?? 0;

  const allocatedTotal = Number((Number(cashAmt) + Number(upiAmt) + Number(cardAmt) + Number(creditAmt)).toFixed(2));
  const unallocatedAmount = Number((Number(totalAmount) - allocatedTotal).toFixed(2));

  const expectedAmount = Number((Number(qty) * Number(rate)).toFixed(2));
  const diff = Number(Math.abs(Number(totalAmount) - expectedAmount).toFixed(2));
  const isMismatch = Number(qty) > 0 && Number(rate) > 0 && diff > 0.05;

  const isVehicleFormatNonStandard = (() => {

    if (!vehicleNumber || !vehicleNumber.trim()) return false;
    const cleaned = vehicleNumber.replace(/[\s\-.]+/g, "").toUpperCase();
    const pattern = /^(?:[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}|\d{2}BH\d{4}[A-Z]{1,2})$/;
    return !pattern.test(cleaned);
  })();


  function submitForm(
    data: VoucherFormData
  ) {

    if (data.override_credit_limit && !canOverrideLimit) {
      toast.error("Ask Manager for Approval — only Manager/Admin can override credit limits.");
      return;
    }
    if (data.override_credit_limit && !overrideReason.trim()) {
      toast.error("Please enter a reason for overriding the credit limit.");
      return;
    }

    // Empty string from the "None" option → no linked customer.
    const mergedRemarks =
      data.override_credit_limit && overrideReason.trim()
        ? `${data.remarks ? `${data.remarks.trim()} | ` : ""}Limit override: ${overrideReason.trim()}`
        : data.remarks;

    const { edit_reason, override_credit_limit, ...rest } = data;
    const payload: CreateVoucherRequest = {
      ...rest,
      remarks: mergedRemarks,
      ...(!isEditMode && canOverrideLimit && override_credit_limit
        ? { override_credit_limit: true }
        : {}),
      customer_uuid: data.customer_uuid || null,
      employee_uuid: data.employee_uuid || null,
      bank_account_uuid:
        (data.payment_mode === "BANK" || data.payment_mode === "UPI" || data.payment_mode === "CARD" || data.payment_mode === "BPCL" || data.payment_mode === "SPLIT") && data.bank_account_uuid
          ? data.bank_account_uuid
          : null,
    };

    if (!navigator.onLine) {
      const item = enqueueOfflineTransaction(
        "VOUCHER",
        "/v1/vouchers",
        payload,
        `Fuel Slip #${payload.invoice_number}`
      );
      toast.info(`Phone mein saved (${item.id.substring(0, 14)}...). Net aane par server par jayega.`);
      if (onCancel) onCancel();
      return;
    }

    if (fuelType === "LUBRICANT" && selectedLubeId && lubeItems.length > 0) {
      const updatedLubes = lubeItems.map((item) =>
        item.id === selectedLubeId
          ? { ...item, stock_qty: Math.max(0, item.stock_qty - Number(data.quantity_liters || 0)) }
          : item
      );
      settingService.saveSetting("lubricant_inventory", updatedLubes).then(() => {
        queryClient.invalidateQueries({ queryKey: ["settings", "lubricant_inventory"] });
      }).catch(() => { });
    }

    return onSubmit(payload, edit_reason);
  }



  function handleInvalid(formErrors: Record<string, { message?: string }>) {
    const firstMsg = Object.values(formErrors).find((e) => e?.message)?.message;
    toast.error(firstMsg || "Please check the highlighted fields before saving.");
  }

  return (
    <form
      onSubmit={handleSubmit(submitForm, handleInvalid)}
      className="space-y-6"
    >
      <VoucherSuggestionBanner
        suggestion={suggestion}
        autoAppliedNotes={autoNotes}
        onPickFuzzyCustomer={(cand) => {
          setValue("customer_uuid", cand.customer_uuid, { shouldValidate: true });
          setValue("customer_name", cand.customer_name, { shouldValidate: true });
        }}
      />

      {suggestion?.warnings?.some((w) => w.type === "CREDIT_LIMIT_EXCEEDED") && (
        canOverrideLimit ? (
          <div className="rounded-xl border border-[#B91C1C]/35 bg-[#FEE2E2]/50 p-3 space-y-2">
            <label className="flex items-center gap-2 text-xs font-bold text-[#B91C1C] cursor-pointer">
              <input type="checkbox" {...register("override_credit_limit")} />
              Manager Override (Allow credit above limit)
            </label>
            <input
              type="text"
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder="Enter reason (e.g. Approved by owner over call)"
              className="w-full min-h-[40px] rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm text-[#111827]"
            />
          </div>
        ) : (
          <StatusBanner
            tone="problem"
            title="Ask Manager for Approval"
            description="Party credit limit has been reached. Please ask a Manager or Admin to approve."
          />
        )
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

        <FormInput
          label="Invoice Number"
          required
          error={errors.invoice_number?.message}
          {...register("invoice_number")}
        />

        <FormDatePicker
          label="Invoice Date"
          required
          error={errors.invoice_date?.message}
          {...register("invoice_date")}
        />

        <CustomerAutocomplete
          value={customerName}
          customerUuid={customerUuid || null}
          error={
            errors.customer_name?.message ??
            errors.customer_uuid?.message
          }
          onChange={(name, uuid) => {
            setValue("customer_name", name, {
              shouldValidate: true,
            });
            setValue("customer_uuid", uuid ?? "", {
              shouldValidate: true,
            });
            if (uuid) {
              setValue("payment_mode", "CREDIT", {
                shouldValidate: true,
              });
            }
          }}
        />

        <div>
          <VehicleAutocomplete
            value={vehicleNumber}
            error={errors.vehicle_number?.message}
            onChange={(number, vehicle) => {
              setValue("vehicle_number", number, {
                shouldValidate: true,
              });
              if (vehicle) {
                setValue("customer_name", vehicle.customer_name, {
                  shouldValidate: true,
                });
                setValue("customer_uuid", vehicle.customer_uuid, {
                  shouldValidate: true,
                });
                setValue("payment_mode", "CREDIT", {
                  shouldValidate: true,
                });
              }
            }}
          />
          {isVehicleFormatNonStandard && (
            <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400 font-medium">
              ⚠️ Non-standard vehicle format (will still save)
            </p>
          )}
        </div>

        <FormSelect
          label="Fuel Type"
          options={FUEL_OPTIONS}
          error={errors.fuel_type?.message}
          {...register("fuel_type")}
        />

        {fuelType === "LUBRICANT" && lubeItems.length > 0 && (
          <div>
            <label className="block text-sm font-medium text-ink mb-1">
              Lubricant / DEF SKU (Auto-Deduct Stock)
            </label>
            <select
              value={selectedLubeId}
              onChange={(e) => {
                const id = e.target.value;
                setSelectedLubeId(id);
                const sku = lubeItems.find((i) => i.id === id);
                if (sku) {
                  setValue("rate_per_liter", sku.unit_price, { shouldValidate: true, shouldDirty: true });
                  const currentQty = Number(qty || 1);
                  if (currentQty > 0) {
                    setValue("total_amount", Number((currentQty * sku.unit_price).toFixed(2)), {
                      shouldValidate: true,
                      shouldDirty: true,
                    });
                  }
                  if (!watch("remarks")) {
                    setValue("remarks", `Lube SKU: ${sku.name}`);
                  }
                }
              }}
              className="w-full rounded-md border border-hairline bg-surface-2 px-3 py-2 text-sm text-ink"
            >
              <option value="">-- Optional: Pick Lube/DEF SKU --</option>
              {lubeItems.map((sku) => (
                <option key={sku.id} value={sku.id}>
                  {sku.name} (Stock: {sku.stock_qty} · ₹{sku.unit_price})
                </option>
              ))}
            </select>
          </div>
        )}

        <FormSelect
          label="Payment Mode"
          options={PAYMENT_OPTIONS}
          error={errors.payment_mode?.message}
          {...register("payment_mode")}
        />

        <div>
          <label className="block text-sm font-medium text-ink mb-1">
            Attendant (Optional)
          </label>
          <select
            {...register("employee_uuid")}
            className="w-full min-h-[40px] rounded-md border border-hairline bg-surface-2 px-3 py-2 text-sm text-ink"
          >
            <option value="">-- Unassigned --</option>
            {assignedMissing && currentEmpUuid && (
              <option value={currentEmpUuid}>
                {assignedEmployeeLabel || "Former Staff"}
              </option>
            )}
            {activeEmployees.map((emp) => (
              <option key={emp.uuid} value={emp.uuid}>
                {emp.full_name} ({emp.role})
              </option>
            ))}
          </select>
        </div>

        {(paymentMode === "UPI" || paymentMode === "SPLIT") && (
          <div className="sm:col-span-2">
            <UpiAccountSelect
              value={selectedUpiUuid}
              onChange={(upiUuid, linkedBankUuid) => {
                setSelectedUpiUuid(upiUuid);
                if (linkedBankUuid) {
                  setValue("bank_account_uuid", linkedBankUuid);
                }
              }}
            />
          </div>
        )}

        {(paymentMode === "BANK" || paymentMode === "UPI" || paymentMode === "CARD" || paymentMode === "BPCL" || paymentMode === "SPLIT") && (
          <div className="sm:col-span-2">
            <BankAccountSelect
              value={watch("bank_account_uuid")}
              onChange={(uuid) => setValue("bank_account_uuid", uuid)}
              label="Credited Bank Account (e.g. HDFC / SBI — Optional)"
            />
          </div>
        )}

        <FormInput
          type="number"
          step="0.001"
          label="Quantity (Liters)"
          required
          error={errors.quantity_liters?.message}
          {...register("quantity_liters")}
        />

        <FormInput
          type="number"
          step="0.01"
          label="Rate / Liter"
          required
          error={errors.rate_per_liter?.message}
          {...register("rate_per_liter")}
        />

        <div>
          <FormInput
            type="number"
            step="0.01"
            label="Total Amount"
            required
            error={errors.total_amount?.message}
            {...register("total_amount")}
          />
          {isMismatch && (
            <p className="mt-1.5 text-xs font-semibold text-amber-500">
              ⚠️ Amount Mismatch: Calculated expected amount is ₹{expectedAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })} (Difference: ₹{diff.toLocaleString("en-IN", { minimumFractionDigits: 2 })}).
            </p>
          )}
        </div>

        {paymentMode === "SPLIT" && (
          <div className="sm:col-span-2 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700 pb-2">
              <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                💳 Split Payment Breakdown
              </h4>
              <div className="flex items-center gap-3 text-xs font-medium">
                <span className="text-slate-500 dark:text-slate-400">Total: ₹{Number(totalAmount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span>
                <span className={Math.abs(unallocatedAmount) < 0.05 ? "text-emerald-600 dark:text-emerald-400 font-bold" : "text-amber-600 dark:text-amber-400 font-bold"}>
                  Allocated: ₹{allocatedTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </span>
                {Math.abs(unallocatedAmount) >= 0.05 && (
                  <span className="text-rose-600 dark:text-rose-400 font-semibold">
                    ({unallocatedAmount > 0 ? `₹${unallocatedAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })} remaining` : `₹${Math.abs(unallocatedAmount).toLocaleString("en-IN", { minimumFractionDigits: 2 })} over allocated`})
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <FormInput
                type="number"
                step="0.01"
                label="Cash Portion (₹)"
                error={errors.cash_amount?.message}
                {...register("cash_amount")}
              />
              <FormInput
                type="number"
                step="0.01"
                label="UPI Portion (₹)"
                error={errors.upi_amount?.message}
                {...register("upi_amount")}
              />
              <FormInput
                type="number"
                step="0.01"
                label="Card Portion (₹)"
                error={errors.card_amount?.message}
                {...register("card_amount")}
              />
              <FormInput
                type="number"
                step="0.01"
                label="Credit Portion (₹)"
                error={errors.credit_amount?.message}
                {...register("credit_amount")}
              />
            </div>

            {unallocatedAmount > 0 && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500 font-medium">Quick Fill:</span>
                <button
                  type="button"
                  onClick={() => setValue("cash_amount", Number((Number(cashAmt) + unallocatedAmount).toFixed(2)), { shouldValidate: true })}
                  className="px-2.5 py-1 rounded bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 font-medium hover:bg-emerald-200 transition-colors"
                >
                  + Add ₹{unallocatedAmount} to Cash
                </button>
                <button
                  type="button"
                  onClick={() => setValue("upi_amount", Number((Number(upiAmt) + unallocatedAmount).toFixed(2)), { shouldValidate: true })}
                  className="px-2.5 py-1 rounded bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 font-medium hover:bg-blue-200 transition-colors"
                >
                  + Add ₹{unallocatedAmount} to UPI
                </button>
              </div>
            )}
          </div>
        )}


      </div>

      <FormTextarea
        label="Remarks"
        rows={3}
        error={errors.remarks?.message}
        {...register("remarks")}
      />

      {isEditMode && (
        <FormInput
          label="Edit Reason (Audit Log — Optional)"
          placeholder="e.g. Wrong quantity read by OCR / updated attendant"
          error={errors.edit_reason?.message}
          {...register("edit_reason")}
        />
      )}

      <FormActions
        loading={loading}
        onCancel={onCancel}
        submitLabel="Save Voucher"
      />

    </form>
  );
}
