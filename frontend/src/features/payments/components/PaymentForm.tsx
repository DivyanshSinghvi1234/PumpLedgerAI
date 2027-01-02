import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import api from "@/api/client";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";

import FormActions from "@/components/forms/FormActions";
import FormInput from "@/components/forms/FormInput";
import FormTextarea from "@/components/forms/FormTextarea";
import FormDatePicker from "@/components/forms/FormDatePicker";
import CustomerAutocomplete from "@/features/customers/components/CustomerAutocomplete";
import customerService from "@/features/customers/services/customerService";
import incomeService from "@/features/income/services/incomeService";
import ledgerService from "@/features/ledger/services/ledgerService";
import VehicleAutocomplete from "@/features/vehicles/components/VehicleAutocomplete";
import { getTodayDateString } from "@/lib/utils";
import { useWorkingDate } from "@/lib/workingDate";
import { numberToIndianWords } from "@/lib/formatters";

import type {
  CreatePaymentRequest,
  PaymentMode,
} from "../types/payment";

interface CustomerOption {
  label: string;
  value: string;
}

import BankAccountSelect from "@/components/common/BankAccountSelect";
import UpiAccountSelect from "@/components/common/UpiAccountSelect";
import { ConfirmSheet } from "@/components/common/ConfirmSheet";
import { StatusBanner } from "@/components/common/StatusBanner";
import { formatCurrency } from "@/lib/utils";

// Enum values mirror the backend (app/core/enums.py).
const PAYMENT_OPTIONS: { label: string; value: PaymentMode }[] = [
  { label: "Cash", value: "CASH" },
  { label: "UPI", value: "UPI" },
  { label: "Card", value: "CARD" },
  { label: "BPCL Card", value: "BPCL" },
  { label: "Bank Transfer", value: "BANK" },
  { label: "Split (Cash + Bank/UPI)", value: "SPLIT" },
  { label: "Credit", value: "CREDIT" },
];

const paymentSchema = z.object({
  customer_uuid: z.string().optional(),

  customer_name: z.string().optional(),

  // Optional previous pending due when creating a brand-new customer on the fly.
  opening_balance: z.coerce.number().min(0).optional(),

  // Optional interest collected alongside principal payment (posted as Interest Income).
  interest_amount: z.coerce.number().min(0).optional(),

  // Optional: scope FIFO allocation to one vehicle's vouchers.
  vehicle_uuid: z.string().optional(),

  vehicle_number: z.string().optional(),

  amount: z.coerce
    .number()
    .positive("Amount must be greater than 0"),

  payment_mode: z.enum(["CASH", "UPI", "CARD", "BPCL", "BANK", "CREDIT", "SPLIT"]),

  cash_amount: z.coerce.number().min(0).optional(),

  bank_amount: z.coerce.number().min(0).optional(),

  bank_account_uuid: z.string().optional(),

  payment_date: z
    .string()
    .min(1, "Payment date is required"),

  reference_number: z.string().optional(),

  remarks: z.string().optional(),
}).superRefine((val, ctx) => {
  if (!val.customer_uuid?.trim() && !val.customer_name?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["customer_name"],
      message: "Customer is required",
    });
  }
  if (val.payment_mode === "SPLIT") {
    const c = val.cash_amount ?? 0;
    const b = val.bank_amount ?? 0;
    if (Math.abs(c + b - val.amount) > 0.01) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bank_amount"],
        message: "Cash + Bank/UPI amount must equal Total Amount.",
      });
    }
  }
});


type PaymentFormData = z.output<typeof paymentSchema>;

type PaymentFormInput = z.input<typeof paymentSchema>;

interface Props {
  customerOptions: CustomerOption[];

  defaultValues?: Partial<PaymentFormData>;

  loading?: boolean;

  onCancel?(): void;

  onSubmit(
    data: CreatePaymentRequest
  ): void | Promise<void>;

  onSaved?(): void;
}

export default function PaymentForm({
  customerOptions,
  defaultValues,
  loading = false,
  onCancel,
  onSubmit,
  onSaved,
}: Props) {
  const [workingDate] = useWorkingDate();

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: {
      errors,
    },
  } = useForm<
    PaymentFormInput,
    unknown,
    PaymentFormData
  >({
    resolver: zodResolver(paymentSchema),

    defaultValues: {
      payment_mode: "CASH",
      payment_date: workingDate || getTodayDateString(),
      ...defaultValues,
    },
  });

  const customerName = watch("customer_name") ?? "";
  const customerUuid = watch("customer_uuid") ?? "";
  const vehicleNumber = watch("vehicle_number") ?? "";
  const paymentMode = watch("payment_mode");
  const totalAmt = Number(watch("amount") ?? 0);
  const cashPart = watch("cash_amount");
  const refNum = watch("reference_number") ?? "";
  const queryClient = useQueryClient();
  const [selectedUpiUuid, setSelectedUpiUuid] = useState("");
  const [customerBalance, setCustomerBalance] = useState<number | null>(null);
  const [dupRefWarning, setDupRefWarning] = useState<string | null>(null);
  const [pendingSubmit, setPendingSubmit] = useState<PaymentFormData | null>(null);
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const openingBal = Number(watch("opening_balance") ?? 0) || 0;
  const interestAmt = Number(watch("interest_amount") ?? 0) || 0;
  const isNewCustomer = !customerUuid && customerName.trim().length > 0;
  const effectiveBalance =
    customerBalance !== null ? customerBalance + openingBal : openingBal > 0 ? openingBal : null;

  // Fetch customer's live outstanding balance for Overpayment warning
  useEffect(() => {
    if (!customerUuid) {
      setCustomerBalance(null);
      return;
    }
    api.get(`/v1/customers/${customerUuid}`)
      .then((res) => setCustomerBalance(Number(res.data?.outstanding_balance ?? 0)))
      .catch(() => setCustomerBalance(null));
  }, [customerUuid]);

  // Auto-Fill Remainder in SPLIT mode: Bank/UPI = Total - Cash
  useEffect(() => {
    if (paymentMode === "SPLIT" && totalAmt > 0 && cashPart !== undefined && cashPart !== null) {
      const rem = Math.max(0, totalAmt - Number(cashPart || 0));
      setValue("bank_amount", Number(rem.toFixed(2)));
    }
  }, [paymentMode, totalAmt, cashPart]);

  // Real-Time Duplicate UTR / Reference Number Guard
  useEffect(() => {
    const trimmed = refNum.trim();
    if (trimmed.length < 4) {
      setDupRefWarning(null);
      return;
    }
    const t = setTimeout(() => {
      api.get("/v1/pipeline/check-duplicate", { params: { reference_number: trimmed } })
        .then((res) => {
          if (res.data?.duplicate_reference) {
            setDupRefWarning(`Duplicate UTR/Ref # detected: ${(res.data.matches || []).join(", ")}`);
          } else {
            setDupRefWarning(null);
          }
        })
        .catch(() => setDupRefWarning(null));
    }, 350);
    return () => clearTimeout(t);
  }, [refNum]);

  function buildPaymentConfirmSummary(
    custName: string,
    amt: number,
    mode: PaymentMode,
    balance: number | null
  ) {
    const modeLabel =
      mode === "CASH"
        ? "cash"
        : mode === "BANK"
          ? "bank"
          : mode;
    const paidFmt = formatCurrency(amt);
    if (balance === null) {
      return `Received ${paidFmt} (${modeLabel}) from ${custName || "Party"}.`;
    }
    const remaining = balance - amt;
    if (remaining < -0.01) {
      const adv = formatCurrency(Math.abs(remaining));
      return `Received ${paidFmt} (${modeLabel}) from ${custName || "Party"}. ${adv} will stay as advance. Confirm?`;
    }
    return `Received ${paidFmt} (${modeLabel}) from ${custName || "Party"}. Remaining due: ${formatCurrency(Math.max(0, remaining))}.`;
  }

  function submitForm(
    data: PaymentFormData
  ) {
    setPendingSubmit(data);
  }

  async function confirmPostPayment() {
    if (!pendingSubmit || creatingCustomer) return;
    const data = pendingSubmit;
    let targetCustomerUuid = data.customer_uuid?.trim() || "";
    if (!targetCustomerUuid) {
      const nameToCreate = data.customer_name?.trim() || "";
      if (!nameToCreate) {
        setPendingSubmit(null);
        toast.error("Customer is required");
        return;
      }
      setCreatingCustomer(true);
      try {
        const created = await customerService.createCustomer({
          name: nameToCreate,
          opening_balance:
            data.opening_balance && data.opening_balance > 0
              ? data.opening_balance
              : undefined,
        });
        targetCustomerUuid = created.uuid;
        queryClient.invalidateQueries({ queryKey: ["customers"] });
        toast.success(`Created customer "${created.name}"`);
      } catch (err: any) {
        toast.error(
          err?.response?.data?.detail ||
            err?.message ||
            "Could not create new customer."
        );
        return;
      } finally {
        setCreatingCustomer(false);
      }
    } else if (data.opening_balance && data.opening_balance > 0) {
      // Existing customer: record pre-existing backlog / direct credit before applying payment.
      setCreatingCustomer(true);
      try {
        await ledgerService.createAdjustment(targetCustomerUuid, {
          entry_type: "DEBIT_ADJUSTMENT",
          amount: data.opening_balance,
          entry_date: data.payment_date,
          remarks: "Previous backlog / opening due added with payment",
        });
        queryClient.invalidateQueries({ queryKey: ["customers"] });
        queryClient.invalidateQueries({ queryKey: ["customer-ledger", targetCustomerUuid] });
        toast.success(`Added ${formatCurrency(data.opening_balance)} backlog to ${data.customer_name || "customer"}`);
      } catch (err: any) {
        toast.error(
          err?.response?.data?.detail ||
            err?.message ||
            "Could not record previous backlog."
        );
        return;
      } finally {
        setCreatingCustomer(false);
      }
    }
    setPendingSubmit(null);
    await onSubmit({
      customer_uuid: targetCustomerUuid,
      amount: data.amount,
      payment_mode: data.payment_mode,
      cash_amount: data.payment_mode === "SPLIT" ? (data.cash_amount ?? 0) : null,
      bank_amount: data.payment_mode === "SPLIT" ? (data.bank_amount ?? 0) : null,
      bank_account_uuid: data.bank_account_uuid || null,
      payment_date: data.payment_date,
      reference_number: data.reference_number,
      remarks: data.remarks,
      vehicle_uuid: data.vehicle_uuid || null,
      vehicle_number: data.vehicle_number || null,
    });

    if (data.interest_amount && data.interest_amount > 0) {
      const interestMode =
        data.payment_mode === "SPLIT"
          ? data.bank_account_uuid
            ? "BANK"
            : "CASH"
          : data.payment_mode === "CREDIT"
            ? "CASH"
            : data.payment_mode;
      const resolvedName =
        data.customer_name?.trim() ||
        customerOptions.find((o) => o.value === targetCustomerUuid)?.label ||
        "Customer";
      try {
        await incomeService.createIncome({
          kind: "INCOME",
          income_date: data.payment_date,
          amount: data.interest_amount,
          category: "Interest Income",
          description: `Interest received — ${resolvedName}${data.reference_number ? ` (Ref: ${data.reference_number})` : ""}`,
          payment_mode: interestMode,
          bank_account_uuid:
            interestMode !== "CASH" ? data.bank_account_uuid || null : null,
        });
        queryClient.invalidateQueries({ queryKey: ["incomes"] });
        queryClient.invalidateQueries({ queryKey: ["incomes", "interest-index"] });
        queryClient.invalidateQueries({ queryKey: ["registerPayments"] });
        queryClient.invalidateQueries({ queryKey: ["upiSummary"] });
        queryClient.invalidateQueries({ queryKey: ["bank-accounts"] });
        queryClient.invalidateQueries({ queryKey: ["bank-accounts-summary"] });
        queryClient.invalidateQueries({ queryKey: ["daily-snapshot"] });
        queryClient.invalidateQueries({ queryKey: ["report-pnl"] });
        toast.success(`Recorded ${formatCurrency(data.interest_amount)} as Interest Income`);
      } catch (err: any) {
        toast.error(
          `Payment saved, but interest income failed: ${
            err?.response?.data?.detail || err?.message || "unknown error"
          }. Add it manually in Money/Register.`
        );
        return;
      }
    }
    onSaved?.();
  }


  return (
    <form
      onSubmit={handleSubmit(submitForm)}
      className="space-y-6"
    >

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

        <div className="col-span-1 sm:col-span-2">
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
                setValue("opening_balance", undefined);
              }
            }}
          />
        </div>

        {(isNewCustomer || Boolean(customerUuid)) && (
          <div className="col-span-1 sm:col-span-2 rounded-lg border border-amber-500/35 bg-amber-50/70 dark:bg-amber-950/20 p-3 space-y-1.5">
            <FormInput
              label={
                isNewCustomer
                  ? "Previous Pending Due / Opening Balance (₹, optional)"
                  : `Add Previous Backlog / Direct Credit (₹, optional${customerBalance !== null ? ` · Current due: ${formatCurrency(customerBalance)}` : ""})`
              }
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              placeholder={
                isNewCustomer
                  ? "e.g. 15000 owed before start date (leave 0 if none)"
                  : "e.g. 10000 old pending due not yet entered (leave 0 if none)"
              }
              error={errors.opening_balance?.message}
              {...register("opening_balance")}
            />
            <p className="text-[11px] text-amber-800 dark:text-amber-300">
              {isNewCustomer
                ? openingBal > 0 && totalAmt > 0
                  ? `Will create "${customerName.trim()}" with ${formatCurrency(openingBal)} due − ${formatCurrency(totalAmt)} paid = ${formatCurrency(Math.max(0, openingBal - totalAmt))} remaining${openingBal - totalAmt < 0 ? ` (${formatCurrency(totalAmt - openingBal)} advance)` : ""}.`
                  : `Will auto-create "${customerName.trim()}" on save. Enter their old pending balance if they owed money before this date.`
                : openingBal > 0 && totalAmt > 0
                  ? `Will add ${formatCurrency(openingBal)} backlog to "${customerName.trim()}" (new total due: ${formatCurrency((customerBalance ?? 0) + openingBal)}) − ${formatCurrency(totalAmt)} paid = ${formatCurrency(Math.max(0, (customerBalance ?? 0) + openingBal - totalAmt))} remaining${(customerBalance ?? 0) + openingBal - totalAmt < 0 ? ` (${formatCurrency(totalAmt - (customerBalance ?? 0) - openingBal)} advance)` : ""}.`
                  : "If this customer has an old pending balance not entered yet, type it here so it gets added before this payment (overdue stays ₹0 if paid in full)."}
            </p>
          </div>
        )}

        <div className="col-span-1 sm:col-span-2">
          <VehicleAutocomplete
            label="Vehicle (optional — scopes allocation)"
            value={vehicleNumber}
            error={errors.vehicle_uuid?.message}
            onChange={(number, vehicle) => {
              setValue("vehicle_number", number, {
                shouldValidate: true,
              });
              setValue("vehicle_uuid", vehicle?.uuid ?? "", {
                shouldValidate: true,
              });
              // Picking a vehicle pins the payment to its owning customer so
              // the FIFO allocation stays consistent.
              if (vehicle) {
                setValue("customer_name", vehicle.customer_name, {
                  shouldValidate: true,
                });
                setValue("customer_uuid", vehicle.customer_uuid, {
                  shouldValidate: true,
                });
              }
            }}
          />
        </div>

        <FormInput
          type="number"
          step="0.01"
          label="Amount (Principal)"
          required
          error={errors.amount?.message}
          {...register("amount")}
        />
        <FormInput
          type="number"
          step="0.01"
          min={0}
          label="Interest Collected (₹, optional)"
          placeholder="e.g. 5000 (posted as Interest Income)"
          error={errors.interest_amount?.message}
          {...register("interest_amount")}
        />
        {(totalAmt > 0 || interestAmt > 0) && (
          <div className="col-span-1 sm:col-span-2 -mt-3 text-[11px] text-ink-muted italic">
            {totalAmt > 0 ? numberToIndianWords(totalAmt) : ""}
            {interestAmt > 0 && (
              <span className="not-italic font-semibold text-emerald-700 dark:text-emerald-400">
                {totalAmt > 0 ? " · " : ""}
                + {formatCurrency(interestAmt)} Interest Income (Total collected: {formatCurrency(totalAmt + interestAmt)})
              </span>
            )}
          </div>
        )}

        {effectiveBalance !== null && totalAmt > effectiveBalance && (
          <div className="col-span-1 sm:col-span-2">
            <StatusBanner
              tone="warning"
              title={`${formatCurrency(totalAmt - effectiveBalance)} will stay as advance credit. Confirm?`}
              description={`Customer due${openingBal > 0 ? " (including backlog)" : ""} is ${formatCurrency(effectiveBalance)} — extra amount will be recorded as unallocated advance.`}
            />
          </div>
        )}

        {customerUuid && totalAmt > 0 && (
          <div className="col-span-1 sm:col-span-2">
            <StatusBanner
              tone={effectiveBalance !== null && totalAmt > effectiveBalance ? "warning" : "good"}
              title={buildPaymentConfirmSummary(customerName, totalAmt, paymentMode, effectiveBalance)}
              description="Older unpaid bills will be settled automatically in FIFO order."
            />
          </div>
        )}

        {dupRefWarning && (
          <div className="col-span-1 sm:col-span-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300 font-semibold">
            {dupRefWarning}
          </div>
        )}

        <div className="col-span-1 sm:col-span-2 space-y-2">
          <span className="block text-sm font-medium text-[#111827]">Payment Mode</span>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {PAYMENT_OPTIONS.map((opt) => {
              const active = paymentMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setValue("payment_mode", opt.value, { shouldValidate: true })}
                  className={`min-h-[48px] rounded-[12px] border px-2.5 text-sm font-bold transition cursor-pointer ${active
                    ? "bg-[#C2410C] text-white border-[#C2410C]"
                    : "bg-white text-[#111827] border-[#D1D5DB] hover:bg-[#FFF7ED]"
                    }`}
                >
                  {opt.value === "BANK" ? "Bank" : opt.value === "SPLIT" ? "Split" : opt.label}
                </button>
              );
            })}
          </div>
          <input type="hidden" {...register("payment_mode")} />
        </div>

        {(paymentMode === "SPLIT") && (
          <>
            <FormInput
              type="number"
              step="0.01"
              label="Cash Part (₹)"
              error={errors.cash_amount?.message}
              {...register("cash_amount")}
            />
            <FormInput
              type="number"
              step="0.01"
              label="Bank / UPI Part (₹)"
              error={errors.bank_amount?.message}
              {...register("bank_amount")}
            />
          </>
        )}

        {(paymentMode === "UPI" || paymentMode === "SPLIT") && (
          <div className="col-span-1 sm:col-span-2">
            <UpiAccountSelect
              value={selectedUpiUuid}
              onChange={(upiUuid, linkedBankUuid, acc) => {
                setSelectedUpiUuid(upiUuid);
                if (linkedBankUuid) {
                  setValue("bank_account_uuid", linkedBankUuid, { shouldValidate: true });
                }
                const currentRef = (watch("reference_number") || "").trim();
                const isHandleRef = /^(PHONEPE|PAYTM|GPAY|BHIM|UPI|OTHER):/i.test(currentRef);
                if (acc && (!currentRef || isHandleRef)) {
                  setValue("reference_number", `${acc.provider}:${acc.name}`);
                } else if (!acc && isHandleRef) {
                  setValue("reference_number", "");
                }
              }}
            />
          </div>
        )}

        {(paymentMode === "UPI" || paymentMode === "CARD" || paymentMode === "BPCL" || paymentMode === "BANK" || paymentMode === "SPLIT") && (
          <div className="col-span-1 sm:col-span-2">
            <BankAccountSelect
              value={watch("bank_account_uuid")}
              onChange={(uuid) => setValue("bank_account_uuid", uuid, { shouldValidate: true })}
            />
          </div>
        )}

        <FormDatePicker
          label="Payment Date"
          required
          error={errors.payment_date?.message}
          {...register("payment_date")}
        />


        <FormInput
          label="Reference Number"
          error={errors.reference_number?.message}
          {...register("reference_number")}
        />

      </div>

      <FormTextarea
        label="Remarks"
        rows={3}
        error={errors.remarks?.message}
        {...register("remarks")}
      />

      <FormActions
        loading={loading || creatingCustomer}
        onCancel={onCancel}
        submitLabel="Save Payment"
      />

      <ConfirmSheet
        open={Boolean(pendingSubmit)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setPendingSubmit(null);
        }}
        title="Confirm Payment"
        description={
          pendingSubmit
            ? buildPaymentConfirmSummary(
              pendingSubmit.customer_name || customerName,
              pendingSubmit.amount,
              pendingSubmit.payment_mode,
              isNewCustomer
                ? (pendingSubmit.opening_balance ?? 0)
                : customerBalance !== null
                  ? customerBalance + (pendingSubmit.opening_balance ?? 0)
                  : (pendingSubmit.opening_balance ?? 0) > 0
                    ? (pendingSubmit.opening_balance ?? 0)
                    : null
            )
            : ""
        }
        consequenceNote={
          isNewCustomer
            ? "This will create the new customer account first, then record the payment against it."
            : (pendingSubmit?.opening_balance ?? 0) > 0
              ? `This will add ${formatCurrency(pendingSubmit?.opening_balance ?? 0)} backlog to the customer ledger first, then record the payment.`
              : (pendingSubmit?.interest_amount ?? 0) > 0
                ? `${formatCurrency(pendingSubmit?.interest_amount ?? 0)} interest will be recorded separately as Interest Income so the customer balance stays exact (total collected: ${formatCurrency((pendingSubmit?.amount ?? 0) + (pendingSubmit?.interest_amount ?? 0))}).`
                : "Older credit bills will settle via FIFO. Any wrong entry can be reversed from the Payments list."
        }
        tone={
          pendingSubmit &&
          effectiveBalance !== null &&
          pendingSubmit.amount > effectiveBalance
            ? "warning"
            : "good"
        }
        confirmLabel="Confirm & Save"
        cancelLabel="Go back"
        loading={loading || creatingCustomer}
        onConfirm={confirmPostPayment}
      />
    </form>
  );
}
