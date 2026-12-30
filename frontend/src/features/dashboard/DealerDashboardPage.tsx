import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarCheck,
  Camera,
  CheckCircle2,
  ChevronRight,
  ReceiptText,
  Upload,
  Wallet,
} from "lucide-react";

import { extractApiError } from "@/api/client";
import { ResponsiveSheet } from "@/components/common/ResponsiveSheet";
import staffService from "@/features/staff/services/staffService";
import { getTodayDateString } from "@/lib/utils";

import {
  computeProductAmounts,
  formatDealerINR,
} from "./dealerBaselineData";
import { TopProductsDonut } from "./components/DealerCharts";
import AgsImportDialog from "./components/AgsImportDialog";
import { useDealerLiveMetrics } from "./hooks/useDealerLiveMetrics";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import { MoneyText, StatusBanner } from "@/components/common";

export default function DealerDashboardPage() {
  const [agsOpen, setAgsOpen] = useState(false);
  const [handoverOpen, setHandoverOpen] = useState(false);
  const [handoverAmount, setHandoverAmount] = useState("");
  const [handoverExpenses, setHandoverExpenses] = useState("");
  const [handoverReason, setHandoverReason] = useState("");

  const { hasRole } = useCurrentUser();
  const isAdminOrManager = hasRole("ADMIN", "MANAGER");
  const live = useDealerLiveMetrics();

  const { data: myEmployee } = useQuery({
    queryKey: ["employees", "me"],
    queryFn: () => staffService.getMyEmployee(),
    enabled: !isAdminOrManager,
  });

  const handoverMutation = useMutation({
    mutationFn: () =>
      staffService.submitHandover(myEmployee!.uuid, getTodayDateString(), {
        amount: Number(handoverAmount) || 0,
        cash_expenses_paid: handoverExpenses ? Number(handoverExpenses) : undefined,
        cash_expenses_reason: handoverReason.trim() || undefined,
      }),
    onSuccess: () => {
      toast.success("Cash handover sent to manager for confirmation");
      setHandoverOpen(false);
      setHandoverAmount("");
      setHandoverExpenses("");
      setHandoverReason("");
    },
    onError: (err) => toast.error(extractApiError(err, "Could not submit handover")),
  });

  const totalSales = live.totalSales;
  const totalPurchase = live.totalPurchase;
  const totalProfit = live.totalProfit;
  const outstanding = live.outstanding;

  const activeProducts = live.topProducts;
  const activeTransactions = live.recentTransactions;
  const alerts = live.alerts ?? [];

  const hasProductData = activeProducts.length > 0 && activeProducts.some((p) => p.percent > 0);
  const productSlices = useMemo(
    () => (hasProductData ? computeProductAmounts(Number(totalSales ?? 0), activeProducts) : []),
    [hasProductData, totalSales, activeProducts]
  );

  // Focused Attendant workspace for OPERATOR (summary + 3 most-used actions + recent slips)
  if (!isAdminOrManager) {
    return (
      <div className="w-full max-w-[760px] mx-auto space-y-5 pb-4">
        {live.isError && (
          <StatusBanner
            tone="problem"
            title="Unable to load data. Check your server connection."
            action={
              <button
                type="button"
                onClick={live.refetch}
                className="rounded-xl border border-[#B91C1C]/35 bg-white px-3 py-1.5 text-xs font-bold text-[#B91C1C] cursor-pointer"
              >
                Retry
              </button>
            }
          />
        )}

        {/* Boxless live summary */}
        <section className="py-1">
          <p className="text-sm font-medium text-[#4B5563]">My Shift · Sales today</p>
          <div className="mt-1">
            <MoneyText
              value={totalSales}
              isLoading={live.isLoading}
              isError={live.isError}
              size="closing"
            />
          </div>
        </section>

        {/* 3 most used actions for Attendant */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <Link
            to="/dashboard/slips"
            className="min-h-[56px] rounded-[14px] bg-[#C2410C] hover:bg-[#9A3412] text-white px-4 flex items-center justify-center gap-2 text-[15px] font-semibold transition"
          >
            <Camera size={18} />
            New slip
          </Link>
          <Link
            to="/dashboard/register"
            className="min-h-[56px] rounded-[14px] border border-[#D1D5DB] bg-white hover:bg-[#F9FAFB] text-[#111827] px-4 flex items-center justify-center gap-2 text-[15px] font-semibold transition"
          >
            <ReceiptText size={18} className="text-[#4B5563]" />
            Meter readings
          </Link>
          <Link
            to="/dashboard/slips?tab=stored"
            className="min-h-[56px] rounded-[14px] border border-[#D1D5DB] bg-white hover:bg-[#F9FAFB] text-[#111827] px-4 flex items-center justify-center gap-2 text-[15px] font-semibold transition"
          >
            <Wallet size={18} className="text-[#4B5563]" />
            Stored slips
          </Link>
        </section>

        {myEmployee && (
          <section className="space-y-2">
            <button
              type="button"
              onClick={() => setHandoverOpen(true)}
              className="w-full min-h-[56px] rounded-[14px] bg-emerald-600 hover:bg-emerald-700 text-white px-4 flex items-center justify-center gap-2 text-base font-bold cursor-pointer"
            >
              <Wallet size={20} /> Hand over cash
            </button>
            <Link
              to={`/dashboard/staff/${myEmployee.uuid}`}
              className="block text-center text-xs font-semibold text-[#C2410C] hover:underline"
            >
              View my daily record &amp; balance →
            </Link>
          </section>
        )}

        <ResponsiveSheet
          open={handoverOpen}
          onOpenChange={setHandoverOpen}
          title="Hand over cash"
          dialogClassName="max-w-md bg-white p-5"
        >
          <div className="space-y-3 text-sm">
            <input
              type="number"
              min={0}
              step="0.01"
              value={handoverAmount}
              onChange={(e) => setHandoverAmount(e.target.value)}
              placeholder="Cash handed over (₹) *"
              className="w-full h-12 rounded-xl border border-[#D1D5DB] px-3 font-mono text-base"
            />
            <input
              type="number"
              min={0}
              step="0.01"
              value={handoverExpenses}
              onChange={(e) => setHandoverExpenses(e.target.value)}
              placeholder="Cash expenses paid (₹, optional)"
              className="w-full h-11 rounded-xl border border-[#D1D5DB] px-3 font-mono"
            />
            <input
              value={handoverReason}
              onChange={(e) => setHandoverReason(e.target.value)}
              placeholder="Expense reason (optional)"
              className="w-full h-11 rounded-xl border border-[#D1D5DB] px-3"
            />
            <button
              type="button"
              disabled={!handoverAmount || handoverMutation.isPending}
              onClick={() => handoverMutation.mutate()}
              className="w-full min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-40 cursor-pointer"
            >
              {handoverMutation.isPending ? "Submitting..." : "Submit handover"}
            </button>
          </div>
        </ResponsiveSheet>

        <section className="space-y-2">
          <h2 className="text-base font-bold text-[#111827]">Recent Slips</h2>
          {activeTransactions.length === 0 ? (
            <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-6 text-sm text-[#4B5563]">
              No slips recorded yet today. Tap New slip to start.
            </div>
          ) : (
            <div className="rounded-[14px] border border-[#D1D5DB] bg-white divide-y divide-[#E5E7EB]">
              {activeTransactions.map((tx) => (
                <div key={tx.id} className="px-4 py-3 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#111827] truncate">{tx.description}</p>
                    <p className="text-xs text-[#4B5563]">{tx.date}</p>
                  </div>
                  <MoneyText value={tx.amount} size="md" />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="w-full max-w-[1440px] mx-auto space-y-5 pb-4">
      {/* Compact Boxless Header (matches Credit page style) */}
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#111827]">
          Home
        </h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAgsOpen(true)}
            className="h-10 inline-flex items-center gap-1.5 rounded-[10px] border border-[#D1D5DB] bg-white hover:bg-[#F9FAFB] px-3 text-sm font-semibold text-[#111827] transition cursor-pointer"
          >
            <Upload size={15} />
            <span className="hidden sm:inline">Import AGS</span>
            <span className="sm:hidden">AGS</span>
          </button>
        </div>
      </header>

      {live.isError && (
        <StatusBanner
          tone="problem"
          title="Unable to load data. Check your server connection."
          action={
            <button
              type="button"
              onClick={live.refetch}
              className="rounded-lg border border-[#B91C1C]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#B91C1C] hover:bg-red-50 cursor-pointer"
            >
              Retry
            </button>
          }
        />
      )}

      {/* Boxless Live Summary Row (2x2 mobile, 4-col desktop, thin dividers directly on canvas) */}
      <section
        aria-label="Key Performance Metrics"
        className="grid grid-cols-2 md:grid-cols-4 gap-y-4 md:gap-y-0 md:divide-x divide-[#E2E0DA] py-1"
      >
        <div className="pr-3 md:pr-5 min-w-0 flex flex-col justify-between">
          <p className="text-xs sm:text-sm font-medium text-[#4B5563]">Total Sales</p>
          <div className="mt-1">
            <MoneyText
              value={totalSales}
              isLoading={live.isLoading}
              isError={live.isError}
              size="kpi"
              className="text-[22px] sm:text-[26px] text-[#111827]"
            />
          </div>
        </div>

        <div className="pl-3 md:px-5 border-l border-[#E2E0DA] md:border-l-0 min-w-0 flex flex-col justify-between">
          <p className="text-xs sm:text-sm font-medium text-[#4B5563]">Total Purchase</p>
          <div className="mt-1">
            <MoneyText
              value={totalPurchase}
              isLoading={live.isLoading}
              isError={live.isError}
              size="kpi"
              className="text-[22px] sm:text-[26px] text-[#111827]"
            />
          </div>
        </div>

        <div className="pr-3 md:px-5 min-w-0 flex flex-col justify-between">
          <p className="text-xs sm:text-sm font-medium text-[#4B5563]">
            Today&apos;s profit (estimate until closed)
          </p>
          <div className="mt-1">
            <MoneyText
              value={totalProfit}
              isLoading={live.isLoading}
              isError={live.isError}
              size="kpi"
              className="text-[22px] sm:text-[26px] text-[#111827]"
            />
          </div>
        </div>

        <div className="pl-3 md:pl-5 border-l border-[#E2E0DA] md:border-l-0 min-w-0 flex flex-col justify-between">
          <p className="text-xs sm:text-sm font-medium text-[#4B5563]">Outstanding</p>
          <div className="mt-1">
            <MoneyText
              value={outstanding}
              isLoading={live.isLoading}
              isError={live.isError}
              size="kpi"
              className="text-[22px] sm:text-[26px] text-[#111827]"
            />
          </div>
        </div>
      </section>

      {/* 3 Most Used Actions (Manager / Owner — replaces 3x3 mobile tile grid & redundant Quick Actions) */}
      <section aria-label="Quick actions" className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <Link
          to="/dashboard/slips"
          className="min-h-[56px] rounded-[14px] bg-[#C2410C] hover:bg-[#9A3412] text-white px-4 flex items-center justify-center gap-2 text-[15px] font-semibold transition md:bg-white md:text-[#111827] md:border md:border-[#D1D5DB] md:hover:bg-[#F9FAFB]"
        >
          <Camera size={18} className="md:text-[#C2410C]" />
          New slip
        </Link>
        <Link
          to="/dashboard/customers?tab=payments"
          className="min-h-[56px] rounded-[14px] border border-[#D1D5DB] bg-white hover:bg-[#F9FAFB] text-[#111827] px-4 flex items-center justify-center gap-2 text-[15px] font-semibold transition"
        >
          <Wallet size={18} className="text-[#4B5563] md:text-[#C2410C]" />
          Receive payment
        </Link>
        <Link
          to="/dashboard/day-closing"
          className="min-h-[56px] rounded-[14px] border border-[#D1D5DB] bg-white hover:bg-[#F9FAFB] text-[#111827] px-4 flex items-center justify-center gap-2 text-[15px] font-semibold transition"
        >
          <CalendarCheck size={18} className="text-[#4B5563] md:text-[#C2410C]" />
          Today&apos;s closing
        </Link>
      </section>

      {/* Alerts List (Real live backend alerts only) */}
      <section className="space-y-2.5">
        <h2 className="text-base font-bold text-[#111827]">Alerts</h2>
        {alerts.length === 0 ? (
          <div className="rounded-[14px] border border-[#D1D5DB] bg-white px-4 py-3.5 flex items-center gap-2.5 text-sm text-[#4B5563]">
            <CheckCircle2 size={18} className="text-[#15803D] shrink-0" />
            <span>All clear today. No pending alerts.</span>
          </div>
        ) : (
          <div className="space-y-2">
            {alerts.map((alert) => (
              <Link
                key={alert.id}
                to={alert.to}
                className={`rounded-[14px] border bg-white px-4 py-3.5 flex items-center justify-between gap-3 transition hover:bg-[#F9FAFB] ${
                  alert.tone === "problem"
                    ? "border-[#B91C1C]/35"
                    : alert.tone === "warning"
                      ? "border-[#92400E]/35"
                      : "border-[#D1D5DB]"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0 text-sm font-semibold text-[#111827]">
                  <AlertTriangle
                    size={17}
                    className={
                      alert.tone === "problem"
                        ? "text-[#B91C1C] shrink-0"
                        : alert.tone === "warning"
                          ? "text-[#92400E] shrink-0"
                          : "text-[#4B5563] shrink-0"
                    }
                  />
                  <span className="break-words">{alert.title}</span>
                </span>
                <ChevronRight size={17} className="text-[#4B5563] shrink-0" />
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Desktop: Recent Transactions + Optional Live Top Products */}
      <section className="hidden md:grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div
          className={`${hasProductData ? "lg:col-span-7" : "lg:col-span-12"} rounded-[14px] border border-[#D1D5DB] bg-white p-4`}
        >
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[16px] font-bold text-[#111827]">Recent Slips</h2>
            <Link to="/dashboard/slips?tab=stored" className="text-xs font-semibold text-[#C2410C] hover:underline">
              View all
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="bg-[#F9FAFB] text-[#4B5563]">
                  <th className="py-2.5 px-3 font-medium">Date</th>
                  <th className="py-2.5 px-3 font-medium">Description</th>
                  <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                  <th className="py-2.5 px-3 font-medium">Type</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {activeTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-sm text-[#4B5563]">
                      No live vouchers recorded yet today. Import an AGS report or add a slip.
                    </td>
                  </tr>
                ) : (
                  activeTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-[#F9FAFB]/70 transition-colors">
                      <td className="py-2.5 px-3 text-[#111827] tabular-nums whitespace-nowrap">
                        {tx.date}
                      </td>
                      <td className="py-2.5 px-3 text-[#111827] font-medium">
                        {tx.description}
                      </td>
                      <td className="py-2.5 px-3 text-right text-[#111827] font-semibold tabular-nums whitespace-nowrap">
                        {formatDealerINR(tx.amount)}
                      </td>
                      <td
                        className={`py-2.5 px-3 font-medium whitespace-nowrap ${
                          tx.type === "Income" ? "text-[#15803D]" : "text-[#B91C1C]"
                        }`}
                      >
                        {tx.type}
                      </td>
                      <td
                        className={`py-2.5 px-3 font-medium whitespace-nowrap ${
                          tx.status === "Success" ? "text-[#15803D]" : "text-[#92400E]"
                        }`}
                      >
                        {tx.status}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {hasProductData && (
          <div className="lg:col-span-5 rounded-[14px] border border-[#D1D5DB] bg-white p-4 flex flex-col justify-between">
            <h2 className="text-[16px] font-bold text-[#111827] mb-3">Top Products</h2>
            <div className="my-auto">
              <TopProductsDonut totalSales={totalSales} products={productSlices} />
            </div>
          </div>
        )}
      </section>

      <AgsImportDialog
        open={agsOpen}
        onOpenChange={setAgsOpen}
        onImported={() => live.refetch()}
      />
    </div>
  );
}
