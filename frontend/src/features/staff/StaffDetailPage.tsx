import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Banknote,
  CheckCircle2,
  Download,
  FileText,
  History,
  Lock,
  RotateCcw,
  Smartphone,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { extractApiError } from "@/api/client";
import { BankAccountSelect } from "@/components/common/BankAccountSelect";
import bankAccountService from "@/features/admin/services/bankAccountService";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import { formatCurrency, getTodayDateString } from "@/lib/utils";
import staffService, {
  formatLeftDate,
  type StaffLedgerEntry,
} from "./services/staffService";

export default function StaffDetailPage() {
  const { employeeUuid = "" } = useParams();
  const queryClient = useQueryClient();
  const { hasRole } = useCurrentUser();
  const isManager = hasRole("ADMIN", "MANAGER");
  const today = getTodayDateString();

  const [selectedDate, setSelectedDate] = useState(today);
  const [month, setMonth] = useState(() => today.slice(0, 7));

  // Typed inputs (4, 6, 7, 9)
  const [personalUpi, setPersonalUpi] = useState("0");
  const [expensesPaid, setExpensesPaid] = useState("0");
  const [expensesReason, setExpensesReason] = useState("");
  const [cashHandedOver, setCashHandedOver] = useState("0");
  const [countedCash, setCountedCash] = useState("");

  // Review / acknowledge / deduction / reversal
  const [reviewNote, setReviewNote] = useState("");
  const [ackNote, setAckNote] = useState("");
  const [confirmDeduct, setConfirmDeduct] = useState(false);
  const [reversalReason, setReversalReason] = useState("");

  // Money owed entry form
  const [entryDate, setEntryDate] = useState(today);
  const [entryType, setEntryType] = useState<StaffLedgerEntry["entry_type"]>("ADVANCE");
  const [entryAmount, setEntryAmount] = useState("");
  const [entryRemarks, setEntryRemarks] = useState("");

  // Salary config & flexible payout form (any date, any amount)
  const [editBaseSalary, setEditBaseSalary] = useState("0");
  const [editCommRate, setEditCommRate] = useState("0");
  const [payDate, setPayDate] = useState(today);
  const [payMonth, setPayMonth] = useState(() => today.slice(0, 7));
  const [payAmount, setPayAmount] = useState("");
  const [payMode, setPayMode] = useState<"CASH" | "BANK" | "UPI">("CASH");
  const [payBankUuid, setPayBankUuid] = useState("");
  const [payDeductOutstanding, setPayDeductOutstanding] = useState(false);
  const [payRemarks, setPayRemarks] = useState("");

  const { data: employee, isError: empError } = useQuery({
    queryKey: ["employee", employeeUuid],
    queryFn: () => staffService.getEmployee(employeeUuid),
    enabled: Boolean(employeeUuid),
  });

  const isManagerProfile = (employee?.role || "").toUpperCase() === "MANAGER";

  useEffect(() => {
    if (!employee) return;
    setEditBaseSalary(String(employee.base_salary ?? 0));
    setEditCommRate(String(employee.commission_rate_per_liter ?? 0));
    setPayAmount((prev) => (prev === "" && Number(employee.base_salary ?? 0) > 0 ? String(employee.base_salary) : prev));
  }, [employee]);

  const { data: upiAccounts = [] } = useQuery({
    queryKey: ["upi-accounts"],
    queryFn: () => bankAccountService.getUpiAccounts(),
    enabled: isManager && !isManagerProfile,
  });

  const updateUpiMutation = useMutation({
    mutationFn: (upiUuid: string) =>
      staffService.updateEmployee(employeeUuid, { upi_account_uuid: upiUuid || null }),
    onSuccess: () => {
      toast.success("UPI account updated");
      queryClient.invalidateQueries({ queryKey: ["employee", employeeUuid] });
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      queryClient.invalidateQueries({ queryKey: ["staff-daily-summary"] });
    },
    onError: (err) => toast.error(extractApiError(err, "Could not update UPI account")),
  });

  const updateSalaryMutation = useMutation({
    mutationFn: () =>
      staffService.updateEmployee(employeeUuid, {
        base_salary: Math.max(0, Number(editBaseSalary) || 0),
        commission_rate_per_liter: Math.max(0, Number(editCommRate) || 0),
      }),
    onSuccess: () => {
      toast.success("Salary updated");
      queryClient.invalidateQueries({ queryKey: ["employee", employeeUuid] });
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      queryClient.invalidateQueries({ queryKey: ["payroll-preview"] });
      queryClient.invalidateQueries({ queryKey: ["staff-ledger", employeeUuid] });
    },
    onError: (err) => toast.error(extractApiError(err, "Could not update salary")),
  });

  const paySalaryMutation = useMutation({
    mutationFn: () =>
      staffService.paySalary(employeeUuid, {
        billing_month: payMonth,
        payment_date: payDate,
        amount_override: Number(payAmount),
        payment_mode: payMode,
        bank_account_uuid: payMode !== "CASH" ? payBankUuid || null : null,
        deduct_outstanding: payDeductOutstanding,
        remarks: payRemarks.trim() || undefined,
      }),
    onSuccess: (res) => {
      toast.success(`Paid ${formatCurrency(res.net_paid)} salary on ${payDate.split("-").reverse().join("-")}`);
      setPayRemarks("");
      invalidateAll();
      queryClient.invalidateQueries({ queryKey: ["payroll-preview"] });
      queryClient.invalidateQueries({ queryKey: ["incomes"] });
      queryClient.invalidateQueries({ queryKey: ["bank-accounts"] });
      queryClient.invalidateQueries({ queryKey: ["bank-accounts-summary"] });
      queryClient.invalidateQueries({ queryKey: ["daily-snapshot"] });
    },
    onError: (err) => toast.error(extractApiError(err, "Could not record salary payment")),
  });

  const { data: record } = useQuery({
    queryKey: ["staff-daily-record", employeeUuid, selectedDate],
    queryFn: () => staffService.getDailyRecord(employeeUuid, selectedDate),
    enabled: Boolean(employeeUuid) && Boolean(employee) && !isManagerProfile,
  });

  const { data: history } = useQuery({
    queryKey: ["staff-daily-history", employeeUuid, month],
    queryFn: () => staffService.getDailyHistory(employeeUuid, month),
    enabled: Boolean(employeeUuid) && Boolean(employee) && !isManagerProfile,
  });

  const { data: ledger } = useQuery({
    queryKey: ["staff-ledger", employeeUuid],
    queryFn: () => staffService.getLedger(employeeUuid),
    enabled: Boolean(employeeUuid),
  });

  useEffect(() => {
    if (!record) return;
    setPersonalUpi(String(record.personal_upi_amount ?? 0));
    setExpensesPaid(String(record.cash_expenses_paid ?? 0));
    setExpensesReason(record.cash_expenses_reason ?? "");
    setCashHandedOver(String(record.cash_handed_over ?? 0));
    setCountedCash(record.counted_cash !== null && record.counted_cash !== undefined ? String(record.counted_cash) : "");
    setReviewNote(record.manager_review_note ?? "");
  }, [record]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["staff-daily-record", employeeUuid] });
    queryClient.invalidateQueries({ queryKey: ["staff-daily-history", employeeUuid] });
    queryClient.invalidateQueries({ queryKey: ["staff-daily-summary"] });
    queryClient.invalidateQueries({ queryKey: ["staff-ledger", employeeUuid] });
  };

  const saveTypedMutation = useMutation({
    mutationFn: () =>
      staffService.upsertDailyRecord(employeeUuid, selectedDate, {
        personal_upi_amount: Number(personalUpi) || 0,
        cash_expenses_paid: Number(expensesPaid) || 0,
        cash_expenses_reason: expensesReason.trim() || null,
        cash_handed_over: Number(cashHandedOver) || 0,
        counted_cash: countedCash !== "" ? Number(countedCash) : undefined,
      }),
    onSuccess: () => {
      toast.success("Daily money record saved");
      invalidateAll();
    },
    onError: (err) => toast.error(extractApiError(err, "Could not save daily record")),
  });

  const handoverMutation = useMutation({
    mutationFn: () =>
      staffService.submitHandover(employeeUuid, selectedDate, {
        amount: Number(cashHandedOver) || 0,
        cash_expenses_paid: Number(expensesPaid) || 0,
        cash_expenses_reason: expensesReason.trim() || undefined,
        personal_upi_amount: Number(personalUpi) || 0,
      }),
    onSuccess: () => {
      toast.success("Cash handover submitted for manager confirmation");
      invalidateAll();
    },
    onError: (err) => toast.error(extractApiError(err, "Could not submit handover")),
  });

  const reviewMutation = useMutation({
    mutationFn: () => staffService.addReview(employeeUuid, record!.record_uuid!, reviewNote.trim()),
    onSuccess: () => {
      toast.success("Review note saved");
      invalidateAll();
    },
    onError: (err) => toast.error(extractApiError(err, "Could not save review")),
  });

  const ackMutation = useMutation({
    mutationFn: () => staffService.acknowledge(employeeUuid, record!.record_uuid!, ackNote.trim()),
    onSuccess: () => {
      toast.success("Acknowledged");
      setAckNote("");
      invalidateAll();
    },
    onError: (err) => toast.error(extractApiError(err, "Could not acknowledge")),
  });

  const deductMutation = useMutation({
    mutationFn: () =>
      staffService.confirmShortageDeduction(employeeUuid, record!.record_uuid!, {
        confirm: true,
        remarks: reviewNote.trim() || undefined,
      }),
    onSuccess: () => {
      toast.success("Shortage posted to staff ledger");
      setConfirmDeduct(false);
      invalidateAll();
    },
    onError: (err) => toast.error(extractApiError(err, "Could not post shortage")),
  });

  const reverseMutation = useMutation({
    mutationFn: () =>
      staffService.reverseDailyRecord(employeeUuid, record!.record_uuid!, {
        reason: reversalReason.trim(),
        personal_upi_amount: Number(personalUpi) || 0,
        cash_expenses_paid: Number(expensesPaid) || 0,
        cash_expenses_reason: expensesReason.trim() || undefined,
        cash_handed_over: Number(cashHandedOver) || 0,
        counted_cash: countedCash !== "" ? Number(countedCash) : undefined,
      }),
    onSuccess: () => {
      toast.success("Reversing correction entry created");
      setReversalReason("");
      invalidateAll();
    },
    onError: (err) => toast.error(extractApiError(err, "Could not create reversing entry")),
  });

  const ledgerMutation = useMutation({
    mutationFn: () =>
      staffService.recordLedgerEntry(employeeUuid, {
        entry_date: entryDate,
        entry_type: entryType,
        amount: Number(entryAmount),
        remarks: entryRemarks.trim() || undefined,
      }),
    onSuccess: () => {
      toast.success("Ledger entry added");
      setEntryAmount("");
      setEntryRemarks("");
      invalidateAll();
    },
    onError: (err) => toast.error(extractApiError(err, "Could not add ledger entry")),
  });

  if (empError) {
    return (
      <div className="p-6 rounded-xl border border-rose-500/40 bg-rose-500/10 text-sm text-rose-700">
        You do not have permission to view this staff record, or it does not exist.
      </div>
    );
  }

  const leftFmt = formatLeftDate(employee?.left_date);
  const locked = Boolean(record?.is_day_locked);

  return (
    <div className="space-y-6 pb-8 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to={isManager ? "/dashboard/staff" : "/dashboard"}
            className="h-10 w-10 rounded-xl border border-hairline bg-surface-1 flex items-center justify-center text-ink shrink-0"
          >
            <ArrowLeft size={16} />
          </Link>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-ink truncate">{employee?.full_name || "Staff"}</h1>
              {employee && !employee.is_active && (
                <span className="rounded-full bg-slate-200 dark:bg-slate-700 px-2.5 py-0.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                  {leftFmt ? `Left on ${leftFmt}` : "Left"}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted mt-0.5">
              <span>{employee?.role}</span>
              {!isManagerProfile && isManager && upiAccounts.length > 0 ? (
                <select
                  aria-label="Assigned UPI account"
                  value={employee?.upi_account_uuid ?? ""}
                  disabled={updateUpiMutation.isPending}
                  onChange={(e) => updateUpiMutation.mutate(e.target.value)}
                  className="h-7 rounded-md border border-hairline bg-surface-1 px-2 text-[11px] font-medium text-ink"
                >
                  <option value="">No UPI assigned</option>
                  {upiAccounts.map((u) => (
                    <option key={u.uuid} value={u.uuid}>
                      {u.name} ({u.provider})
                    </option>
                  ))}
                </select>
              ) : !isManagerProfile && employee?.upi_account_name ? (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                  <Smartphone size={10} /> {employee.upi_account_name}
                </span>
              ) : null}
            </div>
          </div>
        </div>
        {!isManagerProfile && (
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="h-9 rounded-lg border border-hairline bg-surface-1 px-2.5 text-xs text-ink"
          />
        )}
      </div>

      {/* SALARY & PAYOUT (visible to Admin/Manager for all staff including Managers) */}
      {isManager && (
        <section className="rounded-2xl border border-hairline bg-surface-1 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-ink flex items-center gap-2">
              <Banknote size={16} className="text-emerald-600" /> Salary &amp; Payout
            </h2>
            <span className="text-xs font-mono font-bold text-ink-muted">
              Monthly: <strong className="text-ink">{formatCurrency(employee?.base_salary ?? 0)}</strong>
              {Number(employee?.commission_rate_per_liter ?? 0) > 0 && (
                <> · Comm: <strong className="text-ink">₹{employee?.commission_rate_per_liter}/L</strong></>
              )}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            <label className="space-y-1">
              <span className="text-ink-muted block font-semibold">Monthly Salary (₹)</span>
              <input
                type="number"
                min={0}
                step="0.01"
                value={editBaseSalary}
                onChange={(e) => setEditBaseSalary(e.target.value)}
                className="w-full h-10 rounded-lg border border-hairline bg-surface-2 px-3 font-mono text-ink"
              />
            </label>
            <label className="space-y-1">
              <span className="text-ink-muted block font-semibold">Commission (₹/L)</span>
              <input
                type="number"
                min={0}
                step="0.01"
                value={editCommRate}
                onChange={(e) => setEditCommRate(e.target.value)}
                className="w-full h-10 rounded-lg border border-hairline bg-surface-2 px-3 font-mono text-ink"
              />
            </label>
            <div className="flex items-end">
              <button
                type="button"
                disabled={updateSalaryMutation.isPending}
                onClick={() => updateSalaryMutation.mutate()}
                className="w-full h-10 rounded-lg border border-hairline bg-surface-2 hover:bg-surface-3 text-xs font-bold text-ink cursor-pointer disabled:opacity-40"
              >
                {updateSalaryMutation.isPending ? "Saving..." : "Save Salary"}
              </button>
            </div>
          </div>

          <div className="border-t border-hairline pt-3 space-y-3 text-xs">
            <p className="font-bold text-ink">Pay Salary (any date, any amount)</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <label className="space-y-1">
                <span className="text-ink-muted block font-semibold">Payment Date</span>
                <input
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full h-10 rounded-lg border border-hairline bg-surface-2 px-2.5 text-ink"
                />
              </label>
              <label className="space-y-1">
                <span className="text-ink-muted block font-semibold">For Month</span>
                <input
                  type="month"
                  value={payMonth}
                  onChange={(e) => setPayMonth(e.target.value)}
                  className="w-full h-10 rounded-lg border border-hairline bg-surface-2 px-2.5 text-ink"
                />
              </label>
              <label className="space-y-1">
                <span className="text-ink-muted block font-semibold">Amount (₹)</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="Enter amount"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full h-10 rounded-lg border border-hairline bg-surface-2 px-3 font-mono font-bold text-ink"
                />
              </label>
              <label className="space-y-1">
                <span className="text-ink-muted block font-semibold">Mode</span>
                <select
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value as "CASH" | "BANK" | "UPI")}
                  className="w-full h-10 rounded-lg border border-hairline bg-surface-2 px-2.5 text-ink"
                >
                  <option value="CASH">Cash</option>
                  <option value="BANK">Bank</option>
                  <option value="UPI">UPI</option>
                </select>
              </label>
            </div>
            {payMode !== "CASH" && (
              <BankAccountSelect
                value={payBankUuid}
                onChange={setPayBankUuid}
                label="Paid From Bank Account"
              />
            )}
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={payRemarks}
                onChange={(e) => setPayRemarks(e.target.value)}
                placeholder="Note (e.g. Partial salary / Advance payout)"
                className="flex-1 min-w-[180px] h-10 rounded-lg border border-hairline bg-surface-2 px-3 text-ink"
              />
              <button
                type="button"
                disabled={!(Number(payAmount) > 0) || paySalaryMutation.isPending}
                onClick={() => paySalaryMutation.mutate()}
                className="h-10 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 font-bold text-white cursor-pointer disabled:opacity-40"
              >
                {paySalaryMutation.isPending ? "Paying..." : "Pay Salary"}
              </button>
            </div>
            {(ledger?.outstanding_balance ?? 0) > 0 && (
              <label className="flex items-center gap-2 text-ink-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={payDeductOutstanding}
                  onChange={(e) => setPayDeductOutstanding(e.target.checked)}
                />
                Deduct outstanding advance/shortage ({formatCurrency(ledger?.outstanding_balance ?? 0)}) from this payout
              </label>
            )}
          </div>
        </section>
      )}

      {isManagerProfile ? (
        <div className="rounded-xl border border-hairline bg-surface-2/60 px-4 py-3 text-xs text-ink-muted">
          Shift cash handover records apply to forecourt operators/attendants, not Managers.
        </div>
      ) : (
        <>
          {/* SECTION 1: TODAY (10 items — NOT tabs) */}
      <section className="rounded-2xl border border-hairline bg-surface-1 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-ink flex items-center gap-2">
            1. Today ({selectedDate.split("-").reverse().join("-")})
            {locked && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                <Lock size={12} /> Locked
              </span>
            )}
          </h2>
          {record?.is_reversal && (
            <span className="text-xs font-semibold text-blue-600">
              Reversal: {record.reversal_reason}
            </span>
          )}
        </div>

        {/* Auto-computed fields (1, 2, 3, 5) — read-only */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            { label: "1. Cash collected", value: formatCurrency(record?.cash_collected ?? 0) },
            { label: "2. Station UPI", value: formatCurrency(record?.upi_station ?? 0) },
            { label: "3. Card received", value: formatCurrency(record?.card_received ?? 0) },
            {
              label: "5. Credit slips",
              value: `${record?.credit_slips_count ?? 0} (${formatCurrency(record?.credit_slips_amount ?? 0)})`,
            },
          ].map((item) => (
            <div key={item.label} className="rounded-xl bg-surface-2/80 border border-hairline p-3">
              <p className="text-[10px] font-semibold uppercase text-ink-muted">{item.label}</p>
              <p className="text-sm font-mono font-bold text-ink mt-0.5">{item.value}</p>
              <p className="text-[10px] text-ink-subtle">Auto from slips</p>
            </div>
          ))}
        </div>

        {/* Typed fields (4, 6, 7, 9) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <label className="space-y-1">
            <span className="font-semibold text-ink">4. Personal UPI (not handed over)</span>
            <input
              type="number"
              min={0}
              step="0.01"
              disabled={!isManager && locked}
              value={personalUpi}
              onChange={(e) => setPersonalUpi(e.target.value)}
              className="w-full h-10 rounded-lg border border-hairline bg-surface-2 px-3 font-mono text-ink"
            />
          </label>
          <label className="space-y-1">
            <span className="font-semibold text-ink">6. Cash expenses paid (₹)</span>
            <input
              type="number"
              min={0}
              step="0.01"
              disabled={!isManager && locked}
              value={expensesPaid}
              onChange={(e) => setExpensesPaid(e.target.value)}
              className="w-full h-10 rounded-lg border border-hairline bg-surface-2 px-3 font-mono text-ink"
            />
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span className="font-semibold text-ink">Expense reason</span>
            <input
              value={expensesReason}
              disabled={!isManager && locked}
              onChange={(e) => setExpensesReason(e.target.value)}
              placeholder="e.g. Generator oil / tea / cleaning"
              className="w-full h-10 rounded-lg border border-hairline bg-surface-2 px-3 text-ink"
            />
          </label>
          <label className="space-y-1">
            <span className="font-semibold text-ink">7. Cash handed to manager (₹)</span>
            <input
              type="number"
              min={0}
              step="0.01"
              disabled={locked}
              value={cashHandedOver}
              onChange={(e) => setCashHandedOver(e.target.value)}
              className="w-full h-10 rounded-lg border border-hairline bg-surface-2 px-3 font-mono text-ink"
            />
            {record?.handed_over_at && (
              <span className="text-[10px] text-ink-muted block">
                At {new Date(record.handed_over_at).toLocaleTimeString("en-IN", { timeStyle: "short" })}
                {record.received_by_name ? ` · Received by ${record.received_by_name}` : ""}
              </span>
            )}
          </label>
          {isManager && (
            <label className="space-y-1">
              <span className="font-semibold text-ink">9. Counted cash in hand (₹)</span>
              <input
                type="number"
                min={0}
                step="0.01"
                value={countedCash}
                onChange={(e) => setCountedCash(e.target.value)}
                placeholder="Manager counts at handover"
                className="w-full h-10 rounded-lg border border-hairline bg-surface-2 px-3 font-mono text-ink"
              />
            </label>
          )}
        </div>

        {/* Computed summary (8 & 10) */}
        <div className="grid grid-cols-2 gap-3 rounded-xl border border-hairline bg-surface-2 p-3">
          <div>
            <p className="text-[10px] font-semibold uppercase text-ink-muted">8. Expected cash</p>
            <p className="text-lg font-mono font-black text-ink">
              {formatCurrency(record?.expected_cash ?? 0)}
            </p>
            <p className="text-[10px] text-ink-subtle">Cash collected − expenses − handed over</p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase text-ink-muted">10. Difference</p>
            <p
              className={`text-lg font-mono font-black ${
                record?.difference == null
                  ? "text-ink-muted"
                  : record.difference < 0
                    ? "text-rose-600"
                    : record.difference > 0
                      ? "text-emerald-600"
                      : "text-ink"
              }`}
            >
              {record?.difference == null
                ? "Pending count"
                : `${record.difference >= 0 ? "+" : ""}${formatCurrency(record.difference)}`}
            </p>
            <p className="text-[10px] text-ink-subtle">Short (−) / Extra (+), never auto-deducted</p>
          </div>
        </div>

        {/* Action buttons */}
        {!locked && (
          <div className="flex flex-wrap gap-2">
            {isManager ? (
              <button
                type="button"
                disabled={saveTypedMutation.isPending}
                onClick={() => saveTypedMutation.mutate()}
                className="min-h-[44px] rounded-xl bg-[#C2410C] hover:bg-[#9A3412] px-4 text-xs font-bold text-white cursor-pointer"
              >
                {saveTypedMutation.isPending ? "Saving..." : "Save Daily Record"}
              </button>
            ) : (
              <button
                type="button"
                disabled={handoverMutation.isPending}
                onClick={() => handoverMutation.mutate()}
                className="min-h-[48px] w-full rounded-xl bg-[#C2410C] hover:bg-[#9A3412] px-4 text-sm font-bold text-white cursor-pointer"
              >
                Hand over cash
              </button>
            )}
          </div>
        )}

        {/* Locked-day reversing correction */}
        {isManager && locked && record?.record_uuid && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 text-xs">
            <p className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
              <RotateCcw size={13} /> Day is locked — create a reversing correction entry
            </p>
            <input
              value={reversalReason}
              onChange={(e) => setReversalReason(e.target.value)}
              placeholder="Reason for correction (required) *"
              className="w-full h-9 rounded-lg border border-amber-500/40 bg-white dark:bg-surface-1 px-3 text-ink"
            />
            <button
              type="button"
              disabled={reversalReason.trim().length < 2 || reverseMutation.isPending}
              onClick={() => reverseMutation.mutate()}
              className="h-9 rounded-lg bg-amber-600 text-white font-bold px-3 disabled:opacity-40 cursor-pointer"
            >
              Post Reversing Entry
            </button>
          </div>
        )}

        {/* Review, Acknowledge & Separate Shortage Deduction Confirmation */}
        {record?.record_uuid && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-hairline text-xs">
            {isManager && (
              <div className="space-y-2">
                <p className="font-bold text-ink">Manager review note</p>
                <input
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder="Add note on difference..."
                  className="w-full h-9 rounded-lg border border-hairline bg-surface-2 px-3 text-ink"
                />
                <button
                  type="button"
                  disabled={!reviewNote.trim() || reviewMutation.isPending}
                  onClick={() => reviewMutation.mutate()}
                  className="h-9 rounded-lg border border-hairline bg-surface-2 px-3 font-semibold text-ink cursor-pointer"
                >
                  Save Review Note
                </button>
              </div>
            )}

            <div className="space-y-2">
              <p className="font-bold text-ink flex items-center gap-1">
                <CheckCircle2 size={13} className={record.staff_acknowledged_at ? "text-emerald-600" : "text-ink-muted"} />
                Staff acknowledgment
              </p>
              {record.staff_acknowledged_at ? (
                <p className="text-emerald-700">
                  Acknowledged on {new Date(record.staff_acknowledged_at).toLocaleString("en-IN")}
                  {record.staff_ack_note ? ` — "${record.staff_ack_note}"` : ""}
                </p>
              ) : (
                <div className="flex gap-2">
                  <input
                    value={ackNote}
                    onChange={(e) => setAckNote(e.target.value)}
                    placeholder="Optional note..."
                    className="flex-1 h-9 rounded-lg border border-hairline bg-surface-2 px-3 text-ink"
                  />
                  <button
                    type="button"
                    disabled={ackMutation.isPending}
                    onClick={() => ackMutation.mutate()}
                    className="h-9 rounded-lg bg-emerald-600 text-white px-3 font-semibold cursor-pointer"
                  >
                    Acknowledge
                  </button>
                </div>
              )}
            </div>

            {isManager &&
              record.difference !== null &&
              record.difference < 0 &&
              !record.shortage_deduction_posted && (
                <div className="sm:col-span-2 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 space-y-2">
                  <label className="flex items-center gap-2 font-semibold text-rose-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmDeduct}
                      onChange={(e) => setConfirmDeduct(e.target.checked)}
                    />
                    Confirm deducting shortage of {formatCurrency(Math.abs(record.difference))} from salary ledger
                  </label>
                  <button
                    type="button"
                    disabled={!confirmDeduct || deductMutation.isPending}
                    onClick={() => deductMutation.mutate()}
                    className="h-9 rounded-lg bg-rose-600 text-white font-bold px-3 disabled:opacity-40 cursor-pointer"
                  >
                    Post Shortage Deduction
                  </button>
                </div>
              )}
          </div>
        )}
      </section>

      {/* SECTION 2: HISTORY (by day, month filter, CSV & PDF) */}
      <section className="rounded-2xl border border-hairline bg-surface-1 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-ink flex items-center gap-2">
            <History size={16} className="text-fuel-amber" /> 2. History
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="h-9 rounded-lg border border-hairline bg-surface-2 px-2.5 text-xs text-ink"
            />
            {employee && (
              <>
                <button
                  type="button"
                  onClick={() => staffService.exportMonthlyCsv(employee.uuid, employee.full_name, month)}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-hairline bg-surface-2 px-3 text-xs font-semibold text-ink cursor-pointer"
                >
                  <Download size={13} /> CSV
                </button>
                <button
                  type="button"
                  onClick={() => staffService.exportMonthlyPdf(employee.uuid, employee.full_name, month)}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-hairline bg-surface-2 px-3 text-xs font-semibold text-ink cursor-pointer"
                >
                  <FileText size={13} /> PDF
                </button>
              </>
            )}
          </div>
        </div>

        {(history?.rows ?? []).length === 0 ? (
          <p className="text-xs text-ink-muted">No records in {month}.</p>
        ) : (
          <div className="divide-y divide-hairline rounded-xl border border-hairline">
            {(history?.rows ?? []).map((r, i) => (
              <div
                key={`${r.record_date}-${r.record_uuid ?? i}`}
                className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5">
                  <p className="font-bold text-ink">
                    {r.record_date.split("-").reverse().join("-")}
                    {r.is_reversal && (
                      <span className="ml-2 rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] text-blue-700">
                        Reversal: {r.reversal_reason}
                      </span>
                    )}
                    {r.is_day_locked && (
                      <span className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-700">
                        Locked
                      </span>
                    )}
                  </p>
                  <p className="text-ink-muted">
                    Cash {formatCurrency(r.cash_collected)} · UPI {formatCurrency(r.upi_station)} · Exp {formatCurrency(r.expected_cash)}
                  </p>
                </div>
                <div className="text-right font-mono">
                  <p className="font-bold text-ink">
                    {r.counted_cash !== null ? `Counted ${formatCurrency(r.counted_cash)}` : "Pending count"}
                  </p>
                  {r.difference !== null && (
                    <p className={r.difference < 0 ? "text-rose-600" : "text-emerald-600"}>
                      {r.difference >= 0 ? "+" : ""}{formatCurrency(r.difference)}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
        </>
      )}

      {/* SECTION 3: MONEY OWED (advances, shortages, salary) */}
      <section className="rounded-2xl border border-hairline bg-surface-1 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-ink flex items-center gap-2">
            <Wallet size={16} className="text-fuel-amber" /> {isManagerProfile ? "Money owed" : "3. Money owed"}
          </h2>
          <p className="text-base font-mono font-black text-ink">
            Balance: {formatCurrency(ledger?.outstanding_balance ?? 0)}
          </p>
        </div>

        {isManager && (
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs">
            <input
              type="date"
              value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
              className="h-10 rounded-lg border border-hairline bg-surface-2 px-2.5 text-ink"
            />
            <select
              value={entryType}
              onChange={(e) => setEntryType(e.target.value as StaffLedgerEntry["entry_type"])}
              className="h-10 rounded-lg border border-hairline bg-surface-2 px-2.5 text-ink"
            >
              <option value="ADVANCE">Advance (+)</option>
              <option value="LOAN">Loan (+)</option>
              <option value="SHORTAGE">Shortage (+)</option>
              <option value="REPAYMENT">Repayment (−)</option>
              <option value="COMMISSION">Commission (−)</option>
            </select>
            <input
              type="number"
              min={0}
              placeholder="Amount (₹)"
              value={entryAmount}
              onChange={(e) => setEntryAmount(e.target.value)}
              className="h-10 rounded-lg border border-hairline bg-surface-2 px-3 font-mono text-ink"
            />
            <input
              placeholder="Remarks"
              value={entryRemarks}
              onChange={(e) => setEntryRemarks(e.target.value)}
              className="h-10 rounded-lg border border-hairline bg-surface-2 px-3 text-ink"
            />
            <button
              type="button"
              disabled={!entryAmount || Number(entryAmount) <= 0 || ledgerMutation.isPending}
              onClick={() => ledgerMutation.mutate()}
              className="h-10 rounded-lg bg-[#C2410C] text-white font-bold cursor-pointer disabled:opacity-40"
            >
              Add Entry
            </button>
          </div>
        )}

        {(ledger?.entries ?? []).length === 0 ? (
          <p className="text-xs text-ink-muted">No advances, shortages, or salary entries yet.</p>
        ) : (
          <div className="divide-y divide-hairline rounded-xl border border-hairline">
            {(ledger?.entries ?? []).map((e) => (
              <div key={e.uuid} className="p-3 flex items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-bold text-ink">{e.entry_type}</p>
                  <p className="text-ink-muted">{e.entry_date} {e.remarks ? `· ${e.remarks}` : ""}</p>
                </div>
                <span className={`font-mono font-bold ${Number(e.signed_amount) >= 0 ? "text-rose-600" : "text-emerald-600"}`}>
                  {Number(e.signed_amount) >= 0 ? "+" : ""}{formatCurrency(e.signed_amount)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
