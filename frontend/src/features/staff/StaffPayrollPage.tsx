import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ChevronRight,
  Fuel,
  Lock,
  MessageCircle,
  RotateCcw,
  Save,
  Smartphone,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { extractApiError } from "@/api/client";
import BankAccountSelect from "@/components/common/BankAccountSelect";
import { ResponsiveSheet } from "@/components/common/ResponsiveSheet";
import bankAccountService from "@/features/admin/services/bankAccountService";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import inventoryService from "@/features/inventory/services/inventoryService";
import { formatCurrency, getTodayDateString } from "@/lib/utils";
import { useWorkingDate } from "@/lib/workingDate";
import staffService, {
  formatLeftDate,
  type EmployeeItem,
  type OffboardingCheck,
} from "./services/staffService";
import SalaryPayrollTab from "./components/SalaryPayrollTab";

export default function StaffPayrollPage() {
  const queryClient = useQueryClient();
  const { hasRole, activePump } = useCurrentUser();
  const isAdmin = hasRole("ADMIN");
  const today = getTodayDateString();
  const [workingDate] = useWorkingDate();

  const [statusFilter, setStatusFilter] = useState<"active" | "left">("active");
  const [viewTab, setViewTab] = useState<"active" | "left" | "salary">("active");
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
  const [upiAccountUuid, setUpiAccountUuid] = useState("");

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

  // Quick Daily Entry grid drafts: Staff | Sale | Cash | UPI | Total | Diff
  type QuickDraft = {
    sale_amount: string;
    cash_handed_over: string;
    personal_upi_amount: string;
  };
  const [quickDrafts, setQuickDrafts] = useState<Record<string, QuickDraft>>({});
  const [dirtyUuids, setDirtyUuids] = useState<Set<string>>(new Set());
  const [showQuickGrid, setShowQuickGrid] = useState(true);
  const [nowMeterDrafts, setNowMeterDrafts] = useState<Record<string, string>>({});
  const [initialMeterDrafts, setInitialMeterDrafts] = useState<Record<string, string>>({});

  // Nozzle Pairs (e.g., Side A = N1+N3, Side B = N2+N4) — stored per pump in localStorage.
  // ponytail: browser-local config; move to backend pump settings if pairs need to sync across devices.
  type NozzlePair = { id: string; label: string; nozzle_uuids: string[] };
  const pairStorageKey = `pumpledger_nozzle_pairs_${activePump?.uuid ?? "default"}`;
  const [nozzlePairs, setNozzlePairs] = useState<NozzlePair[]>(() => {
    try {
      const raw = localStorage.getItem(`pumpledger_nozzle_pairs_${activePump?.uuid ?? "default"}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      const raw = localStorage.getItem(pairStorageKey);
      setNozzlePairs(raw ? JSON.parse(raw) : []);
    } catch {
      setNozzlePairs([]);
    }
  }, [pairStorageKey]);

  const savePairs = (next: NozzlePair[]) => {
    setNozzlePairs(next);
    try {
      localStorage.setItem(pairStorageKey, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  // Assign Nozzles sheet state (null = closed; "pairs" = pair config only; EmployeeItem = staff + pair config)
  const [nozzleSheetEmp, setNozzleSheetEmp] = useState<EmployeeItem | null>(null);
  const [pairConfigOpen, setPairConfigOpen] = useState(false);
  const [newPairLabel, setNewPairLabel] = useState("");
  const [newPairUuids, setNewPairUuids] = useState<string[]>([]);

  const { data: employees = [], isLoading } = useQuery({
    queryKey: ["employees", statusFilter],
    queryFn: () => staffService.listEmployees(statusFilter),
  });

  const { data: upiAccounts = [] } = useQuery({
    queryKey: ["upi-accounts"],
    queryFn: () => bankAccountService.getUpiAccounts(),
  });

  const { data: nozzleForm } = useQuery({
    queryKey: ["nozzleReadingsBulkForm", summaryDate],
    queryFn: () => inventoryService.getBulkReadingsForm(summaryDate),
  });

  const { data: priceSchedules = [] } = useQuery({
    queryKey: ["priceSchedules"],
    queryFn: () => inventoryService.getPriceSchedules(),
    staleTime: 60_000,
  });

  const orderedNozzles = (() => {
    const items = nozzleForm?.items ?? [];
    const dispOrder: string[] = [];
    const byDisp = new Map<string, typeof items>();
    for (const it of items) {
      const d = it.dispenser_name || "MPD";
      if (!byDisp.has(d)) {
        byDisp.set(d, []);
        dispOrder.push(d);
      }
      byDisp.get(d)!.push(it);
    }
    return dispOrder.flatMap((d) =>
      [...(byDisp.get(d) ?? [])].sort((a, b) =>
        a.nozzle_name.localeCompare(b.nozzle_name, undefined, { numeric: true })
      )
    );
  })();
  const nozzleMap = new Map(orderedNozzles.map((n) => [n.nozzle_uuid, n]));

  const rateForFuel = (ft: string): number => {
    const match = priceSchedules.find((s) => s.fuel_type === ft && s.is_applied);
    return match ? Number(match.rate) : 0;
  };

  const calcNozzleSale = (nozzleUuid: string) => {
    const n = nozzleMap.get(nozzleUuid);
    if (!n) return null;
    const typedInit = initialMeterDrafts[nozzleUuid];
    const opening =
      typedInit !== undefined && typedInit !== ""
        ? Number(typedInit)
        : Number(n.opening_reading ?? 0);
    const testing = Number(n.testing ?? 0);
    const typedClose = nowMeterDrafts[nozzleUuid];
    const hasSavedClosing = n.closing_reading !== null && n.closing_reading !== undefined;
    const closing =
      typedClose !== undefined && typedClose !== ""
        ? Number(typedClose)
        : hasSavedClosing
          ? Number(n.closing_reading)
          : null;
    const liters =
      closing !== null && !Number.isNaN(closing) && !Number.isNaN(opening) && closing >= opening
        ? Math.max(0, closing - opening - testing)
        : null;
    const rate = rateForFuel(n.fuel_type);
    const amount = liters !== null && rate > 0 ? Number((liters * rate).toFixed(2)) : null;
    return {
      label: `${n.dispenser_name} · ${n.nozzle_name}`,
      opening,
      closing,
      hasSavedClosing,
      liters,
      rate,
      amount,
      fuel_type: n.fuel_type,
    };
  };

  const calcEmployeeNozzleTotal = (emp: EmployeeItem) => {
    const assigned = emp.assigned_nozzle_uuids ?? [];
    const calcs = assigned
      .map((id) => ({ id, info: calcNozzleSale(id) }))
      .filter(
        (x): x is { id: string; info: NonNullable<ReturnType<typeof calcNozzleSale>> } =>
          Boolean(x.info)
      );
    const closedCount = calcs.filter((c) => c.info.amount !== null).length;
    const allReady = calcs.length > 0 && closedCount === calcs.length;
    const totalAmt = calcs.reduce((s, c) => s + (c.info.amount ?? 0), 0);
    const totalLiters = calcs.reduce((s, c) => s + (c.info.liters ?? 0), 0);
    return { calcs, closedCount, allReady, totalAmt, totalLiters };
  };

  const { data: dailySummary } = useQuery({
    queryKey: ["staff-daily-summary", summaryDate],
    queryFn: () => staffService.getDailySummary(summaryDate),
  });

  const { data: payroll } = useQuery({
    queryKey: ["staff-payroll", billingMonth],
    queryFn: () => staffService.previewPayroll(billingMonth),
    enabled: showPayroll || viewTab === "salary",
  });

  const summaryMap = new Map(
    (dailySummary?.rows ?? []).map((r) => [r.employee_uuid, r])
  );

  useEffect(() => {
    const next: Record<string, QuickDraft> = {};
    const autoDirty = new Set<string>();
    for (const r of dailySummary?.rows ?? []) {
      const empObj = employees.find((e) => e.uuid === r.employee_uuid);
      const savedSale =
        r.sale_amount !== null && r.sale_amount !== undefined ? String(r.sale_amount) : "";
      let saleVal = savedSale;
      // Auto-populate Sale from all assigned nozzles when all have initial & closing readings
      if (!saleVal && empObj && !dailySummary?.is_day_locked) {
        const res = calcEmployeeNozzleTotal(empObj);
        if (res.allReady && res.totalAmt > 0) {
          saleVal = res.totalAmt.toFixed(2);
          autoDirty.add(r.employee_uuid);
        }
      }
      next[r.employee_uuid] = {
        sale_amount: saleVal,
        cash_handed_over: r.cash_handed_over ? String(r.cash_handed_over) : "",
        personal_upi_amount: r.personal_upi_amount ? String(r.personal_upi_amount) : "",
      };
    }
    setQuickDrafts(next);
    setDirtyUuids(autoDirty);
  }, [dailySummary, summaryDate, employees, nozzleForm, priceSchedules]);

  const updateQuickField = (empUuid: string, field: keyof QuickDraft, value: string) => {
    setQuickDrafts((prev) => ({
      ...prev,
      [empUuid]: {
        sale_amount: prev[empUuid]?.sale_amount ?? "",
        cash_handed_over: prev[empUuid]?.cash_handed_over ?? "",
        personal_upi_amount: prev[empUuid]?.personal_upi_amount ?? "",
        [field]: value,
      },
    }));
    setDirtyUuids((prev) => new Set(prev).add(empUuid));
  };

  const onQuickEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const scope = e.currentTarget.dataset.qScope;
    const all = Array.from(
      document.querySelectorAll<HTMLInputElement>(`input[data-q-scope="${scope}"]:not(:disabled)`)
    );
    const next = all[all.indexOf(e.currentTarget) + 1];
    if (next) {
      next.focus({ preventScroll: true });
      next.select();
      next.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  };

  const saveQuickGridMutation = useMutation({
    mutationFn: async () => {
      const targets = Array.from(dirtyUuids);
      for (const uuid of targets) {
        const d = quickDrafts[uuid];
        if (!d) continue;
        await staffService.upsertDailyRecord(uuid, summaryDate, {
          sale_amount: d.sale_amount !== "" ? Number(d.sale_amount) : null,
          cash_handed_over: Number(d.cash_handed_over) || 0,
          personal_upi_amount: Number(d.personal_upi_amount) || 0,
        });
      }
      return targets.length;
    },
    onSuccess: (count) => {
      toast.success(`Saved daily entry for ${count} staff member${count === 1 ? "" : "s"}`);
      setDirtyUuids(new Set());
      invalidateStaff();
    },
    onError: (err) => toast.error(extractApiError(err, "Could not save daily entries")),
  });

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
        upi_account_uuid: upiAccountUuid || null,
      }),
    onSuccess: () => {
      toast.success("Staff member added");
      setShowAdd(false);
      setFullName("");
      setPhone("");
      setBaseSalary("");
      setCommRate("0");
      setUpiAccountUuid("");
      invalidateStaff();
    },
    onError: (err) => toast.error(extractApiError(err, "Failed to add staff member")),
  });

  const updateUpiMutation = useMutation({
    mutationFn: ({ uuid, upiUuid }: { uuid: string; upiUuid: string }) =>
      staffService.updateEmployee(uuid, { upi_account_uuid: upiUuid || null }),
    onSuccess: () => {
      toast.success("Staff UPI account updated");
      invalidateStaff();
    },
    onError: (err) => toast.error(extractApiError(err, "Could not update UPI account")),
  });

  const updateNozzlesMutation = useMutation({
    mutationFn: ({ uuid, nozzleUuids }: { uuid: string; nozzleUuids: string[] }) =>
      staffService.updateEmployee(uuid, { assigned_nozzle_uuids: nozzleUuids }),
    onSuccess: () => {
      toast.success("Staff nozzle assignment updated");
      invalidateStaff();
    },
    onError: (err) => toast.error(extractApiError(err, "Could not update nozzles")),
  });

  const assignPairToStaffMutation = useMutation({
    mutationFn: async ({
      pairNozzles,
      targetEmpUuid,
      allStaff,
    }: {
      pairNozzles: string[];
      targetEmpUuid: string;
      allStaff: EmployeeItem[];
    }) => {
      const pairSet = new Set(pairNozzles);
      for (const emp of allStaff) {
        const cur = emp.assigned_nozzle_uuids ?? [];
        const hasAny = cur.some((id) => pairSet.has(id));
        if (emp.uuid === targetEmpUuid) {
          const next = Array.from(new Set([...cur, ...pairNozzles]));
          if (next.length !== cur.length) {
            await staffService.updateEmployee(emp.uuid, { assigned_nozzle_uuids: next });
          }
        } else if (hasAny) {
          const next = cur.filter((id) => !pairSet.has(id));
          await staffService.updateEmployee(emp.uuid, { assigned_nozzle_uuids: next });
        }
      }
    },
    onSuccess: () => {
      toast.success("Pair assigned!");
      invalidateStaff();
    },
    onError: (err) => toast.error(extractApiError(err, "Could not assign nozzle pair")),
  });

  // Toggle a nozzle; if it belongs to a saved pair, auto-select/deselect its partner nozzle(s) too!
  const toggleNozzleWithPair = (emp: EmployeeItem, nozzleUuid: string) => {
    const current = new Set(emp.assigned_nozzle_uuids ?? []);
    const matchedPair = nozzlePairs.find((p) => p.nozzle_uuids.includes(nozzleUuid));
    const group = matchedPair ? matchedPair.nozzle_uuids : [nozzleUuid];
    const allSelected = group.every((id) => current.has(id));
    for (const id of group) {
      if (allSelected) current.delete(id);
      else current.add(id);
    }
    updateNozzlesMutation.mutate({
      uuid: emp.uuid,
      nozzleUuids: Array.from(current),
    });
  };

  const renderNozzleControl = (emp: EmployeeItem) => {
    if (orderedNozzles.length === 0) return null;
    const assigned = emp.assigned_nozzle_uuids ?? [];
    const labels = assigned
      .map((id) => nozzleMap.get(id)?.nozzle_name)
      .filter((x): x is string => Boolean(x));
    const { calcs, closedCount, allReady, totalAmt, totalLiters } = calcEmployeeNozzleTotal(emp);
    return (
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setNozzleSheetEmp(emp)}
          className={`inline-flex h-6 items-center gap-1 rounded border px-1.5 text-[10px] font-semibold cursor-pointer ${
            labels.length > 0
              ? "bg-blue-500/10 border-blue-500/30 text-blue-700 dark:text-blue-300"
              : "bg-surface-2 border-hairline text-ink-muted hover:text-ink"
          }`}
        >
          <Fuel size={10} />
          {labels.length > 0 ? labels.join(" + ") : "Set nozzles"}
        </button>
        {allReady && totalAmt > 0 && !dailySummary?.is_day_locked ? (
          <button
            type="button"
            onClick={() => updateQuickField(emp.uuid, "sale_amount", totalAmt.toFixed(2))}
            className="inline-flex h-6 items-center rounded bg-emerald-600/15 border border-emerald-500/35 px-1.5 text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600/25 cursor-pointer"
            title="Sum of all assigned nozzles' (Closing − Initial) × Rate"
          >
            {totalLiters.toFixed(1)} L = {formatCurrency(totalAmt)}
          </button>
        ) : calcs.length > 0 ? (
          <button
            type="button"
            onClick={() => setNozzleSheetEmp(emp)}
            className="text-[10px] font-mono text-amber-700 dark:text-amber-300 hover:underline cursor-pointer"
          >
            {closedCount}/{calcs.length} closed — enter readings
          </button>
        ) : null}
      </div>
    );
  };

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
        payment_date: workingDate || today,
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

      {/* Active / Left / Salary & Payroll Tabs + Totals */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl border border-hairline bg-surface-2 p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setStatusFilter("active");
              setViewTab("active");
            }}
            className={`px-3.5 py-1.5 rounded-lg cursor-pointer transition ${viewTab === "active"
              ? "bg-white text-ink shadow-xs dark:bg-surface-1"
              : "text-ink-muted"
              }`}
          >
            Active
          </button>
          <button
            type="button"
            onClick={() => {
              setStatusFilter("left");
              setViewTab("left");
            }}
            className={`px-3.5 py-1.5 rounded-lg cursor-pointer transition ${viewTab === "left"
              ? "bg-white text-ink shadow-xs dark:bg-surface-1"
              : "text-ink-muted"
              }`}
          >
            Left
          </button>
          <button
            type="button"
            onClick={() => {
              setStatusFilter("active");
              setViewTab("salary");
            }}
            className={`px-3.5 py-1.5 rounded-lg cursor-pointer transition ${viewTab === "salary"
              ? "bg-white text-ink shadow-xs dark:bg-surface-1"
              : "text-ink-muted"
              }`}
          >
            Salary &amp; Payroll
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

      {viewTab === "salary" && (
        <SalaryPayrollTab
          employees={employees}
          payroll={payroll}
          billingMonth={billingMonth}
          onBillingMonthChange={setBillingMonth}
          payoutMode={payoutMode}
          onPayoutModeChange={setPayoutMode}
          payoutBankUuid={payoutBankUuid}
          onPayoutBankUuidChange={setPayoutBankUuid}
          onRefresh={invalidateStaff}
        />
      )}

      {/* Quick Daily Entry Grid — all active attendants/non-managers on one screen */}
      {(() => {
        const quickEmployees = employees.filter((e) => e.role.toUpperCase() !== "MANAGER");
        if (viewTab !== "active" || quickEmployees.length === 0) return null;
        return (
        <div className="rounded-2xl border border-hairline bg-surface-1 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowQuickGrid((v) => !v)}
              className="text-sm font-bold text-ink flex items-center gap-2 cursor-pointer"
            >
              Quick Daily Entry ({summaryDate.split("-").reverse().join("-")})
              {dailySummary?.is_day_locked && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                  <Lock size={11} /> Locked
                </span>
              )}
            </button>
            <div className="flex flex-wrap items-center gap-2">
              {showQuickGrid && orderedNozzles.length > 0 && (
                <button
                  type="button"
                  onClick={() => setPairConfigOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface-2 px-3 text-xs font-semibold text-ink hover:bg-surface-3 cursor-pointer"
                >
                  <Fuel size={13} className="text-blue-500" />
                  Nozzle Pairs{nozzlePairs.length > 0 ? ` (${nozzlePairs.length})` : ""}
                </button>
              )}
              {showQuickGrid && !dailySummary?.is_day_locked && (
                <button
                  type="button"
                  disabled={dirtyUuids.size === 0 || saveQuickGridMutation.isPending}
                  onClick={() => saveQuickGridMutation.mutate()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#C2410C] hover:bg-[#9A3412] px-3.5 text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
                >
                  <Save size={13} />
                  {saveQuickGridMutation.isPending
                    ? "Saving..."
                    : dirtyUuids.size > 0
                      ? `Save All (${dirtyUuids.size})`
                      : "Save All"}
                </button>
              )}
            </div>
          </div>

          {showQuickGrid && (
            <>
              <p className="text-[11px] text-ink-muted">
                Enter <strong>Sale</strong>, <strong>Cash</strong>, and <strong>UPI</strong> — Total &amp; Diff calculate automatically. Press <strong>Enter</strong> for next box.
                {dailySummary?.is_day_locked && " This day is locked — open a staff card to post a reversing entry."}
              </p>

              {/* 1-click Pair -> Staff switcher + 1-tap auto-setup + Fill All Sales from closing */}
              {orderedNozzles.length >= 2 && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-hairline bg-surface-2/60 px-3 py-2 text-xs">
                  <span className="font-bold text-ink-muted text-[10px] uppercase inline-flex items-center gap-1">
                    <Fuel size={12} className="text-blue-500" /> Today&apos;s Pairs:
                  </span>
                  {nozzlePairs.length === 0 ? (
                    <>
                      {orderedNozzles.length >= 4 && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              const sideA = orderedNozzles.filter((_, i) => i % 2 === 0);
                              const sideB = orderedNozzles.filter((_, i) => i % 2 === 1);
                              savePairs([
                                {
                                  id: `pair-a-${Date.now()}`,
                                  label: `Side A (${sideA.map((n) => n.nozzle_name).join("+")})`,
                                  nozzle_uuids: sideA.map((n) => n.nozzle_uuid),
                                },
                                {
                                  id: `pair-b-${Date.now()}`,
                                  label: `Side B (${sideB.map((n) => n.nozzle_name).join("+")})`,
                                  nozzle_uuids: sideB.map((n) => n.nozzle_uuid),
                                },
                              ]);
                              toast.success("Created alternating nozzle pairs (mixed fuels OK)!");
                            }}
                            className="rounded-lg border border-blue-500/40 bg-blue-500/10 px-2.5 py-1 text-[11px] font-bold text-blue-700 dark:text-blue-300 cursor-pointer"
                          >
                            Auto: {orderedNozzles.filter((_, i) => i % 2 === 0).map((n) => n.nozzle_name).join("+")} &amp;{" "}
                            {orderedNozzles.filter((_, i) => i % 2 === 1).map((n) => n.nozzle_name).join("+")}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const half = Math.ceil(orderedNozzles.length / 2);
                              const g1 = orderedNozzles.slice(0, half);
                              const g2 = orderedNozzles.slice(half);
                              savePairs([
                                {
                                  id: `pair-1-${Date.now()}`,
                                  label: `Group 1 (${g1.map((n) => n.nozzle_name).join("+")})`,
                                  nozzle_uuids: g1.map((n) => n.nozzle_uuid),
                                },
                                {
                                  id: `pair-2-${Date.now()}`,
                                  label: `Group 2 (${g2.map((n) => n.nozzle_name).join("+")})`,
                                  nozzle_uuids: g2.map((n) => n.nozzle_uuid),
                                },
                              ]);
                              toast.success("Created sequential nozzle pairs!");
                            }}
                            className="rounded-lg border border-hairline bg-surface-1 px-2.5 py-1 text-[11px] font-semibold text-ink cursor-pointer"
                          >
                            Auto: {orderedNozzles.slice(0, Math.ceil(orderedNozzles.length / 2)).map((n) => n.nozzle_name).join("+")} &amp;{" "}
                            {orderedNozzles.slice(Math.ceil(orderedNozzles.length / 2)).map((n) => n.nozzle_name).join("+")}
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => setPairConfigOpen(true)}
                        className="ml-auto text-[11px] font-semibold text-[#2563EB] hover:underline cursor-pointer"
                      >
                        + Custom pair
                      </button>
                    </>
                  ) : (
                    <>
                      {nozzlePairs.map((pair) => {
                        const holder = quickEmployees.find((e) =>
                          pair.nozzle_uuids.every((id) => (e.assigned_nozzle_uuids ?? []).includes(id))
                        );
                        const nozzleTags = pair.nozzle_uuids
                          .map((id) => nozzleMap.get(id)?.nozzle_name)
                          .filter(Boolean)
                          .join("+");
                        return (
                          <label
                            key={pair.id}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-surface-1 px-2 py-1"
                          >
                            <span className="font-bold text-ink whitespace-nowrap">
                              {pair.label}
                              {nozzleTags && !pair.label.includes(nozzleTags) && (
                                <span className="font-normal text-ink-muted ml-1">({nozzleTags})</span>
                              )}:
                            </span>
                            <select
                              aria-label={`Assign ${pair.label} to staff`}
                              value={holder?.uuid ?? ""}
                              disabled={assignPairToStaffMutation.isPending}
                              onChange={(e) =>
                                assignPairToStaffMutation.mutate({
                                  pairNozzles: pair.nozzle_uuids,
                                  targetEmpUuid: e.target.value,
                                  allStaff: quickEmployees,
                                })
                              }
                              className="h-6 rounded border border-hairline bg-surface-2 px-1.5 text-[11px] font-semibold text-ink outline-none"
                            >
                              <option value="">Unassigned</option>
                              {quickEmployees.map((emp) => (
                                <option key={emp.uuid} value={emp.uuid}>
                                  {emp.full_name}
                                </option>
                              ))}
                            </select>
                          </label>
                        );
                      })}
                      {!dailySummary?.is_day_locked &&
                        quickEmployees.some((emp) => {
                          const r = calcEmployeeNozzleTotal(emp);
                          return r.allReady && r.totalAmt > 0;
                        }) && (
                          <button
                            type="button"
                            onClick={() => {
                              let filled = 0;
                              for (const emp of quickEmployees) {
                                const r = calcEmployeeNozzleTotal(emp);
                                if (r.allReady && r.totalAmt > 0) {
                                  updateQuickField(emp.uuid, "sale_amount", r.totalAmt.toFixed(2));
                                  filled++;
                                }
                              }
                              if (filled > 0) toast.success(`Filled sales from both nozzles for ${filled} staff!`);
                            }}
                            className="rounded-lg bg-emerald-600/15 border border-emerald-500/40 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 cursor-pointer"
                          >
                            Fill Sales from Closing
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => setPairConfigOpen(true)}
                        className="ml-auto text-[11px] font-semibold text-[#2563EB] hover:underline cursor-pointer"
                      >
                        Edit pairs
                      </button>
                    </>
                  )}
                </div>
              )}

              {/* Desktop table: Staff | Sale | Cash | UPI | Total | Diff */}
              <div className="hidden md:block overflow-x-auto rounded-xl border border-hairline">
                <table className="w-full text-xs">
                  <thead className="bg-surface-2 text-ink-muted uppercase text-[10px]">
                    <tr>
                      <th className="px-3 py-2 text-left">Staff</th>
                      <th className="px-2 py-2 text-right">Sale (₹)</th>
                      <th className="px-2 py-2 text-right">Cash (₹)</th>
                      <th className="px-2 py-2 text-right">UPI (₹)</th>
                      <th className="px-3 py-2 text-right">Total</th>
                      <th className="px-3 py-2 text-right">Diff</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {quickEmployees.map((emp) => {
                      const d = quickDrafts[emp.uuid] ?? {
                        sale_amount: "",
                        cash_handed_over: "",
                        personal_upi_amount: "",
                      };
                      const nozCalc = calcEmployeeNozzleTotal(emp);
                      const effectiveSale =
                        d.sale_amount !== ""
                          ? Number(d.sale_amount) || 0
                          : nozCalc.allReady && nozCalc.totalAmt > 0
                            ? nozCalc.totalAmt
                            : null;
                      const cashVal = Number(d.cash_handed_over) || 0;
                      const upiVal = Number(d.personal_upi_amount) || 0;
                      const total = cashVal + upiVal;
                      const diff = effectiveSale !== null ? total - effectiveSale : null;
                      const isShort = diff !== null && diff < -0.5;
                      const isExtra = diff !== null && diff > 0.5;
                      const isMatched = diff !== null && !isShort && !isExtra;
                      return (
                        <tr
                          key={`qg-${emp.uuid}`}
                          className={
                            isShort
                              ? "bg-rose-500/8"
                              : isExtra
                                ? "bg-amber-500/8"
                                : ""
                          }
                        >
                          <td className="px-3 py-2 font-semibold text-ink whitespace-nowrap">
                            <div>{emp.full_name}</div>
                            {upiAccounts.length > 0 && (
                              <select
                                aria-label={`UPI account for ${emp.full_name}`}
                                value={emp.upi_account_uuid ?? ""}
                                disabled={updateUpiMutation.isPending}
                                onChange={(e) =>
                                  updateUpiMutation.mutate({
                                    uuid: emp.uuid,
                                    upiUuid: e.target.value,
                                  })
                                }
                                className="mt-1 h-6 rounded border border-hairline bg-surface-2 px-1.5 text-[10px] font-medium text-ink-muted max-w-[160px]"
                              >
                                <option value="">No UPI assigned</option>
                                {upiAccounts.map((u) => (
                                  <option key={u.uuid} value={u.uuid}>
                                    {u.name} ({u.provider})
                                  </option>
                                ))}
                              </select>
                            )}
                            {renderNozzleControl(emp)}
                          </td>
                          <td className="px-1.5 py-1.5 text-right">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              disabled={Boolean(dailySummary?.is_day_locked)}
                              data-q-scope="desktop"
                              value={d.sale_amount}
                              placeholder="0"
                              onChange={(e) => updateQuickField(emp.uuid, "sale_amount", e.target.value)}
                              onKeyDown={onQuickEnter}
                              className="h-9 w-28 rounded-md border border-hairline bg-surface-2 px-2 text-right font-mono text-ink disabled:opacity-50"
                            />
                            {nozCalc.totalLiters > 0 && (
                              <div className="text-[10px] font-mono text-ink-muted pr-0.5 mt-0.5">
                                Net: {nozCalc.totalLiters.toFixed(2)} L
                              </div>
                            )}
                          </td>
                          <td className="px-1.5 py-1.5 text-right">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              disabled={Boolean(dailySummary?.is_day_locked)}
                              data-q-scope="desktop"
                              value={d.cash_handed_over}
                              placeholder="0"
                              onChange={(e) => updateQuickField(emp.uuid, "cash_handed_over", e.target.value)}
                              onKeyDown={onQuickEnter}
                              className="h-9 w-28 rounded-md border border-hairline bg-surface-2 px-2 text-right font-mono text-ink disabled:opacity-50"
                            />
                          </td>
                          <td className="px-1.5 py-1.5 text-right">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              disabled={Boolean(dailySummary?.is_day_locked)}
                              data-q-scope="desktop"
                              value={d.personal_upi_amount}
                              placeholder="0"
                              onChange={(e) => updateQuickField(emp.uuid, "personal_upi_amount", e.target.value)}
                              onKeyDown={onQuickEnter}
                              className="h-9 w-28 rounded-md border border-hairline bg-surface-2 px-2 text-right font-mono text-ink disabled:opacity-50"
                            />
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-bold text-ink whitespace-nowrap">
                            {formatCurrency(total)}
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-mono font-bold whitespace-nowrap ${diff === null
                              ? "text-ink-subtle"
                              : isShort
                                ? "text-rose-600"
                                : isExtra
                                  ? "text-amber-600"
                                  : "text-emerald-600"
                              }`}
                          >
                            {diff === null
                              ? "—"
                              : isMatched
                                ? "✓ ₹0"
                                : `${diff > 0 ? "+" : ""}${formatCurrency(diff)}`}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-surface-2/80 font-mono font-bold text-ink border-t border-hairline">
                    {(() => {
                      let sumSale = 0;
                      let sumCash = 0;
                      let sumUpi = 0;
                      for (const emp of quickEmployees) {
                        const d = quickDrafts[emp.uuid];
                        sumSale += d?.sale_amount ? Number(d.sale_amount) || 0 : 0;
                        sumCash += Number(d?.cash_handed_over) || 0;
                        sumUpi += Number(d?.personal_upi_amount) || 0;
                      }
                      const sumTotal = sumCash + sumUpi;
                      const sumDiff = sumSale > 0 ? sumTotal - sumSale : null;
                      return (
                        <tr>
                          <td className="px-3 py-2 font-sans text-xs">Total</td>
                          <td className="px-3 py-2 text-right">{formatCurrency(sumSale)}</td>
                          <td className="px-3 py-2 text-right">{formatCurrency(sumCash)}</td>
                          <td className="px-3 py-2 text-right">{formatCurrency(sumUpi)}</td>
                          <td className="px-3 py-2 text-right">{formatCurrency(sumTotal)}</td>
                          <td
                            className={`px-3 py-2 text-right ${sumDiff === null
                              ? "text-ink-subtle"
                              : sumDiff < 0
                                ? "text-rose-600"
                                : sumDiff > 0
                                  ? "text-emerald-600"
                                  : "text-ink"
                              }`}
                          >
                            {sumDiff === null ? "—" : `${sumDiff >= 0 ? "+" : ""}${formatCurrency(sumDiff)}`}
                          </td>
                        </tr>
                      );
                    })()}
                  </tfoot>
                </table>
              </div>

              {/* Mobile cards (360px): Sale / Cash / UPI + Total / Diff */}
              <div className="md:hidden space-y-2.5">
                {quickEmployees.map((emp) => {
                  const d = quickDrafts[emp.uuid] ?? {
                    sale_amount: "",
                    cash_handed_over: "",
                    personal_upi_amount: "",
                  };
                  const nozCalc = calcEmployeeNozzleTotal(emp);
                  const effectiveSale =
                    d.sale_amount !== ""
                      ? Number(d.sale_amount) || 0
                      : nozCalc.allReady && nozCalc.totalAmt > 0
                        ? nozCalc.totalAmt
                        : null;
                  const cashVal = Number(d.cash_handed_over) || 0;
                  const upiVal = Number(d.personal_upi_amount) || 0;
                  const total = cashVal + upiVal;
                  const diff = effectiveSale !== null ? total - effectiveSale : null;
                  const isShort = diff !== null && diff < -0.5;
                  const isExtra = diff !== null && diff > 0.5;
                  const isMatched = diff !== null && !isShort && !isExtra;
                  return (
                    <div
                      key={`qgm-${emp.uuid}`}
                      className={`rounded-xl border p-3 space-y-2 text-xs ${
                        isShort
                          ? "border-rose-500/60 bg-rose-500/8"
                          : isExtra
                            ? "border-amber-500/60 bg-amber-500/8"
                            : isMatched
                              ? "border-emerald-500/50 bg-emerald-500/5"
                              : "border-hairline bg-surface-2/50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-ink truncate">{emp.full_name}</span>
                        {diff !== null && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-mono font-bold shrink-0 ${
                              isShort
                                ? "bg-rose-500/20 text-rose-700 dark:text-rose-300"
                                : isExtra
                                  ? "bg-amber-500/20 text-amber-800 dark:text-amber-300"
                                  : "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                            }`}
                          >
                            {isShort
                              ? `Short ${formatCurrency(diff)}`
                              : isExtra
                                ? `Extra +${formatCurrency(diff)}`
                                : "Matched ✓"}
                          </span>
                        )}
                      </div>
                      {upiAccounts.length > 0 && (
                        <select
                          aria-label={`UPI account for ${emp.full_name}`}
                          value={emp.upi_account_uuid ?? ""}
                          disabled={updateUpiMutation.isPending}
                          onChange={(e) =>
                            updateUpiMutation.mutate({
                              uuid: emp.uuid,
                              upiUuid: e.target.value,
                            })
                          }
                          className="h-8 w-full rounded-lg border border-hairline bg-white dark:bg-surface-1 px-2 text-[11px] text-ink-muted"
                        >
                          <option value="">No UPI account assigned</option>
                          {upiAccounts.map((u) => (
                            <option key={u.uuid} value={u.uuid}>
                              {u.name} ({u.provider})
                            </option>
                          ))}
                        </select>
                      )}
                      {renderNozzleControl(emp)}
                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            [
                              "sale_amount",
                              nozCalc.totalLiters > 0
                                ? `Sale (${nozCalc.totalLiters.toFixed(1)} L)`
                                : "Sale (₹)",
                              "0",
                            ],
                            ["cash_handed_over", "Cash (₹)", "0"],
                            ["personal_upi_amount", "UPI (₹)", "0"],
                          ] as const
                        ).map(([field, label, ph]) => (
                          <label key={field} className="space-y-0.5">
                            <span className="text-[10px] text-ink-muted block truncate">{label}</span>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              disabled={Boolean(dailySummary?.is_day_locked)}
                              data-q-scope="mobile"
                              value={d[field]}
                              placeholder={ph}
                              onChange={(e) => updateQuickField(emp.uuid, field, e.target.value)}
                              onKeyDown={onQuickEnter}
                              className="h-9 w-full rounded-lg border border-hairline bg-white dark:bg-surface-1 px-2 text-right font-mono text-ink disabled:opacity-50"
                            />
                          </label>
                        ))}
                      </div>
                      {/* Mobile clear Cash+UPI vs Net Sale diff bar */}
                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-hairline/70 font-mono text-[11px]">
                        <div>
                          <span className="block text-[9px] font-sans uppercase text-ink-muted">Net Sale</span>
                          <span className="font-bold text-ink">
                            {effectiveSale !== null ? formatCurrency(effectiveSale) : "—"}
                          </span>
                        </div>
                        <div className="text-center">
                          <span className="block text-[9px] font-sans uppercase text-ink-muted">Cash+UPI</span>
                          <span className="font-bold text-ink">{formatCurrency(total)}</span>
                        </div>
                        <div className="text-right">
                          <span className="block text-[9px] font-sans uppercase text-ink-muted">Diff</span>
                          <span
                            className={`font-bold ${
                              diff === null
                                ? "text-ink-subtle"
                                : isShort
                                  ? "text-rose-600"
                                  : isExtra
                                    ? "text-amber-700 dark:text-amber-300"
                                    : "text-emerald-600"
                            }`}
                          >
                            {diff === null
                              ? "—"
                              : isMatched
                                ? "₹0 ✓"
                                : `${diff > 0 ? "+" : ""}${formatCurrency(diff)}`}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Per-UPI-account total strip */}
              {upiAccounts.length > 0 && (() => {
                const byUpi = new Map<string, { label: string; total: number }>();
                for (const u of upiAccounts) {
                  byUpi.set(u.uuid, { label: u.name, total: 0 });
                }
                let unassigned = 0;
                for (const emp of quickEmployees) {
                  const val = Number(quickDrafts[emp.uuid]?.personal_upi_amount) || 0;
                  if (emp.upi_account_uuid && byUpi.has(emp.upi_account_uuid)) {
                    byUpi.get(emp.upi_account_uuid)!.total += val;
                  } else if (val > 0) {
                    unassigned += val;
                  }
                }
                return (
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-mono">
                    <span className="inline-flex items-center gap-1 font-sans font-semibold text-ink-muted">
                      <Smartphone size={12} className="text-emerald-500" /> By UPI account:
                    </span>
                    {Array.from(byUpi.entries()).map(([uuid, g]) => (
                      <span
                        key={uuid}
                        className="rounded-full border border-hairline bg-surface-2 px-2.5 py-0.5 text-ink"
                      >
                        {g.label}: <strong>{formatCurrency(g.total)}</strong>
                      </span>
                    ))}
                    {unassigned > 0 && (
                      <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-amber-700 dark:text-amber-300">
                        Unassigned: <strong>{formatCurrency(unassigned)}</strong>
                      </span>
                    )}
                  </div>
                );
              })()}
            </>
          )}
        </div>
        );
      })()}

      {/* Staff Cards (mobile-first 360px & desktop) */}
      {viewTab !== "salary" && (isLoading ? (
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
                      <p className="text-xs text-ink-muted flex flex-wrap items-center gap-1.5">
                        <span>{emp.role}</span>
                        {emp.upi_account_name && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                            <Smartphone size={10} /> {emp.upi_account_name}
                          </span>
                        )}
                        {(emp.assigned_nozzle_uuids ?? []).map((id) => {
                          const n = nozzleMap.get(id);
                          return n ? (
                            <span
                              key={id}
                              className="inline-flex items-center gap-0.5 rounded bg-blue-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-300"
                            >
                              <Fuel size={10} /> {n.dispenser_name}·{n.nozzle_name}
                            </span>
                          ) : null;
                        })}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${emp.is_active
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
      ))}

      {/* Quick Tools & Monthly Payroll */}
      {viewTab !== "salary" && (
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
      )}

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
          {upiAccounts.length > 0 && (
            <select
              value={upiAccountUuid}
              onChange={(e) => setUpiAccountUuid(e.target.value)}
              className="w-full h-11 rounded-lg border border-hairline bg-surface-2 px-3 text-ink"
            >
              <option value="">Default UPI Account (optional)</option>
              {upiAccounts.map((u) => (
                <option key={u.uuid} value={u.uuid}>
                  {u.name} ({u.provider})
                </option>
              ))}
            </select>
          )}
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

      {/* Assign Nozzles + Sale Calculator Sheet (tap 1 nozzle in a pair → selects both!) */}
      <ResponsiveSheet
        open={Boolean(nozzleSheetEmp)}
        onOpenChange={(o) => !o && setNozzleSheetEmp(null)}
        title={`Nozzles — ${nozzleSheetEmp?.full_name ?? ""}`}
        dialogClassName="max-w-md bg-surface-1 p-5"
      >
        {nozzleSheetEmp && (() => {
          const liveEmp =
            employees.find((e) => e.uuid === nozzleSheetEmp.uuid) ?? nozzleSheetEmp;
          const assigned = liveEmp.assigned_nozzle_uuids ?? [];
          const calcs = assigned
            .map((id) => ({ id, info: calcNozzleSale(id) }))
            .filter(
              (x): x is { id: string; info: NonNullable<ReturnType<typeof calcNozzleSale>> } =>
                Boolean(x.info)
            );
          const totalAmt = calcs.reduce((s, c) => s + (c.info.amount ?? 0), 0);

          return (
            <div className="space-y-4 text-xs">
              {nozzlePairs.length > 0 && (
                <div className="space-y-1.5">
                  <p className="font-bold text-ink-muted uppercase text-[10px]">
                    1-Tap Nozzle Pairs
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {nozzlePairs.map((pair) => {
                      const active = pair.nozzle_uuids.every((id) => assigned.includes(id));
                      return (
                        <button
                          key={pair.id}
                          type="button"
                          disabled={updateNozzlesMutation.isPending}
                          onClick={() =>
                            updateNozzlesMutation.mutate({
                              uuid: liveEmp.uuid,
                              nozzleUuids: active ? [] : pair.nozzle_uuids,
                            })
                          }
                          className={`rounded-lg border px-2.5 py-1.5 font-bold cursor-pointer ${
                            active
                              ? "bg-[#2563EB] text-white border-[#2563EB]"
                              : "bg-surface-2 text-ink border-hairline hover:bg-surface-3"
                          }`}
                        >
                          {pair.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <p className="font-bold text-ink-muted uppercase text-[10px]">
                    Tap a nozzle {nozzlePairs.length > 0 ? "(auto-selects its pair)" : ""}
                  </p>
                  <button
                    type="button"
                    onClick={() => setPairConfigOpen(true)}
                    className="text-[11px] font-semibold text-[#2563EB] hover:underline cursor-pointer"
                  >
                    Configure pairs
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {orderedNozzles.map((n) => {
                    const selected = assigned.includes(n.nozzle_uuid);
                    const pair = nozzlePairs.find((p) => p.nozzle_uuids.includes(n.nozzle_uuid));
                    return (
                      <button
                        key={n.nozzle_uuid}
                        type="button"
                        disabled={updateNozzlesMutation.isPending}
                        onClick={() => toggleNozzleWithPair(liveEmp, n.nozzle_uuid)}
                        className={`rounded-xl border px-3 py-2 text-left cursor-pointer transition ${
                          selected
                            ? "bg-blue-500/15 border-blue-500 text-blue-700 dark:text-blue-300"
                            : "bg-surface-2 border-hairline text-ink hover:bg-surface-3"
                        }`}
                      >
                        <div className="font-bold flex items-center justify-between">
                          <span>{n.dispenser_name} · {n.nozzle_name}</span>
                          {pair && (
                            <span className="text-[9px] rounded bg-surface-1 px-1 py-0.5 text-ink-muted">
                              {pair.label}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-ink-muted">
                          {n.fuel_type} · Last {Number(n.opening_reading ?? 0).toLocaleString("en-IN")}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {calcs.length > 0 && (() => {
                const closedCount = calcs.filter((c) => c.info.amount !== null).length;
                const allReady = closedCount === calcs.length;
                return (
                <div className="rounded-xl border border-hairline bg-surface-2/60 p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="font-bold text-ink">Sale from Initial &amp; Closing readings</p>
                    <span className="text-[10px] font-mono text-ink-muted">
                      {closedCount}/{calcs.length} ready
                    </span>
                  </div>
                  <div className="grid grid-cols-12 gap-1 text-[10px] font-semibold uppercase text-ink-muted">
                    <span className="col-span-4">Nozzle</span>
                    <span className="col-span-3 text-right">Initial</span>
                    <span className="col-span-3 text-right">Closing</span>
                    <span className="col-span-2 text-right">Sale</span>
                  </div>
                  {calcs.map(({ id, info }) => (
                    <div key={id} className="grid grid-cols-12 gap-1 items-center font-mono text-[11px]">
                      <div className="col-span-4 min-w-0">
                        <div className="font-bold text-ink truncate">{info.label}</div>
                        <div className="text-[9px] text-ink-muted">
                          {info.fuel_type} ₹{info.rate.toFixed(2)}/L
                          {info.liters !== null && ` · ${info.liters.toFixed(1)}L`}
                        </div>
                      </div>
                      <input
                        type="number"
                        step="0.01"
                        value={initialMeterDrafts[id] ?? String(info.opening)}
                        onChange={(e) =>
                          setInitialMeterDrafts((prev) => ({ ...prev, [id]: e.target.value }))
                        }
                        className="col-span-3 h-7 rounded border border-hairline bg-surface-1 px-1.5 text-right text-ink"
                        title="Initial / last closing reading"
                      />
                      <input
                        type="number"
                        step="0.01"
                        placeholder="Close"
                        value={
                          nowMeterDrafts[id] !== undefined
                            ? nowMeterDrafts[id]
                            : info.hasSavedClosing
                              ? String(info.closing)
                              : ""
                        }
                        onChange={(e) =>
                          setNowMeterDrafts((prev) => ({ ...prev, [id]: e.target.value }))
                        }
                        className="col-span-3 h-7 rounded border border-hairline bg-surface-1 px-1.5 text-right text-ink"
                        title="Today's closing reading"
                      />
                      <span className="col-span-2 font-bold text-emerald-600 text-right">
                        {info.amount !== null ? formatCurrency(info.amount) : "—"}
                      </span>
                    </div>
                  ))}
                  {!allReady && (
                    <p className="text-[10px] text-amber-700 dark:text-amber-300">
                      Enter Initial &amp; Closing reading for all {calcs.length} nozzles to calculate the full sale.
                    </p>
                  )}
                  {allReady && totalAmt > 0 && !dailySummary?.is_day_locked && (
                    <button
                      type="button"
                      onClick={() => {
                        updateQuickField(liveEmp.uuid, "sale_amount", totalAmt.toFixed(2));
                        setNozzleSheetEmp(null);
                      }}
                      className="w-full min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                    >
                      Use Combined Sale {formatCurrency(totalAmt)}
                    </button>
                  )}
                </div>
                );
              })()}
            </div>
          );
        })()}
      </ResponsiveSheet>

      {/* Configure Nozzle Pairs Sheet (e.g. Side A = N1+N3, Side B = N2+N4) */}
      <ResponsiveSheet
        open={pairConfigOpen}
        onOpenChange={setPairConfigOpen}
        title="Configure Nozzle Pairs"
        dialogClassName="max-w-md bg-surface-1 p-5"
      >
        <div className="space-y-4 text-xs">
          <p className="text-ink-muted">
            Group nozzles that one attendant operates together (e.g. <strong>N1 + N3</strong> or <strong>A1 + A2</strong>). Clicking either nozzle automatically selects the whole pair.
          </p>

          {nozzlePairs.length > 0 && (
            <div className="divide-y divide-hairline rounded-xl border border-hairline bg-surface-2/50">
              {nozzlePairs.map((pair) => (
                <div key={pair.id} className="flex items-center justify-between px-3 py-2">
                  <div>
                    <p className="font-bold text-ink">{pair.label}</p>
                    <p className="text-[10px] text-ink-muted">
                      {pair.nozzle_uuids
                        .map((id) => {
                          const n = nozzleMap.get(id);
                          return n ? `${n.dispenser_name}·${n.nozzle_name}` : id;
                        })
                        .join(" + ")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => savePairs(nozzlePairs.filter((p) => p.id !== pair.id))}
                    className="p-1.5 rounded text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    title="Delete pair"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2 border-t border-hairline pt-3">
            <input
              value={newPairLabel}
              onChange={(e) => setNewPairLabel(e.target.value)}
              placeholder="Pair name (optional, e.g. Side A)"
              className="w-full h-10 rounded-lg border border-hairline bg-surface-2 px-3 text-ink"
            />
            <div className="grid grid-cols-2 gap-1.5">
              {orderedNozzles.map((n) => {
                const picked = newPairUuids.includes(n.nozzle_uuid);
                return (
                  <button
                    key={n.nozzle_uuid}
                    type="button"
                    onClick={() =>
                      setNewPairUuids((prev) =>
                        picked ? prev.filter((x) => x !== n.nozzle_uuid) : [...prev, n.nozzle_uuid]
                      )
                    }
                    className={`h-9 rounded-lg border px-2 font-semibold cursor-pointer ${
                      picked
                        ? "bg-[#2563EB] text-white border-[#2563EB]"
                        : "bg-surface-2 text-ink border-hairline"
                    }`}
                  >
                    {n.dispenser_name} · {n.nozzle_name}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              disabled={newPairUuids.length < 2}
              onClick={() => {
                const autoLabel = newPairUuids
                  .map((id) => nozzleMap.get(id)?.nozzle_name)
                  .filter(Boolean)
                  .join("+");
                savePairs([
                  ...nozzlePairs,
                  {
                    id: `pair-${Date.now()}`,
                    label: newPairLabel.trim() || autoLabel,
                    nozzle_uuids: newPairUuids,
                  },
                ]);
                setNewPairLabel("");
                setNewPairUuids([]);
                toast.success("Nozzle pair saved!");
              }}
              className="w-full min-h-[42px] rounded-xl bg-[#C2410C] hover:bg-[#9A3412] text-white font-bold disabled:opacity-40 cursor-pointer"
            >
              Save Pair ({newPairUuids.length} selected)
            </button>
          </div>
        </div>
      </ResponsiveSheet>
    </div>
  );
}
