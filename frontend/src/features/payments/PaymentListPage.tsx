import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Layers, Plus, SlidersHorizontal } from "lucide-react";
import incomeService from "@/features/income/services/incomeService";

import LoadingState from "@/components/common/LoadingState";
import { StatusBanner } from "@/components/common/StatusBanner";
import { BigButton } from "@/components/common/BigButton";
import { FixedActionBar } from "@/components/common/FixedActionBar";
import { ResponsiveSheet } from "@/components/common/ResponsiveSheet";
import { exportRowsToCsv } from "@/components/common/TableExportButton";
import { formatCurrency, formatDateDDMMYYYY, getTodayDateString } from "@/lib/utils";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";

import PaymentTable from "./components/PaymentTable";
import ReceivePaymentDialog from "./components/ReceivePaymentDialog";
import BulkPaymentDialog from "./components/BulkPaymentDialog";
import DeletePaymentDialog from "./components/DeletePaymentDialog";

import { usePaymentList } from "./hooks/usePaymentList";
import { useDeletePayment } from "./hooks/useDeletePayment";
import { useCustomerOptions } from "@/features/customers/hooks/useCustomerOptions";

import type { Payment } from "./types/payment";

type PaymentFilterValue = "ALL" | "TODAY" | "CASH" | "UPI" | "BANK" | "SPLIT";

const PAYMENT_FILTER_OPTIONS: { value: PaymentFilterValue; label: string }[] = [
  { value: "ALL", label: "All payments" },
  { value: "TODAY", label: "Today" },
  { value: "CASH", label: "Cash" },
  { value: "UPI", label: "UPI" },
  { value: "BANK", label: "Bank" },
  { value: "SPLIT", label: "Split" },
];

interface PaymentListPageProps {
  openAddTrigger?: number;
}

export default function PaymentListPage({
  openAddTrigger = 0,
}: PaymentListPageProps = {}) {
  const { hasRole } = useCurrentUser();
  const canManage = hasRole("ADMIN", "MANAGER");

  const [search, setSearch] = useState("");
  const [filterValue, setFilterValue] = useState<PaymentFilterValue>("ALL");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [page, setPage] = useState(1);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState<Payment | undefined>();
  const [bulkOpen, setBulkOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [selectedPayment, setSelectedPayment] = useState<Payment>();

  useEffect(() => {
    if (openAddTrigger > 0) {
      setDialogOpen(true);
    }
  }, [openAddTrigger]);

  const deleteMutation = useDeletePayment();
  const todayStr = getTodayDateString();

  const quickMode =
    filterValue === "CASH" || filterValue === "UPI" || filterValue === "BANK" || filterValue === "SPLIT"
      ? filterValue
      : undefined;
  const quickToday = filterValue === "TODAY";

  const {
    data,
    isLoading,
    isError,
    refetch,
  } = usePaymentList({
    search,
    payment_mode: quickMode,
    payment_date: quickToday ? todayStr : undefined,
    page,
    page_size: 20,
  });

  const { data: customerData } = useCustomerOptions();

  const { data: interestData } = useQuery({
    queryKey: ["incomes", "interest-index"],
    queryFn: () =>
      incomeService.getIncomes({
        kind: "INCOME",
        search: "Interest Income",
        page_size: 100,
      }),
    staleTime: 30_000,
  });

  const interestByPaymentKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const inc of interestData?.items ?? []) {
      if ((inc.category || "").toLowerCase() !== "interest income") continue;
      const m = (inc.description || "")
        .trim()
        .match(/^Interest received\s+[—-]\s+(.+?)(?:\s+\(Ref:.*\))?$/i);
      if (!m) continue;
      const key = `${inc.income_date}__${m[1].trim().toLowerCase()}`;
      map.set(key, (map.get(key) ?? 0) + Number(inc.amount ?? 0));
    }
    return map;
  }, [interestData]);

  const customerOptions = useMemo(
    () =>
      (customerData?.items ?? []).map((customer) => ({
        label: customer.name,
        value: customer.uuid,
      })),
    [customerData]
  );

  function handleEdit(payment: Payment) {
    setEditingPayment(payment);
    setDialogOpen(true);
  }

  function handleDelete(payment: Payment) {
    setSelectedPayment(payment);
    setDeleteOpen(true);
  }

  async function confirmDelete() {
    if (!selectedPayment) return;
    await deleteMutation.mutateAsync(selectedPayment.uuid);
    setDeleteOpen(false);
    setSelectedPayment(undefined);
  }

  const rows = data?.items ?? [];
  const totalAll = rows.reduce((s, p) => s + Number(p.amount || 0), 0);
  const sumMode = (m: string) =>
    rows.filter((p) => p.payment_mode === m).reduce((s, p) => s + Number(p.amount || 0), 0);

  if (isLoading) {
    return <LoadingState variant="table" />;
  }

  if (isError) {
    return (
      <div className="space-y-4">
        <StatusBanner
          tone="problem"
          title="Unable to load payments"
          description="Could not load payment records from server. Retry to reload."
        />
        <BigButton variant="secondary" size="md" onClick={() => refetch()}>
          Retry
        </BigButton>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-[5.5rem] md:pb-6">
      {/* Boxless Summary Row directly on canvas */}
      {rows.length > 0 && (
        <div className="grid grid-cols-3 divide-x divide-[#E2E0DA] py-1">
          <div className="pr-3 min-w-0">
            <span className="text-xs font-medium text-[#4B5563] block truncate">
              Cash
            </span>
            <p className="mt-0.5 text-lg sm:text-2xl font-bold text-[#111827] tabular-nums truncate">
              {formatCurrency(sumMode("CASH"))}
            </p>
          </div>
          <div className="px-3 min-w-0">
            <span className="text-xs font-medium text-[#4B5563] block truncate">
              UPI + Bank
            </span>
            <p className="mt-0.5 text-lg sm:text-2xl font-bold text-[#111827] tabular-nums truncate">
              {formatCurrency(sumMode("UPI") + sumMode("BANK"))}
            </p>
          </div>
          <div className="pl-3 min-w-0">
            <span className="text-xs font-medium text-[#4B5563] block truncate">
              Total shown
            </span>
            <p className="mt-0.5 text-lg sm:text-2xl font-bold text-[#111827] tabular-nums truncate">
              {formatCurrency(totalAll)}
            </p>
          </div>
        </div>
      )}

      {/* Search + Inline Actions */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          aria-label="Search payments"
          className="flex-1 min-w-[200px] h-12 rounded-[12px] border border-[#D1D5DB] bg-white px-3.5 text-base text-[#111827] outline-none placeholder:text-[#6B7280] focus:border-[#C2410C]"
          placeholder="Search reference or customer..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        {canManage && (
          <button
            type="button"
            onClick={() => setBulkOpen(true)}
            className="hidden sm:inline-flex h-12 items-center gap-1.5 rounded-[12px] border border-[#D1D5DB] bg-white px-3.5 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB] cursor-pointer shrink-0"
          >
            <Layers size={15} /> Bulk Entry
          </button>
        )}
        <button
          type="button"
          onClick={() =>
            exportRowsToCsv(
              "payments",
              [
                { header: "Date", accessor: (p) => formatDateDDMMYYYY(p.payment_date) },
                { header: "Customer", accessor: (p) => p.customer_name },
                { header: "Mode", accessor: (p) => p.payment_mode },
                { header: "Amount", accessor: (p) => p.amount },
                { header: "Reference", accessor: (p) => p.reference_number },
              ],
              rows
            )
          }
          className="hidden sm:inline-flex h-12 items-center gap-1.5 rounded-[12px] border border-[#D1D5DB] bg-white px-3.5 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB] cursor-pointer shrink-0"
        >
          <Download size={15} /> Export CSV
        </button>
        <button
          type="button"
          aria-label="Filter and more options"
          onClick={() => setSheetOpen(true)}
          className={`relative sm:hidden shrink-0 h-12 w-12 inline-flex items-center justify-center rounded-[12px] border bg-white text-[#111827] hover:bg-[#F9FAFB] cursor-pointer ${filterValue !== "ALL" ? "border-[#C2410C] text-[#C2410C]" : "border-[#D1D5DB]"
            }`}
        >
          <SlidersHorizontal size={18} />
          {filterValue !== "ALL" && (
            <span
              aria-hidden="true"
              className="absolute top-2 right-2 h-2 w-2 rounded-full bg-[#C2410C]"
            />
          )}
        </button>
      </div>

      {/* Inline Filter Pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        {PAYMENT_FILTER_OPTIONS.map((opt) => {
          const active = filterValue === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                setFilterValue(opt.value);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition ${active
                ? "border-[#C2410C] bg-[#C2410C] text-white"
                : "border-[#D1D5DB] bg-white text-[#4B5563] hover:text-[#111827]"
                }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* Payments list / table */}
      {rows.length === 0 ? (
        <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-8 text-center space-y-4">
          <p className="text-sm font-medium text-[#4B5563]">
            {search || filterValue !== "ALL"
              ? "No payments matched your filter."
              : "No payments recorded yet."}
          </p>
          {search || filterValue !== "ALL" ? (
            <BigButton
              variant="secondary"
              size="md"
              onClick={() => {
                setSearch("");
                setFilterValue("ALL");
                setPage(1);
              }}
            >
              Clear filters
            </BigButton>
          ) : (
            canManage && (
              <BigButton variant="secondary" size="md" onClick={() => setDialogOpen(true)}>
                <Plus size={16} /> Receive Payment
              </BigButton>
            )
          )}
        </div>
      ) : (
        <PaymentTable
          payments={rows}
          interestByPaymentKey={interestByPaymentKey}
          canManage={canManage}
          onEdit={handleEdit}
          onDelete={handleDelete}
        />
      )}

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

      {/* Filter & More Bottom Sheet */}
      <ResponsiveSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title="Filter & more"
      >
        <div className="space-y-5">
          <div className="space-y-2">
            <p className="text-sm font-semibold text-[#111827]">Filter payments</p>
            <div className="grid grid-cols-2 gap-2">
              {PAYMENT_FILTER_OPTIONS.map((opt) => {
                const active = filterValue === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setFilterValue(opt.value);
                      setPage(1);
                      setSheetOpen(false);
                    }}
                    className={`min-h-[44px] rounded-[12px] border px-3 text-sm font-semibold cursor-pointer ${active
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
              {canManage && (
                <button
                  type="button"
                  onClick={() => {
                    setSheetOpen(false);
                    setBulkOpen(true);
                  }}
                  className="w-full min-h-[48px] rounded-[12px] border border-[#D1D5DB] bg-white px-4 flex items-center gap-3 text-sm font-semibold text-[#111827] hover:bg-[#F5F6F8] cursor-pointer"
                >
                  <Layers size={16} className="text-[#4B5563]" />
                  Bulk entry
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSheetOpen(false);
                  exportRowsToCsv(
                    "payments",
                    [
                      { header: "Date", accessor: (p) => formatDateDDMMYYYY(p.payment_date) },
                      { header: "Customer", accessor: (p) => p.customer_name },
                      { header: "Mode", accessor: (p) => p.payment_mode },
                      { header: "Amount", accessor: (p) => p.amount },
                      { header: "Reference", accessor: (p) => p.reference_number },
                    ],
                    rows
                  );
                }}
                className="w-full min-h-[48px] rounded-[12px] border border-[#D1D5DB] bg-white px-4 flex items-center gap-3 text-sm font-semibold text-[#111827] hover:bg-[#F5F6F8] cursor-pointer"
              >
                <Download size={16} className="text-[#4B5563]" />
                Export CSV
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
            onClick={() => setDialogOpen(true)}
            icon={<Plus size={18} />}
          >
            Receive Payment
          </BigButton>
        </FixedActionBar>
      )}

      {canManage && (
        <>
          <ReceivePaymentDialog
            open={dialogOpen}
            onOpenChange={(isOpen) => {
              setDialogOpen(isOpen);
              if (!isOpen) setEditingPayment(undefined);
            }}
            editPayment={editingPayment}
            customerOptions={customerOptions}
          />

          <BulkPaymentDialog
            open={bulkOpen}
            onOpenChange={setBulkOpen}
          />

          <DeletePaymentDialog
            open={deleteOpen}
            onOpenChange={setDeleteOpen}
            loading={deleteMutation.isPending}
            payment={selectedPayment}
            onConfirm={confirmDelete}
          />
        </>
      )}
    </div>
  );
}
