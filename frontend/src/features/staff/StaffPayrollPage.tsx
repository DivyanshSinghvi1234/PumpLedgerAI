import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { UserPlus, Wallet, IndianRupee, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";

import BankAccountSelect from "@/components/common/BankAccountSelect";
import { formatCurrency, getTodayDateString } from "@/lib/utils";
import staffService, {
  type StaffLedgerEntry,
  type StaffPayrollRow,
} from "./services/staffService";

export default function StaffPayrollPage() {
  const queryClient = useQueryClient();
  const [billingMonth, setBillingMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });
  const [selectedUuid, setSelectedUuid] = useState<string | null>(null);

  // Payroll payout mode
  const [payoutMode, setPayoutMode] = useState<"CASH" | "BANK" | "UPI">("CASH");
  const [payoutBankUuid, setPayoutBankUuid] = useState("");

  // Add Employee form state
  const [showAdd, setShowAdd] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState("OPERATOR");
  const [baseSalary, setBaseSalary] = useState("");
  const [commRate, setCommRate] = useState("0");

  // Ledger Entry form state
  const [entryType, setEntryType] = useState<StaffLedgerEntry["entry_type"]>("ADVANCE");
  const [entryAmount, setEntryAmount] = useState("");
  const [entryRemarks, setEntryRemarks] = useState("");

  const { data: payroll, isLoading, isError } = useQuery({
    queryKey: ["staff-payroll", billingMonth],
    queryFn: () => staffService.previewPayroll(billingMonth),
  });

  const { data: ledger } = useQuery({
    queryKey: ["staff-ledger", selectedUuid],
    queryFn: () => staffService.getLedger(selectedUuid!),
    enabled: Boolean(selectedUuid),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      staffService.createEmployee({
        full_name: fullName.trim(),
        phone: phone.trim() || null,
        role,
        base_salary: Number(baseSalary) || 0,
        commission_rate_per_liter: Number(commRate) || 0,
      }),
    onSuccess: () => {
      toast.success("Staff member added");
      setShowAdd(false);
      setFullName("");
      setPhone("");
      setBaseSalary("");
      setCommRate("0");
      queryClient.invalidateQueries({ queryKey: ["staff-payroll"] });
    },
    onError: () => toast.error("Failed to add staff member"),
  });

  const syncUsersMutation = useMutation({
    mutationFn: () => staffService.syncFromUsers(),
    onSuccess: (created) => {
      toast.success(
        created.length > 0
          ? `Imported ${created.length} staff member(s) from Users`
          : "All Operator/Manager users are already in Staff"
      );
      queryClient.invalidateQueries({ queryKey: ["staff-payroll"] });
    },
    onError: () => toast.error("Failed to sync from Users"),
  });

  const ledgerMutation = useMutation({
    mutationFn: () =>
      staffService.recordLedgerEntry(selectedUuid!, {
        entry_date: getTodayDateString(),
        entry_type: entryType,
        amount: Number(entryAmount),
        remarks: entryRemarks.trim() || undefined,
      }),
    onSuccess: () => {
      toast.success("Staff ledger updated");
      setEntryAmount("");
      setEntryRemarks("");
      queryClient.invalidateQueries({ queryKey: ["staff-ledger", selectedUuid] });
      queryClient.invalidateQueries({ queryKey: ["staff-payroll"] });
    },
    onError: () => toast.error("Failed to record entry"),
  });

  const payMutation = useMutation({
    mutationFn: (row: StaffPayrollRow) =>
      staffService.paySalary(row.employee_uuid, {
        billing_month: billingMonth,
        payment_mode: payoutMode,
        bank_account_uuid: payoutMode !== "CASH" && payoutBankUuid ? payoutBankUuid : null,
        deduct_outstanding: true,
      }),
    onSuccess: (res) => {
      toast.success(
        `Paid ${formatCurrency(res.net_paid)} to ${res.full_name} (deducted ${formatCurrency(res.deducted_amount)})`
      );
      queryClient.invalidateQueries({ queryKey: ["staff-payroll"] });
      queryClient.invalidateQueries({ queryKey: ["bank-accounts"] });
      queryClient.invalidateQueries({ queryKey: ["bank-accounts-summary"] });
      if (selectedUuid) {
        queryClient.invalidateQueries({ queryKey: ["staff-ledger", selectedUuid] });
      }
    },
    onError: () => toast.error("Failed to process salary payout"),
  });

  const payAllMutation = useMutation({
    mutationFn: () =>
      staffService.payAllSalaries({
        billing_month: billingMonth,
        payment_mode: payoutMode,
        bank_account_uuid: payoutMode !== "CASH" && payoutBankUuid ? payoutBankUuid : null,
        deduct_outstanding: true,
      }),
    onSuccess: (res) => {
      toast.success(
        `Batch payroll complete: Paid ${res.paid_count} staff (${formatCurrency(res.total_net_paid)}), skipped ${res.skipped_count}.`
      );
      queryClient.invalidateQueries({ queryKey: ["staff-payroll"] });
      queryClient.invalidateQueries({ queryKey: ["bank-accounts"] });
      queryClient.invalidateQueries({ queryKey: ["bank-accounts-summary"] });
    },
    onError: () => toast.error("Failed to run batch payroll"),
  });

  const syncAttendanceMutation = useMutation({
    mutationFn: () => staffService.syncAttendanceFromShifts(),
    onSuccess: (res) => {
      toast.success(`Synced shift attendance: ${res.marked_present_count} staff marked Present today.`);
      queryClient.invalidateQueries({ queryKey: ["staff-payroll"] });
    },
    onError: () => toast.error("Failed to sync attendance"),
  });

  const markAttendanceMutation = useMutation({
    mutationFn: (payload: {
      employee_uuid: string;
      status: "PRESENT" | "ABSENT" | "HALF_DAY" | "LEAVE";
    }) =>
      staffService.markAttendance({
        employee_uuid: payload.employee_uuid,
        attendance_date: getTodayDateString(),
        status: payload.status,
      }),
    onSuccess: (res: any) => {
      toast.success(`${res.employee_name} marked ${res.status} for today`);
      queryClient.invalidateQueries({ queryKey: ["staff-payroll"] });
    },
    onError: () => toast.error("Failed to mark attendance"),
  });

  const unpaidCount = (payroll?.rows || []).filter(
    (r) => !r.already_paid_this_month && (r.net_payable > 0 || r.outstanding_balance > 0)
  ).length;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2.5">
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#111827]">
          Staff
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={billingMonth}
            onChange={(e) => setBillingMonth(e.target.value)}
            className="h-10 rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm"
          />
          <Link
            to="/dashboard/shift-settlement"
            className="h-10 inline-flex items-center rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm font-semibold text-[#111827] hover:bg-[#F9FAFB]"
          >
            Shifts &amp; Shortages
          </Link>
          <button
            type="button"
            disabled={syncUsersMutation.isPending}
            onClick={() => syncUsersMutation.mutate()}
            className="h-10 inline-flex items-center rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm font-semibold text-[#111827] hover:bg-[#F9FAFB] disabled:opacity-50 cursor-pointer"
          >
            Sync Users
          </button>
          <button
            type="button"
            disabled={syncAttendanceMutation.isPending}
            onClick={() => syncAttendanceMutation.mutate()}
            className="h-10 inline-flex items-center rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm font-semibold text-[#111827] hover:bg-[#F9FAFB] disabled:opacity-50 cursor-pointer"
          >
            Sync Attendance
          </button>
          <button
            type="button"
            onClick={() => setShowAdd((s) => !s)}
            className="h-10 inline-flex items-center gap-1.5 rounded-[10px] bg-[#C2410C] hover:bg-[#9A3412] px-4 text-sm font-semibold text-white cursor-pointer"
          >
            <UserPlus className="h-4 w-4" />
            Add Staff
          </button>
        </div>
      </header>

      {showAdd && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-4">
          <h3 className="text-sm font-semibold">New Staff Profile</h3>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <input
              placeholder="Full Name *"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="rounded-md border border-border bg-background px-3 py-2 text-sm"
            />
            <input
              placeholder="Phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="rounded-md border border-border bg-background px-3 py-2 text-sm"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="rounded-md border border-border bg-background px-3 py-2 text-sm"
            >
              <option value="OPERATOR">Attendant / Operator</option>
              <option value="MANAGER">Manager</option>
            </select>
            <input
              type="number"
              placeholder="Base Salary (₹)"
              value={baseSalary}
              onChange={(e) => setBaseSalary(e.target.value)}
              className="rounded-md border border-border bg-background px-3 py-2 text-sm"
            />
            <input
              type="number"
              step="0.01"
              placeholder="Comm ₹/L"
              value={commRate}
              onChange={(e) => setCommRate(e.target.value)}
              className="rounded-md border border-border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="rounded-md border px-3 py-1.5 text-sm"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!fullName.trim() || createMutation.isPending}
              onClick={() => createMutation.mutate()}
              className="rounded-md bg-primary px-4 py-1.5 text-sm text-primary-foreground disabled:opacity-50"
            >
              Save Staff
            </button>
          </div>
        </div>
      )}

      {payroll && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-border bg-card p-3.5 flex flex-col justify-between">
            <p className="text-xs text-muted-foreground">Total Base Salary</p>
            <p className="text-lg font-bold mt-1 tabular-nums">{formatCurrency(payroll.total_base_salary)}</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-3.5 flex flex-col justify-between">
            <p className="text-xs text-muted-foreground">Total Commission</p>
            <p className="text-lg font-bold mt-1 text-emerald-600 tabular-nums">{formatCurrency(payroll.total_commission)}</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-3.5 flex flex-col justify-between">
            <p className="text-xs text-muted-foreground">Advances / Shortages</p>
            <p className="text-lg font-bold mt-1 text-amber-600 tabular-nums">{formatCurrency(payroll.total_deductions)}</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-3.5 flex flex-col justify-between">
            <p className="text-xs text-muted-foreground">Net Payable ({payroll.billing_month})</p>
            <p className="text-lg font-bold mt-1 tabular-nums">{formatCurrency(payroll.total_net_payable)}</p>
          </div>
        </div>
      )}

      {payroll && payroll.rows.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-4 flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs text-muted-foreground mb-1">Payout Mode</label>
              <select
                value={payoutMode}
                onChange={(e) => setPayoutMode(e.target.value as "CASH" | "BANK" | "UPI")}
                className="rounded-md border border-border bg-background px-3 py-2 text-xs font-medium"
              >
                <option value="CASH">Cash Drawer</option>
                <option value="BANK">Bank Transfer</option>
                <option value="UPI">UPI</option>
              </select>
            </div>
            {payoutMode !== "CASH" && (
              <div className="min-w-[260px]">
                <BankAccountSelect
                  value={payoutBankUuid}
                  onChange={setPayoutBankUuid}
                  label="Source Bank Account (Optional)"
                />
              </div>
            )}
          </div>
          <button
            type="button"
            disabled={unpaidCount === 0 || payAllMutation.isPending}
            onClick={() => payAllMutation.mutate()}
            className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
          >
            <CheckCircle2 className="h-4 w-4" />
            {payAllMutation.isPending
              ? "Paying All..."
              : unpaidCount === 0
              ? `All Staff Paid (${billingMonth})`
              : `Pay All Unpaid (${unpaidCount})`}
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          Loading staff payroll…
        </div>
      ) : isError ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-red-600">
          Failed to load staff payroll. Make sure your backend is running the latest update.
        </div>
      ) : !payroll || payroll.rows.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          No active staff profiles yet. Click &ldquo;Add Staff&rdquo; to create one.
        </div>
      ) : (
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="min-w-full text-sm">
          <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-4 py-3 text-left">Staff Name</th>
              <th className="px-4 py-3 text-right">Base Salary</th>
              <th className="px-4 py-3 text-right">Commission</th>
              <th className="px-4 py-3 text-right">Advances / Loans</th>
              <th className="px-4 py-3 text-right">Shortages</th>
              <th className="px-4 py-3 text-right">Net Payable</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {payroll.rows.map((row) => (
                <tr key={row.employee_uuid} className="border-t border-border">
                  <td className="px-4 py-3 font-medium">
                    {row.full_name}
                    <span className="ml-2 text-xs text-muted-foreground">({row.role})</span>
                    {row.already_paid_this_month && (
                      <span className="ml-2 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-600">
                        Paid
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-mono">
                    {row.days_worked !== null && row.days_worked !== undefined ? (
                      <div>
                        <div>{formatCurrency(row.prorated_base_salary ?? row.base_salary)}</div>
                        <div className="text-[10px] text-muted-foreground">
                          {row.days_worked}/{row.days_in_month}d
                        </div>
                      </div>
                    ) : (
                      formatCurrency(row.base_salary)
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-emerald-600">
                    {formatCurrency(row.commission_earned)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono">{formatCurrency(row.advances_and_loans)}</td>
                  <td className="px-4 py-3 text-right font-mono text-red-600">
                    {formatCurrency(row.shift_shortages)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-bold">
                    {formatCurrency(row.net_payable)}
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <select
                      aria-label={`Mark today attendance for ${row.full_name}`}
                      defaultValue=""
                      onChange={(e) => {
                        const val = e.target.value as "PRESENT" | "ABSENT" | "HALF_DAY" | "LEAVE" | "";
                        if (val) {
                          markAttendanceMutation.mutate({ employee_uuid: row.employee_uuid, status: val });
                          e.target.value = "";
                        }
                      }}
                      className="rounded border bg-background px-1.5 py-1 text-xs"
                    >
                      <option value="">Today: Mark…</option>
                      <option value="PRESENT">Present</option>
                      <option value="HALF_DAY">Half Day</option>
                      <option value="ABSENT">Absent</option>
                      <option value="LEAVE">Leave</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setSelectedUuid(row.employee_uuid)}
                      className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs hover:bg-muted/40"
                    >
                      <Wallet className="h-3.5 w-3.5" />
                      Ledger
                    </button>
                    <button
                      type="button"
                      disabled={payMutation.isPending || Boolean(row.already_paid_this_month)}
                      onClick={() => payMutation.mutate(row)}
                      className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-xs text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {row.already_paid_this_month ? "Paid" : "Pay Salary"}
                    </button>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      )}

      {selectedUuid && ledger && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold">
                {ledger.full_name} — Advances, Loans & Shortages
              </h3>
              <p className="text-xs text-muted-foreground">
                Current Outstanding Balance:{" "}
                <strong className="text-foreground">{formatCurrency(ledger.outstanding_balance)}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedUuid(null)}
              className="rounded border px-2.5 py-1 text-xs"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <select
              value={entryType}
              onChange={(e) => setEntryType(e.target.value as StaffLedgerEntry["entry_type"])}
              className="rounded-md border border-border bg-background px-3 py-2 text-sm"
            >
              <option value="ADVANCE">Advance Given</option>
              <option value="LOAN">Personal Loan</option>
              <option value="SHORTAGE">Shift Cash Shortage</option>
              <option value="REPAYMENT">Cash Repayment</option>
              <option value="COMMISSION">Bonus / Commission</option>
            </select>
            <input
              type="number"
              placeholder="Amount (₹)"
              value={entryAmount}
              onChange={(e) => setEntryAmount(e.target.value)}
              className="rounded-md border border-border bg-background px-3 py-2 text-sm"
            />
            <input
              placeholder="Remarks (optional)"
              value={entryRemarks}
              onChange={(e) => setEntryRemarks(e.target.value)}
              className="rounded-md border border-border bg-background px-3 py-2 text-sm"
            />
            <button
              type="button"
              disabled={!entryAmount || Number(entryAmount) <= 0 || ledgerMutation.isPending}
              onClick={() => ledgerMutation.mutate()}
              className="inline-flex items-center justify-center gap-1 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50"
            >
              <IndianRupee className="h-4 w-4" />
              Record Entry
            </button>
          </div>

          <div className="max-h-56 overflow-y-auto border-t pt-2 space-y-1.5 text-xs">
            {ledger.entries.length === 0 ? (
              <p className="text-muted-foreground">No ledger entries yet.</p>
            ) : (
              ledger.entries.map((entry) => (
                <div key={entry.uuid} className="flex items-center justify-between py-1 border-b border-border/50">
                  <div>
                    <span className="font-semibold">{entry.entry_type}</span>{" "}
                    <span className="text-muted-foreground">· {entry.entry_date}</span>
                    {entry.remarks && <span className="ml-2 text-muted-foreground">— {entry.remarks}</span>}
                  </div>
                  <span className={`font-mono font-semibold ${entry.signed_amount > 0 ? "text-red-600" : "text-emerald-600"}`}>
                    {entry.signed_amount > 0 ? "+" : ""}{formatCurrency(entry.signed_amount)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
