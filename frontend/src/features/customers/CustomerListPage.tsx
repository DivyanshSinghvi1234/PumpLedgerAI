import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import api from "@/api/client";
import { getWhatsAppShareUrl } from "@/lib/whatsapp";
import { formatCurrency, getTodayDateString } from "@/lib/utils";
import paymentService from "@/features/payments/services/paymentService";
import vehicleService from "@/features/vehicles/services/vehicleService";
import voucherService from "@/features/vouchers/services/voucherService";
import inventoryService from "@/features/inventory/services/inventoryService";
import { generateIdempotencyKey } from "@/lib/offlineQueue";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";

import LoadingState from "@/components/common/LoadingState";
import TableExportButton from "@/components/common/TableExportButton";
import { PartyCard } from "@/components/common/PartyCard";
import { StatusBanner } from "@/components/common/StatusBanner";
import { ResponsiveSheet } from "@/components/common/ResponsiveSheet";
import { BigButton } from "@/components/common/BigButton";
import ReceivePaymentDialog from "@/features/payments/components/ReceivePaymentDialog";

import CustomerTable from "./components/CustomerTable";
import CustomerDialog from "./components/CustomerDialog";
import DeleteCustomerDialog from "./components/DeleteCustomerDialog";
import WhatsAppDigestDialog from "./components/WhatsAppDigestDialog";

import { useCustomerList } from "./hooks/useCustomerList";
import { useDeleteCustomer } from "./hooks/useDeleteCustomer";

import type { Customer } from "./types/customer";
import type { FuelType } from "@/types/voucher";

import { MessageCircle, GitMerge, LayoutGrid, Table as TableIcon, Plus, Smartphone, CheckCircle2 } from "lucide-react";

type FilterChip = "ALL" | "OVERDUE" | "OVER_LIMIT" | "SETTLED";

function buildPoliteReminderMessage(
  name: string,
  balance: number,
  overdueDays: number,
  upiId: string
): string {
  const balText = formatCurrency(balance);
  let oldestDateStr = "";
  if (overdueDays > 0) {
    const dt = new Date();
    dt.setDate(dt.getDate() - overdueDays);
    oldestDateStr = dt.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  }
  const agePart =
    overdueDays > 0
      ? ` (oldest unpaid bill ${oldestDateStr} — ${overdueDays} days overdue)`
      : "";
  const upiPart = upiId.trim() ? `\nUPI ID: ${upiId.trim()}` : "";
  return `Hello ${name}, your petrol pump account has an outstanding balance of ${balText}${agePart}. Kindly settle at your convenience.${upiPart}\nThank you.`;
}

interface CustomerListPageProps {
  openAddTrigger?: number;
  hideInlineAddButton?: boolean;
}

export default function CustomerListPage({
  openAddTrigger = 0,
  hideInlineAddButton = false,
}: CustomerListPageProps = {}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasRole } = useCurrentUser();
  const canManage = hasRole("ADMIN", "MANAGER");

  const [search, setSearch] = useState("");
  const [filterChip, setFilterChip] = useState<FilterChip>("ALL");
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [page, setPage] = useState(1);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [digestOpen, setDigestOpen] = useState(false);

  const [selectedCustomer, setSelectedCustomer] = useState<Customer>();

  // UPI ID stored alongside CustomerLedgerPage ("pump_upi_id") for WhatsApp reminders
  const [upiId, setUpiId] = useState(() => localStorage.getItem("pump_upi_id") || "");
  const [editingUpi, setEditingUpi] = useState(false);
  const [upiDraft, setUpiDraft] = useState(upiId);

  // Quick "Paisa mila" ReceivePaymentDialog state pre-filled for picked customer
  const [paySheetOpen, setPaySheetOpen] = useState(false);
  const [payDefaults, setPayDefaults] = useState<{
    customer_uuid?: string;
    customer_name?: string;
    amount?: number;
  }>();

  // Quick "Udhaar diya" Credit Slip Sheet state
  const [creditTarget, setCreditTarget] = useState<{
    uuid: string;
    name: string;
    balance: number;
    creditLimit: number;
  } | null>(null);
  const [creditFuel, setCreditFuel] = useState<FuelType>("DIESEL");
  const [creditVehicle, setCreditVehicle] = useState("");
  const [creditAmount, setCreditAmount] = useState("");
  const [creditLiters, setCreditLiters] = useState("");
  const [creditAllowOverLimit, setCreditAllowOverLimit] = useState(false);
  const [creditOverrideReason, setCreditOverrideReason] = useState("");
  const [creditSubmitting, setCreditSubmitting] = useState(false);

  useEffect(() => {
    if (openAddTrigger > 0) {
      setSelectedCustomer(undefined);
      setDialogOpen(true);
    }
  }, [openAddTrigger]);

  const deleteMutation = useDeleteCustomer();
  const todayStr = getTodayDateString();

  const { data: riskScores = [] } = useQuery({
    queryKey: ["customer-risk-scores"],
    queryFn: async () => {
      const res = await api.get("/v1/customers/risk-scores");
      return res.data as Array<{
        customer_uuid: string;
        name: string;
        mobile: string | null;
        outstanding_balance: number;
        credit_limit: number;
        overdue_days: number;
        risk_score: "RED" | "AMBER" | "GREEN";
        collection_stage: "SOFT_HOLD" | "DAY_15_REMINDER" | "CURRENT";
      }>;
    },
    enabled: canManage,
  });

  const { data: duplicates = [] } = useQuery({
    queryKey: ["customer-duplicates"],
    queryFn: async () => {
      const res = await api.get("/v1/customers/duplicates");
      return res.data as Array<{
        key: string;
        customers: Array<{ uuid: string; name: string; mobile: string | null; outstanding_balance: number }>;
      }>;
    },
    enabled: canManage,
  });

  const { data: vehiclesData } = useQuery({
    queryKey: ["vehicles-for-party-search"],
    queryFn: () => vehicleService.getVehicles({ page: 1, page_size: 500 }),
    staleTime: 60_000,
  });

  const { data: schedules } = useQuery({
    queryKey: ["priceSchedules"],
    queryFn: () => inventoryService.getPriceSchedules(),
    staleTime: 60_000,
  });

  const mergeMutation = useMutation({
    mutationFn: async ({ source_uuid, target_uuid }: { source_uuid: string; target_uuid: string }) => {
      const res = await api.post("/v1/customers/merge", { source_uuid, target_uuid });
      return res.data;
    },
    onSuccess: (res) => {
      toast.success(`Merged into ${res.target_name}.`);
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      queryClient.invalidateQueries({ queryKey: ["customer-duplicates"] });
      queryClient.invalidateQueries({ queryKey: ["customer-risk-scores"] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail || "Merge failed."),
  });

  const { data: todayPayments } = useQuery({
    queryKey: ["payments-today-kpi", todayStr],
    queryFn: () => paymentService.getPayments({ payment_date: todayStr, page_size: 100 }),
  });

  const {
    data,
    isLoading,
    isError,
    refetch,
  } = useCustomerList({
    search: viewMode === "table" ? search : undefined,
    page: viewMode === "cards" ? 1 : page,
    page_size: viewMode === "cards" ? 200 : 20,
  });

  const riskByUuid = useMemo(() => {
    const map = new Map<string, (typeof riskScores)[number]>();
    for (const r of riskScores) {
      map.set(r.customer_uuid, r);
    }
    return map;
  }, [riskScores]);

  const vehiclesByCustomer = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const v of vehiclesData?.items ?? []) {
      const arr = map.get(v.customer_uuid) ?? [];
      arr.push(v.vehicle_number);
      map.set(v.customer_uuid, arr);
    }
    return map;
  }, [vehiclesData]);

  // Enrich, filter (by name, phone, code, or last-4 vehicle digits), and sort by MOST OVERDUE by default
  const sortedParties = useMemo(() => {
    const raw = data?.items ?? [];
    const term = search.trim().toLowerCase();

    const enriched = raw.map((c) => {
      const risk = riskByUuid.get(c.uuid);
      const balance = Number(risk?.outstanding_balance ?? c.outstanding_balance ?? 0);
      const creditLimit = Number(risk?.credit_limit ?? c.credit_limit ?? 0);
      const overdueDays = Number(risk?.overdue_days ?? 0);
      const vehicles = vehiclesByCustomer.get(c.uuid) ?? [];
      const matchedVehicle = term
        ? vehicles.find((vn) => vn.toLowerCase().includes(term) || vn.slice(-4).toLowerCase() === term)
        : undefined;
      return {
        customer: c,
        balance,
        creditLimit,
        overdueDays,
        riskScore: risk?.risk_score ?? (creditLimit > 0 && balance > creditLimit ? "RED" : "GREEN"),
        vehicles,
        matchedVehicle,
      };
    });

    const filtered = enriched.filter((item) => {
      if (term) {
        const nameHit = item.customer.name.toLowerCase().includes(term);
        const phoneHit = (item.customer.mobile ?? "").toLowerCase().includes(term);
        const codeHit = (item.customer.customer_code ?? "").toLowerCase().includes(term);
        const vehicleHit = Boolean(item.matchedVehicle);
        if (!nameHit && !phoneHit && !codeHit && !vehicleHit) return false;
      }

      if (filterChip === "OVERDUE") return item.overdueDays > 0 && item.balance > 0;
      if (filterChip === "OVER_LIMIT") return item.creditLimit > 0 && item.balance > item.creditLimit;
      if (filterChip === "SETTLED") return item.balance <= 0;
      return true;
    });

    // Most overdue first, then highest balance due, then name
    filtered.sort((a, b) => {
      if (b.overdueDays !== a.overdueDays) return b.overdueDays - a.overdueDays;
      if (b.balance !== a.balance) return b.balance - a.balance;
      return a.customer.name.localeCompare(b.customer.name);
    });

    return filtered;
  }, [data?.items, riskByUuid, vehiclesByCustomer, search, filterChip]);

  const totalReceivable =
    riskScores.length > 0
      ? riskScores.reduce((acc, r) => acc + Math.max(0, Number(r.outstanding_balance ?? 0)), 0)
      : (data?.items ?? []).reduce((acc, c) => acc + Math.max(0, Number(c.outstanding_balance ?? 0)), 0);

  const overdue15Customers = riskScores.filter(
    (r) => Number(r.overdue_days ?? 0) > 15 && Number(r.outstanding_balance ?? 0) > 0
  );
  const overdue15Total = overdue15Customers.reduce((acc, r) => acc + Number(r.outstanding_balance ?? 0), 0);
  const collectedTodayTotal = (todayPayments?.items ?? []).reduce((acc, p) => acc + Number(p.amount ?? 0), 0);

  const activeRateForCreditFuel = useMemo(() => {
    const active = schedules?.find((s) => s.fuel_type === creditFuel && s.is_applied);
    return active ? Number(active.rate) : creditFuel === "DIESEL" ? 90 : 95;
  }, [schedules, creditFuel]);

  function handleCreate() {
    setSelectedCustomer(undefined);
    setDialogOpen(true);
  }

  function handleEdit(customer: Customer) {
    setSelectedCustomer(customer);
    setDialogOpen(true);
  }

  function handleDelete(customer: Customer) {
    setSelectedCustomer(customer);
    setDeleteOpen(true);
  }

  async function confirmDelete() {
    if (!selectedCustomer) return;
    await deleteMutation.mutateAsync(selectedCustomer.uuid);
    setDeleteOpen(false);
    setSelectedCustomer(undefined);
  }

  function openCreditSheet(item: { customer: Customer; balance: number; creditLimit: number; vehicles: string[] }) {
    setCreditTarget({
      uuid: item.customer.uuid,
      name: item.customer.name,
      balance: item.balance,
      creditLimit: item.creditLimit,
    });
    setCreditFuel("DIESEL");
    setCreditVehicle(item.vehicles[0] ?? "");
    setCreditAmount("");
    setCreditLiters("");
    setCreditAllowOverLimit(false);
    setCreditOverrideReason("");
  }

  async function handleSaveQuickCredit(e: React.FormEvent) {
    e.preventDefault();
    if (!creditTarget) return;
    const amt = Number(creditAmount || 0);
    const qty = Number(creditLiters || (amt > 0 && activeRateForCreditFuel > 0 ? amt / activeRateForCreditFuel : 0));
    if (amt <= 0 || qty <= 0) {
      toast.error("Amount and litres must be greater than zero.");
      return;
    }

    const projected = creditTarget.balance + amt;
    const isOverLimit = creditTarget.creditLimit > 0 && projected > creditTarget.creditLimit;
    if (isOverLimit && !canManage) {
      toast.error("Ask Manager for Approval — credit limit exceeded.");
      return;
    }
    if (isOverLimit && canManage && !creditAllowOverLimit) {
      toast.error("Tick the override checkbox and enter a reason to allow credit above limit.");
      return;
    }
    if (isOverLimit && canManage && !creditOverrideReason.trim()) {
      toast.error("Please enter a reason for allowing over-limit credit.");
      return;
    }

    setCreditSubmitting(true);
    try {
      const invNum = `UDH-${Date.now().toString().slice(-6)}`;
      await voucherService.createVoucher(
        {
          invoice_number: invNum,
          invoice_date: todayStr,
          customer_uuid: creditTarget.uuid,
          customer_name: creditTarget.name,
          vehicle_number: creditVehicle.trim() || undefined,
          fuel_type: creditFuel,
          quantity_liters: Number(qty.toFixed(2)),
          rate_per_liter: Number(activeRateForCreditFuel.toFixed(2)),
          total_amount: Number(amt.toFixed(2)),
          payment_mode: "CREDIT",
          override_credit_limit: isOverLimit && canManage && creditAllowOverLimit,
          remarks:
            isOverLimit && creditOverrideReason.trim()
              ? `Manager override: ${creditOverrideReason.trim()}`
              : "Quick credit entry from party card",
        },
        generateIdempotencyKey()
      );
      toast.success(`Recorded ${formatCurrency(amt)} credit for ${creditTarget.name}.`);
      setCreditTarget(null);
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      queryClient.invalidateQueries({ queryKey: ["customer-risk-scores"] });
      queryClient.invalidateQueries({ queryKey: ["vouchers"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not save credit entry.");
    } finally {
      setCreditSubmitting(false);
    }
  }

  const creditAmtNum = Number(creditAmount || 0);
  const creditOverLimitProjected =
    creditTarget !== null &&
    creditTarget.creditLimit > 0 &&
    creditTarget.balance + creditAmtNum > creditTarget.creditLimit;

  if (isLoading) {
    return <LoadingState variant="table" />;
  }

  if (isError) {
    return (
      <div className="space-y-4">
        <StatusBanner
          tone="problem"
          title="Unable to load credit parties"
          description="Could not load party data from server. Retry to reload."
        />
        <BigButton variant="secondary" size="md" onClick={() => refetch()}>
          Retry
        </BigButton>
      </div>
    );
  }

  const customerOptions = (data?.items ?? []).map((c) => ({
    label: c.name,
    value: c.uuid,
  }));

  return (
    <div className="space-y-4">
      {/* Top 3-Card KPI Strip (Manager / Admin shows full receivables; distinct from loading/error) */}
      {canManage && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-4">
            <span className="text-xs font-medium text-[#4B5563] block">Total Due</span>
            <p className="mt-1 text-[28px] font-bold text-[#111827] tabular-nums">
              {formatCurrency(totalReceivable)}
            </p>
            <p className="mt-0.5 text-xs text-[#4B5563] tabular-nums">
              {sortedParties.filter((p) => p.balance > 0).length} active credit parties
            </p>
          </div>
          <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-4">
            <span className="text-xs font-medium text-[#4B5563] block">15+ Days Overdue</span>
            <p className="mt-1 text-[28px] font-bold text-[#B91C1C] tabular-nums">
              {formatCurrency(overdue15Total)}
            </p>
            <p className="mt-0.5 text-xs text-[#4B5563] tabular-nums">
              {overdue15Customers.length} {overdue15Customers.length === 1 ? "party" : "parties"} need follow-up
            </p>
          </div>
          <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-4">
            <span className="text-xs font-medium text-[#4B5563] block">Collected Today</span>
            <p className="mt-1 text-[28px] font-bold text-[#111827] tabular-nums">
              {formatCurrency(collectedTodayTotal)}
            </p>
            <p className="mt-0.5 text-xs text-[#4B5563] tabular-nums">
              {todayPayments?.items?.length ?? 0} {(todayPayments?.items?.length ?? 0) === 1 ? "entry" : "entries"} today
            </p>
          </div>
        </div>
      )}

      {/* Search + Station UPI ID + Toolbar + View Switch */}
      <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-3.5 space-y-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
          <input
            aria-label="Search credit parties"
            className="w-full sm:max-w-md min-h-[48px] rounded-[12px] border border-[#D1D5DB] bg-white px-3.5 py-2 text-base text-[#111827] outline-none placeholder:text-[#6B7280] focus:border-[#C2410C]"
            placeholder="Name, phone, or last 4 digits of vehicle..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />

          <div className="flex flex-wrap items-center gap-2">
            <TableExportButton
              filename="customers"
              rows={data?.items ?? []}
              columns={[
                { header: "Name", accessor: (c) => c.name },
                { header: "Mobile", accessor: (c) => c.mobile },
                { header: "Email", accessor: (c) => c.email },
                { header: "GSTIN", accessor: (c) => c.gst_number },
                { header: "Outstanding Balance", accessor: (c) => c.outstanding_balance },
              ]}
            />
            {canManage && (
              <button
                type="button"
                onClick={() => setDigestOpen(true)}
                className="min-h-[40px] rounded-[12px] border border-[#D1D5DB] bg-white text-[#111827] hover:bg-[#F9FAFB] px-3.5 py-2 cursor-pointer transition-colors flex items-center gap-2 text-xs font-bold whitespace-nowrap"
              >
                <MessageCircle size={15} />
                Monthly WhatsApp Digest
              </button>
            )}

            {/* Cards / Table toggle */}
            <div className="inline-flex rounded-[12px] border border-[#D1D5DB] bg-[#F3F4F6] p-1">
              <button
                type="button"
                onClick={() => setViewMode("cards")}
                className={`min-h-[38px] px-3 rounded-[8px] text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                  viewMode === "cards"
                    ? "bg-white text-[#111827] border border-[#D1D5DB] shadow-xs"
                    : "text-[#4B5563] border border-transparent"
                }`}
              >
                <LayoutGrid size={14} /> Cards
              </button>
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={`min-h-[38px] px-3 rounded-[8px] text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                  viewMode === "table"
                    ? "bg-white text-[#111827] border border-[#D1D5DB] shadow-xs"
                    : "text-[#4B5563] border border-transparent"
                }`}
              >
                <TableIcon size={14} /> Table
              </button>
            </div>

            {canManage && !hideInlineAddButton && (
              <BigButton variant="primary" size="md" onClick={handleCreate}>
                <Plus size={16} /> Add Party
              </BigButton>
            )}
          </div>
        </div>

        {/* Filter chips + UPI Reminder ID */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { id: "ALL", label: "All" },
              { id: "OVERDUE", label: "Overdue" },
              { id: "OVER_LIMIT", label: "Over Limit" },
              { id: "SETTLED", label: "Settled (₹0)" },
            ] as { id: FilterChip; label: string }[]).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilterChip(chip.id)}
                className={`min-h-[38px] rounded-full px-3.5 text-xs font-bold border transition cursor-pointer ${
                  filterChip === chip.id
                    ? "bg-[#FFF7ED] text-[#C2410C] border-[#C2410C]"
                    : "bg-white text-[#4B5563] border-[#D1D5DB] hover:bg-[#F9FAFB]"
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs">
            {editingUpi ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={upiDraft}
                  onChange={(e) => setUpiDraft(e.target.value)}
                  placeholder="pump@upi"
                  className="min-h-[36px] rounded-[8px] border border-[#D1D5DB] bg-white px-2.5 text-xs text-[#111827] w-40"
                />
                <button
                  type="button"
                  onClick={() => {
                    localStorage.setItem("pump_upi_id", upiDraft.trim());
                    setUpiId(upiDraft.trim());
                    setEditingUpi(false);
                    toast.success("WhatsApp reminder UPI ID saved.");
                  }}
                  className="min-h-[36px] rounded-[8px] border border-[#D1D5DB] bg-white text-[#111827] hover:bg-[#F9FAFB] px-2.5 font-bold cursor-pointer"
                >
                  Save
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setUpiDraft(upiId);
                  setEditingUpi(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-semibold text-[#4B5563] hover:text-[#111827] cursor-pointer"
              >
                <Smartphone size={13} />
                {upiId ? `UPI ID: ${upiId}` : "Add UPI ID for WhatsApp"}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Duplicate Customers Auto-Detector */}
      {canManage && duplicates.length > 0 && (
        <div className="rounded-[14px] border border-[#92400E]/30 bg-[#FEF3C7] p-3.5 text-xs space-y-2">
          <div className="font-bold text-[#92400E] flex items-center gap-1.5">
            <GitMerge size={14} /> Possible duplicate parties ({duplicates.length})
          </div>
          <div className="space-y-1.5">
            {duplicates.slice(0, 3).map((grp) => {
              const primary = grp.customers[0];
              const dup = grp.customers[1];
              return (
                <div
                  key={grp.key}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#92400E]/20 bg-white px-3 py-2"
                >
                  <span className="text-[#111827]">
                    <strong>{primary.name}</strong> ({formatCurrency(primary.outstanding_balance)}) ↔{" "}
                    <strong>{dup.name}</strong> ({formatCurrency(dup.outstanding_balance)})
                  </span>
                  <button
                    type="button"
                    disabled={mergeMutation.isPending}
                    onClick={() => mergeMutation.mutate({ source_uuid: dup.uuid, target_uuid: primary.uuid })}
                    className="rounded-[10px] bg-[#C2410C] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#9A3412] cursor-pointer disabled:opacity-50"
                  >
                    Merge into {primary.name}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Content: Empty / Khata PartyCards / Table */}
      {sortedParties.length === 0 ? (
        <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-8 text-center space-y-4">
          <p className="text-sm font-medium text-[#4B5563]">
            {search
              ? `No party or vehicle matched "${search}".`
              : "No credit parties yet."}
          </p>
          {search ? (
            <BigButton
              variant="secondary"
              size="md"
              onClick={() => setSearch("")}
            >
              Clear Search
            </BigButton>
          ) : (
            canManage && (
              <BigButton variant="secondary" size="md" onClick={handleCreate}>
                <Plus size={16} /> Add Party
              </BigButton>
            )
          )}
        </div>
      ) : viewMode === "cards" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {sortedParties.map((item) => {
            const c = item.customer;
            const reminderMsg = buildPoliteReminderMessage(
              c.name,
              item.balance,
              item.overdueDays,
              upiId
            );
            const waHref =
              c.mobile && item.balance > 0
                ? getWhatsAppShareUrl(c.mobile, reminderMsg)
                : undefined;

            return (
              <div key={c.uuid} className="space-y-1.5">
                <PartyCard
                  name={c.name}
                  phone={c.mobile}
                  balance={item.balance}
                  creditLimit={item.creditLimit > 0 ? item.creditLimit : undefined}
                  overdueDays={item.overdueDays > 0 ? item.overdueDays : undefined}
                  onOpenDetail={() => navigate(`/dashboard/customers/${c.uuid}/ledger`)}
                  onGiveCredit={() => openCreditSheet(item)}
                  onReceivePayment={
                    canManage
                      ? () => {
                        setPayDefaults({
                          customer_uuid: c.uuid,
                          customer_name: c.name,
                          amount: item.balance > 0 ? item.balance : undefined,
                        });
                        setPaySheetOpen(true);
                      }
                      : undefined
                  }
                  whatsappHref={waHref}
                />
                {(item.matchedVehicle || item.vehicles.length > 0) && (
                  <div className="px-2 flex flex-wrap items-center gap-1.5 text-xs text-[#4B5563]">
                    <span>Vehicle:</span>
                    {(item.matchedVehicle ? [item.matchedVehicle] : item.vehicles.slice(0, 3)).map((vn) => (
                      <span
                        key={vn}
                        className="rounded-md border border-[#D1D5DB] bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-[#111827]"
                      >
                        {vn}
                      </span>
                    ))}
                    {item.vehicles.length > 3 && !item.matchedVehicle && (
                      <span className="text-[11px]">+{item.vehicles.length - 3} more</span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <>
          <CustomerTable
            customers={sortedParties.map((s) => s.customer)}
            onViewLedger={(customer) => navigate(`/dashboard/customers/${customer.uuid}/ledger`)}
            onEdit={handleEdit}
            onDelete={handleDelete}
          />
          <div className="flex items-center justify-end gap-2">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="rounded border border-border px-3 py-2 disabled:opacity-50"
            >
              Previous
            </button>
            <span>
              Page {page} of {data?.pagination.total_pages ?? 1}
            </span>
            <button
              disabled={page >= (data?.pagination.total_pages ?? 1)}
              onClick={() => setPage((p) => p + 1)}
              className="rounded border border-border px-3 py-2 disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </>
      )}

      {/* Pre-filled Receive Payment Sheet */}
      <ReceivePaymentDialog
        open={paySheetOpen}
        onOpenChange={setPaySheetOpen}
        customerOptions={customerOptions}
        defaultValues={payDefaults}
      />

      {/* Quick "Udhaar diya" Credit Slip Sheet */}
      <ResponsiveSheet
        open={Boolean(creditTarget)}
        onOpenChange={(open) => {
          if (!open) setCreditTarget(null);
        }}
        title={creditTarget ? `Give Credit — ${creditTarget.name}` : "Give Credit"}
      >
        {creditTarget && (
          <form onSubmit={handleSaveQuickCredit} className="space-y-4">
            <div className="rounded-[12px] border border-[#D1D5DB] bg-[#F5F6F8] p-3 flex items-center justify-between text-sm">
              <span className="text-[#4B5563]">Current Due:</span>
              <span className="font-bold text-[#111827] tabular-nums">
                {formatCurrency(creditTarget.balance)}
                {creditTarget.creditLimit > 0 && ` / Limit ${formatCurrency(creditTarget.creditLimit)}`}
              </span>
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-semibold text-[#111827] block">Select Fuel</label>
              <div className="grid grid-cols-3 gap-2">
                {(["DIESEL", "PETROL", "SPEED"] as FuelType[]).map((ft) => (
                  <button
                    key={ft}
                    type="button"
                    onClick={() => {
                      setCreditFuel(ft);
                      const nextRate =
                        schedules?.find((s) => s.fuel_type === ft && s.is_applied)?.rate ??
                        (ft === "DIESEL" ? 90 : 95);
                      if (Number(creditAmount) > 0 && Number(nextRate) > 0) {
                        setCreditLiters((Number(creditAmount) / Number(nextRate)).toFixed(2));
                      }
                    }}
                    className={`min-h-[48px] rounded-[12px] border font-bold text-sm cursor-pointer ${creditFuel === ft
                      ? "bg-[#C2410C] text-white border-[#C2410C]"
                      : "bg-white text-[#111827] border-[#D1D5DB]"
                      }`}
                  >
                    {ft === "DIESEL" ? "Diesel" : ft === "PETROL" ? "Petrol" : "Speed"}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-sm font-semibold text-[#111827] block">Amount (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  inputMode="decimal"
                  value={creditAmount}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCreditAmount(val);
                    const n = Number(val);
                    if (n > 0 && activeRateForCreditFuel > 0) {
                      setCreditLiters((n / activeRateForCreditFuel).toFixed(2));
                    } else {
                      setCreditLiters("");
                    }
                  }}
                  placeholder="e.g. 2000"
                  className="w-full min-h-[48px] rounded-[12px] border border-[#D1D5DB] bg-white px-3 text-base font-bold tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-semibold text-[#111827] block">
                  Litres (₹{activeRateForCreditFuel.toFixed(2)}/L)
                </label>
                <input
                  type="number"
                  step="0.01"
                  inputMode="decimal"
                  value={creditLiters}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCreditLiters(val);
                    const l = Number(val);
                    if (l > 0 && activeRateForCreditFuel > 0) {
                      setCreditAmount((l * activeRateForCreditFuel).toFixed(2));
                    }
                  }}
                  placeholder="L"
                  className="w-full min-h-[48px] rounded-[12px] border border-[#D1D5DB] bg-white px-3 text-base font-bold tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-semibold text-[#111827] block">Vehicle Number (optional)</label>
              <input
                type="text"
                value={creditVehicle}
                onChange={(e) => setCreditVehicle(e.target.value.toUpperCase())}
                placeholder="e.g. RJ14GA1234"
                className="w-full min-h-[48px] rounded-[12px] border border-[#D1D5DB] bg-white px-3 text-base font-mono"
              />
            </div>

            {/* Over-limit rule: Operator sees "Manager se poochein"; Manager can allow with reason */}
            {creditOverLimitProjected && (
              canManage ? (
                <div className="rounded-[12px] border border-[#B91C1C]/35 bg-[#FEE2E2]/50 p-3 space-y-2">
                  <label className="flex items-center gap-2 text-sm font-bold text-[#B91C1C] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={creditAllowOverLimit}
                      onChange={(e) => setCreditAllowOverLimit(e.target.checked)}
                    />
                    Manager Override (Allow above {formatCurrency(creditTarget.creditLimit)} limit)
                  </label>
                  <input
                    type="text"
                    value={creditOverrideReason}
                    onChange={(e) => setCreditOverrideReason(e.target.value)}
                    placeholder="Enter approval reason (required)..."
                    className="w-full min-h-[44px] rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm"
                  />
                </div>
              ) : (
                <StatusBanner
                  tone="problem"
                  title="Ask Manager for Approval"
                  description={`Credit limit (${formatCurrency(creditTarget.creditLimit)}) exceeded. Please ask a Manager or Admin to approve.`}
                />
              )
            )}

            <div className="flex flex-col-reverse sm:flex-row gap-2 pt-2">
              <BigButton
                variant="secondary"
                size="md"
                onClick={() => setCreditTarget(null)}
                className="sm:flex-1"
              >
                Cancel
              </BigButton>
              <BigButton
                type="submit"
                variant="danger"
                size="md"
                loading={creditSubmitting}
                disabled={creditOverLimitProjected && !canManage}
                className="sm:flex-1"
              >
                <CheckCircle2 size={16} /> Save Credit
              </BigButton>
            </div>
          </form>
        )}
      </ResponsiveSheet>

      <CustomerDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        customer={selectedCustomer}
      />

      <DeleteCustomerDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        loading={deleteMutation.isPending}
        customer={selectedCustomer}
        onConfirm={confirmDelete}
      />

      <WhatsAppDigestDialog
        open={digestOpen}
        onOpenChange={setDigestOpen}
      />
    </div>
  );
}
