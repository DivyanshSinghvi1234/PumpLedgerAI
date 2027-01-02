import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Banknote, CheckCircle2, Save } from "lucide-react";
import { toast } from "sonner";

import { extractApiError } from "@/api/client";
import BankAccountSelect from "@/components/common/BankAccountSelect";
import { formatCurrency, getTodayDateString } from "@/lib/utils";
import { useWorkingDate } from "@/lib/workingDate";
import staffService, {
  type EmployeeItem,
  type StaffPayrollPreview,
} from "../services/staffService";

interface Props {
  employees: EmployeeItem[];
  payroll: StaffPayrollPreview | undefined;
  billingMonth: string;
  onBillingMonthChange: (month: string) => void;
  payoutMode: "CASH" | "BANK" | "UPI";
  onPayoutModeChange: (mode: "CASH" | "BANK" | "UPI") => void;
  payoutBankUuid: string;
  onPayoutBankUuidChange: (uuid: string) => void;
  onRefresh: () => void;
}

type PayKind = "FULL" | "PART";

export default function SalaryPayrollTab({
  employees,
  payroll,
  billingMonth,
  onBillingMonthChange,
  payoutMode,
  onPayoutModeChange,
  payoutBankUuid,
  onPayoutBankUuidChange,
  onRefresh,
}: Props) {
  const queryClient = useQueryClient();
  const [workingDate] = useWorkingDate();
  const [paymentDate, setPaymentDate] = useState(() => workingDate || getTodayDateString());
  const [deductOutstanding, setDeductOutstanding] = useState(false);
  const [bulkRemarks, setBulkRemarks] = useState("");

  useEffect(() => {
    if (workingDate) setPaymentDate(workingDate);
  }, [workingDate]);

  // Inline editable salary & commission drafts per employee
  const [salaryDrafts, setSalaryDrafts] = useState<
    Record<string, { base: string; comm: string }>
  >({});

  // Per-row selection + Full/Part choice + custom part amount
  const [selectedUuids, setSelectedUuids] = useState<Record<string, boolean>>({});
  const [payKinds, setPayKinds] = useState<Record<string, PayKind>>({});
  const [partAmounts, setPartAmounts] = useState<Record<string, string>>({});

  const payrollByUuid = useMemo(() => {
    const map = new Map<string, StaffPayrollPreview["rows"][number]>();
    for (const r of payroll?.rows ?? []) {
      map.set(r.employee_uuid, r);
    }
    return map;
  }, [payroll]);

  // Seed salary drafts from employees list
  useEffect(() => {
    setSalaryDrafts((prev) => {
      const next = { ...prev };
      for (const emp of employees) {
        if (!next[emp.uuid]) {
          next[emp.uuid] = {
            base: String(emp.base_salary ?? 0),
            comm: String(emp.commission_rate_per_liter ?? 0),
          };
        }
      }
      return next;
    });
  }, [employees]);

  // Default all unpaid employees with salary > 0 to checked + FULL when month changes
  useEffect(() => {
    const nextSel: Record<string, boolean> = {};
    const nextKinds: Record<string, PayKind> = {};
    for (const emp of employees) {
      const pr = payrollByUuid.get(emp.uuid);
      const isPaid = Boolean(pr?.already_paid_this_month);
      const gross =
        Number(emp.base_salary ?? 0) + Number(pr?.commission_earned ?? 0);
      nextKinds[emp.uuid] = "FULL";
      nextSel[emp.uuid] = !isPaid && gross > 0;
    }
    setPayKinds(nextKinds);
    setSelectedUuids(nextSel);
  }, [billingMonth, employees.length, payroll?.billing_month]); // eslint-disable-line react-hooks/exhaustive-deps

  const getFullAmount = (emp: EmployeeItem): number => {
    const pr = payrollByUuid.get(emp.uuid);
    const base =
      salaryDrafts[emp.uuid]?.base !== undefined
        ? Number(salaryDrafts[emp.uuid].base) || 0
        : Number(emp.base_salary ?? 0);
    const comm = Number(pr?.commission_earned ?? 0);
    const gross = Math.max(0, base + comm);
    if (!deductOutstanding) return gross;
    const outstanding = Math.max(0, Number(pr?.outstanding_balance ?? 0));
    return Math.max(0, gross - outstanding);
  };

  const getPayAmount = (emp: EmployeeItem): number => {
    const kind = payKinds[emp.uuid] ?? "FULL";
    if (kind === "PART") {
      return Math.max(0, Number(partAmounts[emp.uuid] ?? 0) || 0);
    }
    return getFullAmount(emp);
  };

  const invalidateMoney = () => {
    onRefresh();
    queryClient.invalidateQueries({ queryKey: ["incomes"] });
    queryClient.invalidateQueries({ queryKey: ["bank-accounts"] });
    queryClient.invalidateQueries({ queryKey: ["bank-accounts-summary"] });
    queryClient.invalidateQueries({ queryKey: ["daily-snapshot"] });
    queryClient.invalidateQueries({ queryKey: ["daily-timeline"] });
    queryClient.invalidateQueries({ queryKey: ["cash-breakdown"] });
    queryClient.invalidateQueries({ queryKey: ["staff-payroll"] });
  };

  const saveSalaryMutation = useMutation({
    mutationFn: ({ uuid, base, comm }: { uuid: string; base: number; comm: number }) =>
      staffService.updateEmployee(uuid, {
        base_salary: Math.max(0, base),
        commission_rate_per_liter: Math.max(0, comm),
      }),
    onSuccess: (_, vars) => {
      toast.success("Salary updated");
      setSalaryDrafts((prev) => ({
        ...prev,
        [vars.uuid]: { base: String(vars.base), comm: String(vars.comm) },
      }));
      invalidateMoney();
    },
    onError: (err) => toast.error(extractApiError(err, "Failed to update salary")),
  });

  const payOneMutation = useMutation({
    mutationFn: async (emp: EmployeeItem) => {
      const amount = getPayAmount(emp);
      if (amount <= 0) throw new Error(`Enter a valid amount for ${emp.full_name}.`);
      const kind = payKinds[emp.uuid] ?? "FULL";
      return staffService.paySalary(emp.uuid, {
        billing_month: billingMonth,
        payment_date: paymentDate,
        amount_override: amount,
        payment_mode: payoutMode,
        bank_account_uuid: payoutMode !== "CASH" && payoutBankUuid ? payoutBankUuid : null,
        deduct_outstanding: kind === "FULL" ? deductOutstanding : false,
        remarks:
          bulkRemarks.trim() ||
          (kind === "PART" ? "Partial salary" : undefined),
      });
    },
    onSuccess: (res, emp) => {
      toast.success(`Paid ${formatCurrency(res.net_paid)} to ${emp.full_name}`);
      setSelectedUuids((prev) => ({ ...prev, [emp.uuid]: false }));
      invalidateMoney();
    },
    onError: (err) => toast.error(extractApiError(err, "Failed to pay salary")),
  });

  const bulkPayMutation = useMutation({
    mutationFn: async (targets: EmployeeItem[]) => {
      let paidCount = 0;
      let totalPaid = 0;
      // Sequential so concurrent writes never collide on SQLite/Postgres
      for (const emp of targets) {
        const amount = getPayAmount(emp);
        if (amount <= 0) continue;
        const kind = payKinds[emp.uuid] ?? "FULL";
        const res = await staffService.paySalary(emp.uuid, {
          billing_month: billingMonth,
          payment_date: paymentDate,
          amount_override: amount,
          payment_mode: payoutMode,
          bank_account_uuid: payoutMode !== "CASH" && payoutBankUuid ? payoutBankUuid : null,
          deduct_outstanding: kind === "FULL" ? deductOutstanding : false,
          remarks:
            bulkRemarks.trim() ||
            (kind === "PART" ? "Partial salary" : undefined),
        });
        paidCount += 1;
        totalPaid += Number(res.net_paid ?? 0);
      }
      return { paidCount, totalPaid };
    },
    onSuccess: ({ paidCount, totalPaid }) => {
      toast.success(`Paid ${paidCount} staff (${formatCurrency(totalPaid)})`);
      setBulkRemarks("");
      invalidateMoney();
    },
    onError: (err) => toast.error(extractApiError(err, "Bulk salary payout failed")),
  });

  const selectedTargets = employees.filter(
    (e) => selectedUuids[e.uuid] && getPayAmount(e) > 0
  );
  const selectedTotal = selectedTargets.reduce((s, e) => s + getPayAmount(e), 0);
  const allChecked =
    employees.length > 0 && employees.every((e) => Boolean(selectedUuids[e.uuid]));

  const toggleAll = (checked: boolean) => {
    const next: Record<string, boolean> = {};
    for (const e of employees) next[e.uuid] = checked;
    setSelectedUuids(next);
  };

  return (
    <div className="space-y-4">
      {/* Controls Bar */}
      <div className="rounded-2xl border border-hairline bg-surface-1 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-ink flex items-center gap-2">
            <Banknote size={16} className="text-emerald-600" />
            Salary &amp; Bulk Payout
          </h2>
          {payroll && (
            <div className="flex flex-wrap gap-3 text-xs font-mono text-ink-muted">
              <span>
                Base: <strong className="text-ink">{formatCurrency(payroll.total_base_salary)}</strong>
              </span>
              <span>
                Comm: <strong className="text-ink">{formatCurrency(payroll.total_commission)}</strong>
              </span>
              <span>
                Selected:{" "}
                <strong className="text-emerald-600">
                  {selectedTargets.length} ({formatCurrency(selectedTotal)})
                </strong>
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs items-end">
          <label className="space-y-1">
            <span className="text-ink-muted block font-semibold">Payment Date</span>
            <input
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="w-full h-9 rounded-lg border border-hairline bg-surface-2 px-2.5 text-ink"
            />
          </label>
          <label className="space-y-1">
            <span className="text-ink-muted block font-semibold">For Month</span>
            <input
              type="month"
              value={billingMonth}
              onChange={(e) => onBillingMonthChange(e.target.value)}
              className="w-full h-9 rounded-lg border border-hairline bg-surface-2 px-2.5 text-ink"
            />
          </label>
          <label className="space-y-1">
            <span className="text-ink-muted block font-semibold">Mode</span>
            <select
              value={payoutMode}
              onChange={(e) => onPayoutModeChange(e.target.value as "CASH" | "BANK" | "UPI")}
              className="w-full h-9 rounded-lg border border-hairline bg-surface-2 px-2.5 text-ink"
            >
              <option value="CASH">Cash</option>
              <option value="BANK">Bank</option>
              <option value="UPI">UPI</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-ink-muted block font-semibold">Note (optional)</span>
            <input
              value={bulkRemarks}
              onChange={(e) => setBulkRemarks(e.target.value)}
              placeholder="e.g. Monthly salary"
              className="w-full h-9 rounded-lg border border-hairline bg-surface-2 px-2.5 text-ink"
            />
          </label>
          <button
            type="button"
            disabled={selectedTargets.length === 0 || bulkPayMutation.isPending}
            onClick={() => bulkPayMutation.mutate(selectedTargets)}
            className="h-9 col-span-2 sm:col-span-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 font-bold text-white cursor-pointer disabled:opacity-40"
          >
            {bulkPayMutation.isPending
              ? "Paying..."
              : `Pay Selected (${selectedTargets.length})`}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          {payoutMode !== "CASH" && (
            <div className="min-w-[220px]">
              <BankAccountSelect
                value={payoutBankUuid}
                onChange={onPayoutBankUuidChange}
                label="Paid From Bank Account"
              />
            </div>
          )}
          <label className="inline-flex items-center gap-2 text-ink-muted cursor-pointer">
            <input
              type="checkbox"
              checked={deductOutstanding}
              onChange={(e) => setDeductOutstanding(e.target.checked)}
            />
            Deduct advances/shortages on Full salary payouts
          </label>
        </div>
      </div>

      {/* Inline Editable Salary & Payout Table */}
      <div className="rounded-2xl border border-hairline bg-surface-1 overflow-x-auto">
        {employees.length === 0 ? (
          <p className="p-6 text-center text-xs text-ink-muted">No active staff found.</p>
        ) : (
          <table className="w-full text-xs min-w-[760px]">
            <thead className="bg-surface-2/80 text-[10px] uppercase tracking-wider text-ink-muted">
              <tr>
                <th className="p-3 text-left w-10">
                  <input
                    type="checkbox"
                    aria-label="Select all staff"
                    checked={allChecked}
                    onChange={(e) => toggleAll(e.target.checked)}
                  />
                </th>
                <th className="p-3 text-left">Staff</th>
                <th className="p-3 text-left">Monthly Salary (₹)</th>
                <th className="p-3 text-left">Comm (₹/L)</th>
                <th className="p-3 text-right">Due / Adv</th>
                <th className="p-3 text-left">Pay Type</th>
                <th className="p-3 text-right">Pay Amount (₹)</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {employees.map((emp) => {
                const pr = payrollByUuid.get(emp.uuid);
                const draft = salaryDrafts[emp.uuid] ?? {
                  base: String(emp.base_salary ?? 0),
                  comm: String(emp.commission_rate_per_liter ?? 0),
                };
                const salaryDirty =
                  Number(draft.base) !== Number(emp.base_salary ?? 0) ||
                  Number(draft.comm) !== Number(emp.commission_rate_per_liter ?? 0);
                const kind = payKinds[emp.uuid] ?? "FULL";
                const fullAmt = getFullAmount(emp);
                const payAmt = getPayAmount(emp);
                const isPaid = Boolean(pr?.already_paid_this_month);

                return (
                  <tr key={emp.uuid} className="hover:bg-surface-2/40">
                    <td className="p-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${emp.full_name}`}
                        checked={Boolean(selectedUuids[emp.uuid])}
                        onChange={(e) =>
                          setSelectedUuids((prev) => ({
                            ...prev,
                            [emp.uuid]: e.target.checked,
                          }))
                        }
                      />
                    </td>
                    <td className="p-3">
                      <div className="font-bold text-ink flex items-center gap-1.5">
                        {emp.full_name}
                        {isPaid && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700">
                            <CheckCircle2 size={10} /> Paid
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-ink-muted">{emp.role}</div>
                    </td>
                    <td className="p-3">
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={draft.base}
                          onChange={(e) =>
                            setSalaryDrafts((prev) => ({
                              ...prev,
                              [emp.uuid]: { ...draft, base: e.target.value },
                            }))
                          }
                          className="w-24 h-8 rounded-md border border-hairline bg-surface-2 px-2 font-mono text-ink text-right"
                        />
                        <button
                          type="button"
                          disabled={saveSalaryMutation.isPending || !salaryDirty}
                          onClick={() =>
                            saveSalaryMutation.mutate({
                              uuid: emp.uuid,
                              base: Number(draft.base) || 0,
                              comm: Number(draft.comm) || 0,
                            })
                          }
                          title="Save monthly salary"
                          className={`h-8 px-2 rounded-md border text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-35 ${
                            salaryDirty
                              ? "border-[#C2410C] bg-[#C2410C] text-white"
                              : "border-hairline bg-surface-2 text-ink-muted"
                          }`}
                        >
                          <Save size={11} />
                        </button>
                      </div>
                    </td>
                    <td className="p-3">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={draft.comm}
                        onChange={(e) =>
                          setSalaryDrafts((prev) => ({
                            ...prev,
                            [emp.uuid]: { ...draft, comm: e.target.value },
                          }))
                        }
                        className="w-16 h-8 rounded-md border border-hairline bg-surface-2 px-2 font-mono text-ink text-right"
                      />
                    </td>
                    <td className="p-3 text-right font-mono">
                      <span
                        className={
                          Number(pr?.outstanding_balance ?? 0) > 0
                            ? "text-rose-600 font-bold"
                            : "text-ink-muted"
                        }
                      >
                        {formatCurrency(pr?.outstanding_balance ?? 0)}
                      </span>
                    </td>
                    <td className="p-3">
                      <div className="inline-flex rounded-md border border-hairline bg-surface-2 p-0.5 text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() =>
                            setPayKinds((prev) => ({ ...prev, [emp.uuid]: "FULL" }))
                          }
                          className={`px-2 py-1 rounded cursor-pointer ${
                            kind === "FULL"
                              ? "bg-white dark:bg-surface-1 text-ink shadow-xs"
                              : "text-ink-muted"
                          }`}
                        >
                          Full
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPayKinds((prev) => ({ ...prev, [emp.uuid]: "PART" }));
                            setPartAmounts((prev) =>
                              prev[emp.uuid] !== undefined
                                ? prev
                                : { ...prev, [emp.uuid]: fullAmt > 0 ? String(Math.round(fullAmt / 2)) : "" }
                            );
                          }}
                          className={`px-2 py-1 rounded cursor-pointer ${
                            kind === "PART"
                              ? "bg-white dark:bg-surface-1 text-ink shadow-xs"
                              : "text-ink-muted"
                          }`}
                        >
                          Part
                        </button>
                      </div>
                    </td>
                    <td className="p-3 text-right">
                      {kind === "FULL" ? (
                        <span className="font-mono font-bold text-ink">
                          {formatCurrency(fullAmt)}
                        </span>
                      ) : (
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          placeholder="Amount"
                          value={partAmounts[emp.uuid] ?? ""}
                          onChange={(e) => {
                            setPartAmounts((prev) => ({
                              ...prev,
                              [emp.uuid]: e.target.value,
                            }));
                            setSelectedUuids((prev) => ({ ...prev, [emp.uuid]: true }));
                          }}
                          className="w-24 h-8 rounded-md border border-emerald-600/50 bg-surface-2 px-2 font-mono font-bold text-ink text-right"
                        />
                      )}
                    </td>
                    <td className="p-3 text-right">
                      <button
                        type="button"
                        disabled={payAmt <= 0 || payOneMutation.isPending || bulkPayMutation.isPending}
                        onClick={() => payOneMutation.mutate(emp)}
                        className="h-8 rounded-md bg-emerald-600 hover:bg-emerald-700 px-3 text-[11px] font-bold text-white cursor-pointer disabled:opacity-40"
                      >
                        Pay
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
