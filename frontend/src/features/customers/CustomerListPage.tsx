import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  CheckCircle2,
  Download,
  GitMerge,
  LayoutGrid,
  MessageCircle,
  Plus,
  SlidersHorizontal,
  Smartphone,
  Table as TableIcon,
} from "lucide-react";

import api from "@/api/client";
import { getWhatsAppShareUrl } from "@/lib/whatsapp";
import {
  formatCurrency,
  formatDateDDMMYYYY,
  getTodayDateString,
} from "@/lib/utils";
import paymentService from "@/features/payments/services/paymentService";
import vehicleService from "@/features/vehicles/services/vehicleService";
import voucherService from "@/features/vouchers/services/voucherService";
import inventoryService from "@/features/inventory/services/inventoryService";
import { generateIdempotencyKey } from "@/lib/offlineQueue";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import { usePumpUpiId } from "@/features/settings/hooks/usePumpUpiId";

import LoadingState from "@/components/common/LoadingState";
import { exportRowsToCsv } from "@/components/common/TableExportButton";
import { PartyCard } from "@/components/common/PartyCard";
import { StatusBanner } from "@/components/common/StatusBanner";
import { ResponsiveSheet } from "@/components/common/ResponsiveSheet";
import { BigButton } from "@/components/common/BigButton";
import { FixedActionBar } from "@/components/common/FixedActionBar";
import ReceivePaymentDialog from "@/features/payments/components/ReceivePaymentDialog";

import CustomerTable from "./components/CustomerTable";
import CustomerDialog from "./components/CustomerDialog";
import DeleteCustomerDialog from "./components/DeleteCustomerDialog";
import WhatsAppDigestDialog from "./components/WhatsAppDigestDialog";

import { useCustomerList } from "./hooks/useCustomerList";
import { useDeleteCustomer } from "./hooks/useDeleteCustomer";

import type { Customer } from "./types/customer";
import type { FuelType } from "@/types/voucher";

type FilterChip = "ALL" | "OVERDUE" | "OVER_LIMIT" | "SETTLED";

const FILTER_OPTIONS: { id: FilterChip; label: string }[] = [
  { id: "ALL", label: "All parties" },
  { id: "OVERDUE", label: "Overdue" },
  { id: "OVER_LIMIT", label: "Over limit" },
  { id: "SETTLED", label: "Settled (₹0)" },
];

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
    oldestDateStr = formatDateDDMMYYYY(dt);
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
}

export default function CustomerListPage({
  openAddTrigger = 0,
}: CustomerListPageProps = {}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasRole } = useCurrentUser();
  const canManage = hasRole("ADMIN", "MANAGER");

  const [search, setSearch] = useState("");
  const [filterChip, setFilterChip] = useState<FilterChip>("ALL");
  const [viewMode, setViewMode] = useState<"cards" | "table">("table");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [page, setPage] = useState(1);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [digestOpen, setDigestOpen] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer>();

  useEffect(() => {
    if (openAddTrigger > 0) {
      setSelectedCustomer(undefined);
      setDialogOpen(true);
    }
  }, [openAddTrigger]);

  const { upiId, isSaving: savingUpi, saveUpiId } = usePumpUpiId();
  const [editingUpi, setEditingUpi] = useState(false);
  const [upiDraft, setUpiDraft] = useState("");

  const [paySheetOpen, setPaySheetOpen] = useState(false);
  const [payDefaults, setPayDefaults] = useState<{
    customer_uuid?: string;
    customer_name?: string;
    amount?: number;
  }>();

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

  const deleteMutation = useDeleteCustomer();
  const todayStr = getTodayDateString();

  const {
    data: riskScores = [],
    isLoading: riskLoading,
    isError: riskError,
  } = useQuery({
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
    queryFn: () => vehicleService.getVehicles({ page: 1, page_size: 100 }),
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

  const {
    data: todayPayments,
    isLoading: paymentsLoading,
    isError: paymentsError,
  } = useQuery({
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

  const handleExportParties = () => {
    exportRowsToCsv(
      "customers",
      [
        { header: "Name", accessor: (c) => c.name },
        { header: "Mobile", accessor: (c) => c.mobile },
        { header: "Email", accessor: (c) => c.email },
        { header: "GSTIN", accessor: (c) => c.gst_number },
        { header: "Outstanding Balance", accessor: (c) => c.outstanding_balance },
      ],
      data?.items ?? []
    );
  };

  const hasActiveFilter = filterChip !== "ALL";

  return (
    <div className="space-y-4 pb-[5.5rem] md:pb-6">
      {/* Boxless Summary Row directly on canvas */}
      {canManage && (
        <div className="grid grid-cols-3 divide-x divide-[#E2E0DA] py-1">
          <div className="pr-3 min-w-0">
            <span className="text-xs font-medium text-[#4B5563] block truncate">
              Total due
            </span>
            <p className="mt-0.5 text-lg sm:text-[26px] font-bold text-[#111827] tabular-nums truncate">
              {Number.isFinite(totalReceivable) ? formatCurrency(totalReceivable) : "—"}
            </p>
          </div>

          <div className="px-3 min-w-0">
            <span className="text-xs font-medium text-[#4B5563] block truncate">
              Overdue
            </span>
            <p
              className={`mt-0.5 text-lg sm:text-[26px] font-bold tabular-nums truncate ${
                !riskError && overdue15Total > 0 ? "text-[#B91C1C]" : "text-[#111827]"
              }`}
            >
              {riskLoading ? "…" : riskError ? "—" : formatCurrency(overdue15Total)}
            </p>
          </div>

          <div className="pl-3 min-w-0">
            <span className="text-xs font-medium text-[#4B5563] block truncate">
              Collected today
            </span>
            <p className="mt-0.5 text-lg sm:text-[26px] font-bold text-[#111827] tabular-nums truncate">
              {paymentsLoading ? "…" : paymentsError ? "—" : formatCurrency(collectedTodayTotal)}
            </p>
          </div>
        </div>
      )}

      {/* Search + View Toggle + Quick Actions */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          aria-label="Search credit parties"
          className="flex-1 min-w-[200px] h-12 rounded-[12px] border border-[#D1D5DB] bg-white px-3.5 text-base text-[#111827] outline-none placeholder:text-[#6B7280] focus:border-[#C2410C]"
          placeholder="Name, phone, or vehicle..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <div className="inline-flex h-12 items-center rounded-[12px] border border-[#D1D5DB] bg-white p-1 text-xs font-semibold shrink-0">
          <button
            type="button"
            onClick={() => setViewMode("table")}
            className={`h-full px-3 rounded-[9px] cursor-pointer transition ${
              viewMode === "table" ? "bg-[#C2410C] text-white" : "text-[#4B5563] hover:text-[#111827]"
            }`}
          >
            Table
          </button>
          <button
            type="button"
            onClick={() => setViewMode("cards")}
            className={`h-full px-3 rounded-[9px] cursor-pointer transition ${
              viewMode === "cards" ? "bg-[#C2410C] text-white" : "text-[#4B5563] hover:text-[#111827]"
            }`}
          >
            Cards
          </button>
        </div>
        <button
          type="button"
          onClick={handleExportParties}
          className="hidden sm:inline-flex h-12 items-center gap-1.5 rounded-[12px] border border-[#D1D5DB] bg-white px-3.5 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB] cursor-pointer shrink-0"
        >
          <Download size={15} /> Export CSV
        </button>
        {canManage && (
          <button
            type="button"
            onClick={() => setDigestOpen(true)}
            className="hidden sm:inline-flex h-12 items-center gap-1.5 rounded-[12px] border border-[#D1D5DB] bg-white px-3.5 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB] cursor-pointer shrink-0"
          >
            <MessageCircle size={15} /> WhatsApp Digest
          </button>
        )}
        <button
          type="button"
          aria-label="Filter and more options"
          onClick={() => setSheetOpen(true)}
          className={`relative shrink-0 h-12 w-12 inline-flex items-center justify-center rounded-[12px] border bg-white text-[#111827] hover:bg-[#F9FAFB] cursor-pointer ${
            hasActiveFilter ? "border-[#C2410C] text-[#C2410C]" : "border-[#D1D5DB]"
          }`}
        >
          <SlidersHorizontal size={18} />
          {filterChip !== "ALL" && (
            <span
              aria-hidden="true"
              className="absolute top-2 right-2 h-2 w-2 rounded-full bg-[#C2410C]"
            />
          )}
        </button>
      </div>

      {/* Inline UPI editor only when triggered from More sheet */}
      {editingUpi && (
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={upiDraft}
            onChange={(e) => setUpiDraft(e.target.value)}
            placeholder="pump@upi"
            className="flex-1 min-h-[44px] rounded-[12px] border border-[#D1D5DB] bg-white px-3 text-sm text-[#111827]"
          />
          <button
            type="button"
            disabled={savingUpi}
            onClick={async () => {
              try {
                await saveUpiId(upiDraft);
                setEditingUpi(false);
              } catch {
                // error toast already displayed by usePumpUpiId
              }
            }}
            className="min-h-[44px] rounded-[12px] border border-[#D1D5DB] bg-white px-3.5 text-sm font-semibold text-[#111827] hover:bg-[#F5F6F8] cursor-pointer disabled:opacity-50"
          >
            {savingUpi ? "Saving..." : "Save"}
          </button>
          <button
            type="button"
            onClick={() => setEditingUpi(false)}
            className="min-h-[44px] rounded-[12px] border border-[#D1D5DB] bg-white px-3 text-sm font-medium text-[#4B5563] hover:bg-[#F5F6F8] cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}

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
                    className="rounded-[10px] border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-semibold text-[#111827] hover:bg-[#F5F6F8] cursor-pointer disabled:opacity-50"
                  >
                    Merge into {primary.name}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Party List: Empty / Cards / Table */}
      {sortedParties.length === 0 ? (
        <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-8 text-center space-y-4">
          <p className="text-sm font-medium text-[#4B5563]">
            {search || filterChip !== "ALL"
              ? `No party or vehicle matched "${search || filterChip}".`
              : "No credit parties yet."}
          </p>
          {search || filterChip !== "ALL" ? (
            <BigButton
              variant="secondary"
              size="md"
              onClick={() => {
                setSearch("");
                setFilterChip("ALL");
              }}
            >
              Clear filters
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
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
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
              <PartyCard
                key={c.uuid}
                name={c.name}
                phone={c.mobile}
                balance={item.balance}
                creditLimit={item.creditLimit > 0 ? item.creditLimit : undefined}
                overdueDays={item.overdueDays > 0 ? item.overdueDays : undefined}
                vehicles={item.vehicles}
                onOpenDetail={() => navigate(`/dashboard/customers/${c.uuid}/ledger`)}
                onEdit={canManage ? () => handleEdit(c) : undefined}
                onDelete={canManage ? () => handleDelete(c) : undefined}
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
          {(data?.pagination.total_pages ?? 1) > 1 && (
            <div className="flex items-center justify-end gap-2 text-sm text-[#4B5563]">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="min-h-[44px] rounded-[12px] border border-[#D1D5DB] bg-white px-3.5 font-medium text-[#111827] disabled:opacity-50 cursor-pointer"
              >
                Previous
              </button>
              <span className="tabular-nums">
                Page {page} of {data?.pagination.total_pages ?? 1}
              </span>
              <button
                type="button"
                disabled={page >= (data?.pagination.total_pages ?? 1)}
                onClick={() => setPage((p) => p + 1)}
                className="min-h-[44px] rounded-[12px] border border-[#D1D5DB] bg-white px-3.5 font-medium text-[#111827] disabled:opacity-50 cursor-pointer"
              >
                Next
              </button>
            </div>
          )}
        </>
      )}

      {/* Filter & More Bottom Sheet */}
      <ResponsiveSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title="Filter & more"
      >
        <div className="space-y-5">
          <div className="space-y-2">
            <p className="text-sm font-semibold text-[#111827]">Filter parties</p>
            <div className="grid grid-cols-2 gap-2">
              {FILTER_OPTIONS.map((opt) => {
                const active = filterChip === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setFilterChip(opt.id);
                      setSheetOpen(false);
                    }}
                    className={`min-h-[44px] rounded-[12px] border px-3 text-sm font-semibold cursor-pointer ${
                      active
                        ? "border-[#C2410C] bg-[#FFF7ED] text-[#C2410C]"
                        : "border-[#D1D5DB] bg-white text-[#111827] hover:bg-[#F5F6F8]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 border-t border-[#E5E7EB] pt-4">
            <p className="text-sm font-semibold text-[#111827]">More actions</p>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setSheetOpen(false);
                  handleExportParties();
                }}
                className="w-full min-h-[48px] rounded-[12px] border border-[#D1D5DB] bg-white px-4 flex items-center gap-3 text-sm font-semibold text-[#111827] hover:bg-[#F5F6F8] cursor-pointer"
              >
                <Download size={16} className="text-[#4B5563]" />
                Export CSV
              </button>

              {canManage && (
                <button
                  type="button"
                  onClick={() => {
                    setSheetOpen(false);
                    setDigestOpen(true);
                  }}
                  className="w-full min-h-[48px] rounded-[12px] border border-[#D1D5DB] bg-white px-4 flex items-center gap-3 text-sm font-semibold text-[#111827] hover:bg-[#F5F6F8] cursor-pointer"
                >
                  <MessageCircle size={16} className="text-[#4B5563]" />
                  WhatsApp Digest
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setSheetOpen(false);
                  setViewMode((m) => (m === "cards" ? "table" : "cards"));
                }}
                className="w-full min-h-[48px] rounded-[12px] border border-[#D1D5DB] bg-white px-4 flex items-center gap-3 text-sm font-semibold text-[#111827] hover:bg-[#F5F6F8] cursor-pointer"
              >
                {viewMode === "cards" ? (
                  <TableIcon size={16} className="text-[#4B5563]" />
                ) : (
                  <LayoutGrid size={16} className="text-[#4B5563]" />
                )}
                {viewMode === "cards" ? "Switch to table view" : "Switch to card view"}
              </button>

              <button
                type="button"
                onClick={() => {
                  setSheetOpen(false);
                  setUpiDraft(upiId);
                  setEditingUpi(true);
                }}
                className="w-full min-h-[48px] rounded-[12px] border border-[#D1D5DB] bg-white px-4 flex items-center gap-3 text-sm font-semibold text-[#111827] hover:bg-[#F5F6F8] cursor-pointer"
              >
                <Smartphone size={16} className="text-[#4B5563]" />
                {upiId ? `UPI ID: ${upiId}` : "Set UPI ID for WhatsApp"}
              </button>
            </div>
          </div>
        </div>
      </ResponsiveSheet>

      {/* Mobile-only 56px bottom bar (desktop uses normal 40px header button) */}
      {canManage && (
        <FixedActionBar>
          <BigButton
            variant="primary"
            size="lg"
            fullWidth
            onClick={handleCreate}
            icon={<Plus size={18} />}
          >
            Add Party
          </BigButton>
        </FixedActionBar>
      )}

      {/* Pre-filled Receive Payment Sheet */}
      <ReceivePaymentDialog
        open={paySheetOpen}
        onOpenChange={setPaySheetOpen}
        customerOptions={customerOptions}
        defaultValues={payDefaults}
      />

      {/* Quick Give Credit Sheet */}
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
              <span className="text-[#4B5563]">Current due:</span>
              <span className="font-bold text-[#111827] tabular-nums">
                {formatCurrency(creditTarget.balance)}
                {creditTarget.creditLimit > 0 && ` / Limit ${formatCurrency(creditTarget.creditLimit)}`}
              </span>
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-semibold text-[#111827] block">Select fuel</label>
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
                    className={`min-h-[48px] rounded-[12px] border font-bold text-sm cursor-pointer ${
                      creditFuel === ft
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
                  Litres ({formatCurrency(activeRateForCreditFuel)}/L)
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
              <label className="text-sm font-semibold text-[#111827] block">Vehicle number (optional)</label>
              <input
                type="text"
                value={creditVehicle}
                onChange={(e) => setCreditVehicle(e.target.value.toUpperCase())}
                placeholder="e.g. RJ14GA1234"
                className="w-full min-h-[48px] rounded-[12px] border border-[#D1D5DB] bg-white px-3 text-base tabular-nums"
              />
            </div>

            {creditOverLimitProjected &&
              (canManage ? (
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
              ))}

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
