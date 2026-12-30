import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ChevronRight,
  MessageCircle,
  RotateCcw,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { extractApiError } from "@/api/client";
import BankAccountSelect from "@/components/common/BankAccountSelect";
import { ResponsiveSheet } from "@/components/common/ResponsiveSheet";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import { formatCurrency, getTodayDateString } from "@/lib/utils";
import staffService, {
  formatLeftDate,
  type EmployeeItem,
  type OffboardingCheck,
} from "./services/staffService";

export default function StaffPayrollPage() {
  const queryClient = useQueryClient();
  const { hasRole } = useCurrentUser();
  const isAdmin = hasRole("ADMIN");
  const today = getTodayDateString();

  const [statusFilter, setStatusFilter] = useState<"active" | "left">("active");
  const [summaryDate, setSummaryDate] = useState(today);
  const [showPayroll, setShowPayroll] = useState(false);
  const [billingMonth, setBillingMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });
  const [payoutMode, setPayoutMode] = useState<"CASH" | "BANK" | "UPI">("CASH");
  const [payoutBankUuid, setPayoutBankUuid] = useState("");

  // Add staff sheet
  const [showAdd, setShowAdd] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState("OPERATOR");
  const [baseSalary, setBaseSalary] = useState("");
  const [commRate, setCommRate] = useState("0");

  // Mark as left / Hard delete sheet
  const [leftTarget, setLeftTarget] = useState<EmployeeItem | null>(null);
  const [offCheck, setOffCheck] = useState<OffboardingCheck | null>(null);
  const [leftDate, setLeftDate] = useState(today);
  const [leftReason, setLeftReason] = useState<"resigned" | "terminated" | "other">("resigned");
  const [leftNote, setLeftNote] = useState("");
  const [confirmDeleteName, setConfirmDeleteName] = useState("");

  // Reactivate sheet
  const [reactivateTarget, setReactivateTarget] = useState<EmployeeItem | null>(null);
  const [reactivateReason, setReactivateReason] = useState("");

  const { data: employees = [], isLoading } = useQuery({
    queryKey: ["employees", statusFilter],
    queryFn: () => staffService.listEmployees(statusFilter),
  });

  const { data: dailySummary } = useQuery({
    queryKey: ["staff-daily-summary", summaryDate],
    queryFn: () => staffService.getDailySummary(summaryDate),
  });

  const { data: payroll } = useQuery({
    queryKey: ["staff-payroll", billingMonth],
    queryFn: () => staffService.previewPayroll(billingMonth),
    enabled: showPayroll,
  });

  const summaryMap = new Map(
    (dailySummary?.rows ?? []).map((r) => [r.employee_uuid, r])
  );

  const invalidateStaff = () => {
    queryClient.invalidateQueries({ queryKey: ["employees"] });
    queryClient.invalidateQueries({ queryKey: ["staff-daily-summary"] });
    queryClient.invalidateQueries({ queryKey: ["staff-payroll"] });
  };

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
      invalidateStaff();
    },
    onError: (err) => toast.error(extractApiError(err, "Failed to add staff member")),
  });

  const openMarkLeft = async (emp: EmployeeItem) => {
    setLeftTarget(emp);
    setOffCheck(null);
    setLeftDate(today);
    setLeftReason("resigned");
    setLeftNote("");
    setConfirmDeleteName("");
    try {
      const check = await staffService.getOffboardingCheck(emp.uuid);
      setOffCheck(check);
    } catch (err) {
      toast.error(extractApiError(err, "Could not load pending checks"));
    }
  };

  const markLeftMutation = useMutation({
    mutationFn: () =>
      staffService.markAsLeft(leftTarget!.uuid, {
        last_working_day: leftDate,
        reason: leftReason,
        note: leftNote.trim() || undefined,
      }),
    onSuccess: () => {
      toast.success(`${leftTarget?.full_name} marked as left`);
      setLeftTarget(null);
      setOffCheck(null);
      invalidateStaff();
    },
    onError: (err) => toast.error(extractApiError(err, "Could not mark as left")),
  });

  const hardDeleteMutation = useMutation({
    mutationFn: () => staffService.hardDelete(leftTarget!.uuid, confirmDeleteName.trim()),
    onSuccess: () => {
      toast.success("Staff profile permanently deleted");
      setLeftTarget(null);
      setOffCheck(null);
      invalidateStaff();
    },
    onError: (err) => toast.error(extractApiError(err, "Could not delete staff profile")),
  });

  const reactivateMutation = useMutation({
    mutationFn: () =>
      staffService.reactivate(reactivateTarget!.uuid, reactivateReason.trim()),
    onSuccess: () => {
      toast.success(`${reactivateTarget?.full_name} reactivated`);
      setReactivateTarget(null);
      setReactivateReason("");
      invalidateStaff();
    },
    onError: (err) => toast.error(extractApiError(err, "Could not reactivate staff")),
  });

  const syncUsersMutation = useMutation({
    mutationFn: () => staffService.syncFromUsers(),
    onSuccess: (created) => {
      toast.success(
        created.length > 0
          ? `Imported ${created.length} staff member(s) from Users`
          : "All Operator/Manager users are already linked"
      );
      invalidateStaff();
    },
    onError: (err) => toast.error(extractApiError(err, "Failed to sync from Users")),
  });

  const syncAttendanceMutation = useMutation({
    mutationFn: () => staffService.syncAttendanceFromShifts(),
    onSuccess: (res) => {
      toast.success(`Synced shift attendance (${res.marked_present_count} marked Present).`);
    },
    onError: (err) => toast.error(extractApiError(err, "Failed to sync attendance")),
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
        `Paid ${res.paid_count} staff (${formatCurrency(res.total_net_paid)}), skipped ${res.skipped_count}.`
      );
      invalidateStaff();
    },
    onError: (err) => toast.error(extractApiError(err, "Failed to pay salaries")),
  });

  const whatsappUrl = dailySummary?.whatsapp_text
    ? `https://wa.me/?text=${encodeURIComponent(dailySummary.whatsapp_text)}`
    : null;

  return (
    <div className="space-y-4 pb-24 md:pb-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ink flex items-center gap-2">
            <Users size={20} className="text-fuel-amber" /> Staff
          </h1>
          <p className="text-xs text-ink-muted">
            Daily cash, UPI, handovers, attendance &amp; balances
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={summaryDate}
            onChange={(e) => setSummaryDate(e.target.value)}
            className="h-9 rounded-lg border border-hairline bg-surface-1 px-2.5 text-xs text-ink"
          />
          {whatsappUrl && (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
            >
              <MessageCircle size={14} /> WhatsApp
            </a>
          )}
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="hidden md:inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#C2410C] hover:bg-[#9A3412] px-3.5 text-xs font-bold text-white cursor-pointer"
          >
            <UserPlus size={14} /> Add staff
          </button>
        </div>
      </div>

      {/* Active / Left Filter + Totals */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl border border-hairline bg-surface-2 p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setStatusFilter("active")}
            className={`px-3.5 py-1.5 rounded-lg cursor-pointer transition ${
              statusFilter === "active"
                ? "bg-white text-ink shadow-xs dark:bg-surface-1"
                : "text-ink-muted"
            }`}
          >
            Active
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("left")}
            className={`px-3.5 py-1.5 rounded-lg cursor-pointer transition ${
              statusFilter === "left"
                ? "bg-white text-ink shadow-xs dark:bg-surface-1"
                : "text-ink-muted"
            }`}
          >
            Left
          </button>
        </div>

        {dailySummary && (
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-ink-muted">
            <span>
              Cash: <strong className="text-ink">{formatCurrency(dailySummary.total_cash_collected)}</strong>
            </span>
            <span>
              UPI: <strong className="text-ink">{formatCurrency(dailySummary.total_upi_station)}</strong>
            </span>
          </div>
        )}
      </div>

      {/* Staff Cards (mobile-first 360px & desktop) */}
      {isLoading ? (
        <div className="rounded-xl border border-hairline bg-surface-1 p-6 text-sm text-ink-muted">
          Loading staff...
        </div>
      ) : employees.length === 0 ? (
        <div className="rounded-xl border border-hairline bg-surface-1 p-6 text-sm text-ink-muted">
          {statusFilter === "active"
            ? "No active staff yet. Tap Add staff or import from Users below."
            : "No staff marked as left."}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {employees.map((emp) => {
            const s = summaryMap.get(emp.uuid);
            const leftFmt = formatLeftDate(emp.left_date);
            return (
              <div
                key={emp.uuid}
                className="rounded-2xl border border-hairline bg-surface-1 p-4 flex flex-col justify-between gap-3 shadow-2xs"
              >
                <Link to={`/dashboard/staff/${emp.uuid}`} className="block space-y-2.5 group">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-base font-bold text-ink truncate group-hover:text-fuel-amber">
                        {emp.full_name}
                      </p>
                      <p className="text-xs text-ink-muted">{emp.role}</p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        emp.is_active
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                      }`}
                    >
                      {emp.is_active ? "Active" : leftFmt ? `Left on ${leftFmt}` : "Left"}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-surface-2/70 p-2.5 text-xs">
                    <div>
                      <p className="text-ink-muted text-[10px] uppercase font-semibold">Today&apos;s Cash</p>
                      <p className="font-mono font-bold text-sm text-ink">
                        {formatCurrency(s?.cash_collected ?? 0)}
                      </p>
                    </div>
                    <div>
                      <p className="text-ink-muted text-[10px] uppercase font-semibold">Today&apos;s UPI</p>
                      <p className="font-mono font-bold text-sm text-ink">
                        {formatCurrency(s?.upi_station ?? 0)}
                      </p>
                    </div>
                  </div>
                </Link>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-hairline">
                  <Link
                    to={`/dashboard/staff/${emp.uuid}`}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#C2410C] hover:underline"
                  >
                    Open record <ChevronRight size={14} />
                  </Link>
                  {emp.is_active ? (
                    <button
                      type="button"
                      onClick={() => openMarkLeft(emp)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-600 cursor-pointer"
                    >
                      <UserMinus size={13} /> Mark as left
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setReactivateTarget(emp);
                        setReactivateReason("");
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 cursor-pointer"
                    >
                      <RotateCcw size={13} /> Reactivate
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Quick Tools & Monthly Payroll */}
      <div className="rounded-2xl border border-hairline bg-surface-1 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowPayroll((p) => !p)}
            className="inline-flex items-center gap-2 text-sm font-bold text-ink cursor-pointer"
          >
            <Wallet size={16} className="text-fuel-amber" />
            {showPayroll ? "Hide Monthly Payroll" : "Show Monthly Payroll"}
          </button>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => syncUsersMutation.mutate()}
              className="rounded-lg border border-hairline bg-surface-2 px-3 py-1.5 text-xs font-semibold text-ink cursor-pointer"
            >
              Import from Users
            </button>
            <button
              type="button"
              onClick={() => syncAttendanceMutation.mutate()}
              className="rounded-lg border border-hairline bg-surface-2 px-3 py-1.5 text-xs font-semibold text-ink cursor-pointer"
            >
              Sync Shift Attendance
            </button>
          </div>
        </div>

        {showPayroll && (
          <div className="space-y-3 pt-2 border-t border-hairline">
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-xs space-y-1">
                <span className="text-ink-muted block">Billing Month</span>
                <input
                  type="month"
                  value={billingMonth}
                  onChange={(e) => setBillingMonth(e.target.value)}
                  className="h-9 rounded-lg border border-hairline bg-surface-2 px-2.5 text-xs text-ink"
                />
              </label>
              <label className="text-xs space-y-1">
                <span className="text-ink-muted block">Mode</span>
                <select
                  value={payoutMode}
                  onChange={(e) => setPayoutMode(e.target.value as "CASH" | "BANK" | "UPI")}
                  className="h-9 rounded-lg border border-hairline bg-surface-2 px-2.5 text-xs text-ink"
                >
                  <option value="CASH">Cash</option>
                  <option value="BANK">Bank</option>
                  <option value="UPI">UPI</option>
                </select>
              </label>
              {payoutMode !== "CASH" && (
                <div className="min-w-[180px]">
                  <BankAccountSelect
                    value={payoutBankUuid}
                    onChange={setPayoutBankUuid}
                    label="Bank Account"
                  />
                </div>
              )}
              <button
                type="button"
                disabled={payAllMutation.isPending}
                onClick={() => payAllMutation.mutate()}
                className="h-9 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3.5 text-xs font-bold text-white cursor-pointer"
              >
                Pay All Unpaid
              </button>
            </div>
            {payroll && (
              <div className="text-xs font-mono flex flex-wrap gap-4 text-ink-muted">
                <span>Base: <strong className="text-ink">{formatCurrency(payroll.total_base_salary)}</strong></span>
                <span>Commission: <strong className="text-ink">{formatCurrency(payroll.total_commission)}</strong></span>
                <span>Deductions: <strong className="text-rose-600">{formatCurrency(payroll.total_deductions)}</strong></span>
                <span>Net Payable: <strong className="text-emerald-600">{formatCurrency(payroll.total_net_payable)}</strong></span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Mobile Sticky Bottom "Add staff" Button */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-hairline bg-surface-1/95 backdrop-blur px-4 py-3">
        <button
          type="button"
          onClick={() => setShowAdd(true)}
          className="w-full min-h-[48px] rounded-xl bg-[#C2410C] hover:bg-[#9A3412] text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
        >
          <UserPlus size={18} /> Add staff
        </button>
      </div>

      {/* Add Staff Sheet */}
      <ResponsiveSheet
        open={showAdd}
        onOpenChange={setShowAdd}
        title="Add Staff Member"
        dialogClassName="max-w-md bg-surface-1 p-5"
      >
        <div className="space-y-3 text-sm">
          <input
            placeholder="Full Name *"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="w-full h-11 rounded-lg border border-hairline bg-surface-2 px-3 text-ink"
          />
          <input
            placeholder="Phone (optional)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="w-full h-11 rounded-lg border border-hairline bg-surface-2 px-3 text-ink"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value)}
            className="w-full h-11 rounded-lg border border-hairline bg-surface-2 px-3 text-ink"
          >
            <option value="OPERATOR">Operator / Attendant</option>
            <option value="MANAGER">Manager</option>
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              placeholder="Base Salary (₹)"
              value={baseSalary}
              onChange={(e) => setBaseSalary(e.target.value)}
              className="w-full h-11 rounded-lg border border-hairline bg-surface-2 px-3 text-ink"
            />
            <input
              type="number"
              step="0.01"
              placeholder="Comm ₹/L"
              value={commRate}
              onChange={(e) => setCommRate(e.target.value)}
              className="w-full h-11 rounded-lg border border-hairline bg-surface-2 px-3 text-ink"
            />
          </div>
          <button
            type="button"
            disabled={!fullName.trim() || createMutation.isPending}
            onClick={() => createMutation.mutate()}
            className="w-full min-h-[48px] rounded-xl bg-[#C2410C] text-white font-bold cursor-pointer disabled:opacity-50"
          >
            {createMutation.isPending ? "Saving..." : "Save Staff"}
          </button>
        </div>
      </ResponsiveSheet>

      {/* Mark as Left / Hard Delete Sheet */}
      <ResponsiveSheet
        open={Boolean(leftTarget)}
        onOpenChange={(o) => !o && setLeftTarget(null)}
        title={`Mark as left — ${leftTarget?.full_name ?? ""}`}
        dialogClassName="max-w-md bg-surface-1 p-5"
      >
        {leftTarget && (
          <div className="space-y-4 text-sm">
            {offCheck ? (
              <div className="rounded-xl border border-hairline bg-surface-2 p-3 space-y-1.5 text-xs">
                <p className="font-bold text-ink">Pending Checks</p>
                <p>Unpaid salary: <strong>{formatCurrency(offCheck.unpaid_salary)}</strong></p>
                <p>Advances / loans: <strong>{formatCurrency(offCheck.advances_and_loans)}</strong></p>
                <p>Unsettled shortage: <strong>{formatCurrency(offCheck.unsettled_shortage)}</strong></p>
                <p className={offCheck.has_open_shift ? "text-rose-600 font-bold" : "text-emerald-700"}>
                  Open shift today: {offCheck.has_open_shift ? "YES — close shift first!" : "No"}
                </p>
                <p className="text-ink-muted">Linked records kept safely: {offCheck.record_count}</p>
              </div>
            ) : (
              <p className="text-xs text-ink-muted">Checking pending dues &amp; shifts...</p>
            )}

            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-ink">Last Working Day</span>
              <input
                type="date"
                value={leftDate}
                onChange={(e) => setLeftDate(e.target.value)}
                className="w-full h-10 rounded-lg border border-hairline bg-surface-2 px-3 text-ink"
              />
            </label>

            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-ink">Reason</span>
              <select
                value={leftReason}
                onChange={(e) => setLeftReason(e.target.value as "resigned" | "terminated" | "other")}
                className="w-full h-10 rounded-lg border border-hairline bg-surface-2 px-3 text-ink"
              >
                <option value="resigned">Resigned</option>
                <option value="terminated">Terminated</option>
                <option value="other">Other</option>
              </select>
            </label>

            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-ink">
                Note {offCheck?.has_pending_money ? "(required — pending money exists)" : "(optional)"}
              </span>
              <textarea
                rows={2}
                value={leftNote}
                onChange={(e) => setLeftNote(e.target.value)}
                placeholder="Reason / settlement note..."
                className="w-full rounded-lg border border-hairline bg-surface-2 p-2.5 text-ink"
              />
            </label>

            <button
              type="button"
              disabled={
                !offCheck ||
                offCheck.has_open_shift ||
                (offCheck.has_pending_money && !leftNote.trim()) ||
                markLeftMutation.isPending
              }
              onClick={() => markLeftMutation.mutate()}
              className="w-full min-h-[46px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold disabled:opacity-40 cursor-pointer"
            >
              Confirm Mark as Left
            </button>

            {isAdmin && offCheck?.can_hard_delete && (
              <div className="border-t border-hairline pt-3 space-y-2">
                <p className="text-xs font-bold text-rose-700 flex items-center gap-1">
                  <Trash2 size={13} /> Permanent Delete (0 records only — ADMIN)
                </p>
                <input
                  value={confirmDeleteName}
                  onChange={(e) => setConfirmDeleteName(e.target.value)}
                  placeholder={`Type "${leftTarget.full_name}" to confirm`}
                  className="w-full h-10 rounded-lg border border-rose-500/40 bg-surface-2 px-3 text-xs text-ink"
                />
                <button
                  type="button"
                  disabled={
                    confirmDeleteName.trim().toLowerCase() !== leftTarget.full_name.trim().toLowerCase() ||
                    hardDeleteMutation.isPending
                  }
                  onClick={() => hardDeleteMutation.mutate()}
                  className="w-full h-10 rounded-lg border border-rose-600 text-rose-600 font-bold text-xs disabled:opacity-40 cursor-pointer"
                >
                  Permanently Delete
                </button>
              </div>
            )}
          </div>
        )}
      </ResponsiveSheet>

      {/* Reactivate Sheet */}
      <ResponsiveSheet
        open={Boolean(reactivateTarget)}
        onOpenChange={(o) => !o && setReactivateTarget(null)}
        title={`Reactivate — ${reactivateTarget?.full_name ?? ""}`}
        dialogClassName="max-w-md bg-surface-1 p-5"
      >
        <div className="space-y-3 text-sm">
          <p className="text-xs text-ink-muted">
            Re-enables profile, attendant pickers, and linked login (if any).
          </p>
          <input
            value={reactivateReason}
            onChange={(e) => setReactivateReason(e.target.value)}
            placeholder="Reason for reactivating *"
            className="w-full h-11 rounded-lg border border-hairline bg-surface-2 px-3 text-ink"
          />
          <button
            type="button"
            disabled={reactivateReason.trim().length < 2 || reactivateMutation.isPending}
            onClick={() => reactivateMutation.mutate()}
            className="w-full min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-40 cursor-pointer"
          >
            Confirm Reactivate
          </button>
        </div>
      </ResponsiveSheet>
    </div>
  );
}
