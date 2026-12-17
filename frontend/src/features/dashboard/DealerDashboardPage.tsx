import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDown,
  ArrowUp,
  BarChart2,
  Bell,
  Box,
  CalendarCheck,
  Camera,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  Fuel,
  Landmark,
  ReceiptText,
  ShoppingBag,
  ShoppingCart,
  TrendingUp,
  Upload,
  UserCheck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import {
  computeProductAmounts,
  DEALER_BASELINE_KPIS,
  DEALER_MOBILE_TILES,
  DEALER_QUICK_ACTIONS,
  DEALER_SALES_TREND_BY_RANGE,
  formatDealerINR,
  formatSignedPct,
  getMobileMonthlyBars,
  type DealerNavAction,
  type LiquidFilter,
  type MobileMetricTab,
  type TrendRangeKey,
} from "./dealerBaselineData";
import {
  MobileMonthlyBarChart,
  SalesTrendChart,
  TopProductsDonut,
} from "./components/DealerCharts";
import AgsImportDialog from "./components/AgsImportDialog";
import { useDealerLiveMetrics } from "./hooks/useDealerLiveMetrics";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import { BigButton, MoneyText, StatusBanner } from "@/components/common";

const ACTION_ICONS: Record<DealerNavAction["iconKey"], LucideIcon> = {
  sales: FileText,
  purchase: ShoppingBag,
  inventory: Box,
  customers: Users,
  reports: BarChart2,
  reminders: Bell,
  day_business: FileSpreadsheet,
  shortage: UserCheck,
  bank: Landmark,
  attendance: CalendarCheck,
  employee_business: Users,
  day_closing: CalendarCheck,
};

interface KpiCardSpec {
  id: string;
  label: string;
  amount: number | null;
  deltaPct: number;
  compareLabel: string;
  icon: LucideIcon;
  note?: string;
}

export default function DealerDashboardPage() {
  const [trendRange, setTrendRange] = useState<TrendRangeKey>("This Month");
  const [mobileTab, setMobileTab] = useState<MobileMetricTab>("Purchase");
  const [liquidFilter, setLiquidFilter] = useState<LiquidFilter>("All Liquids");
  const [agsOpen, setAgsOpen] = useState(false);

  const { hasRole } = useCurrentUser();
  const isAdminOrManager = hasRole("ADMIN", "MANAGER");
  const live = useDealerLiveMetrics();

  const kpis = DEALER_BASELINE_KPIS;
  const totalSales = live.totalSales;
  const totalPurchase = live.totalPurchase;
  const totalProfit = live.totalProfit;
  const outstanding = live.outstanding;

  const activeProducts = live.topProducts;
  const activeTransactions = live.recentTransactions;

  const kpiCards: KpiCardSpec[] = [
    {
      id: "sales",
      label: "Total Sales",
      amount: totalSales,
      deltaPct: kpis.salesDeltaPct,
      compareLabel: kpis.salesCompareLabel,
      icon: Fuel,
    },
    {
      id: "purchase",
      label: "Total Purchase",
      amount: totalPurchase,
      deltaPct: kpis.purchaseDeltaPct,
      compareLabel: kpis.purchaseCompareLabel,
      icon: ShoppingCart,
      note: "Tanker deliveries today",
    },
    {
      id: "profit",
      label: "Net Profit (P&L)",
      amount: totalProfit,
      deltaPct: kpis.profitDeltaPct,
      compareLabel: kpis.profitCompareLabel,
      icon: TrendingUp,
      note:
        live.marginSource === "UNCONFIGURED"
          ? "Configure procurement margin rate"
          : undefined,
    },
    {
      id: "outstanding",
      label: "Outstanding",
      amount: outstanding,
      deltaPct: kpis.outstandingDeltaPct,
      compareLabel: kpis.outstandingCompareLabel,
      icon: Wallet,
    },
  ];

  const trendPoints = DEALER_SALES_TREND_BY_RANGE[trendRange];
  const productSlices = useMemo(
    () => computeProductAmounts(Number(totalSales ?? 0), activeProducts),
    [totalSales, activeProducts]
  );
  const mobileBars = useMemo(
    () => getMobileMonthlyBars(mobileTab, liquidFilter),
    [mobileTab, liquidFilter]
  );

  // Focused 2-screen Attendant workspace for OPERATOR role (no profit, bank, or other customers' balances)
  if (!isAdminOrManager) {
    return (
      <div className="w-full max-w-[760px] mx-auto space-y-4">
        {live.isError && (
          <StatusBanner
            tone="problem"
            title="Data load nahi hua. Server se connection check karein."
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

        <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-5 space-y-4">
          <div>
            <p className="text-sm font-medium text-[#4B5563]">Meri shift · Today&apos;s slips &amp; meters</p>
            <div className="mt-1">
              <MoneyText
                value={totalSales}
                isLoading={live.isLoading}
                isError={live.isError}
                size="closing"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Link to="/dashboard/slips">
              <BigButton variant="primary" fullWidth icon={<Camera size={20} />}>
                Slip lo / New slip
              </BigButton>
            </Link>
            <Link to="/dashboard/register">
              <BigButton variant="secondary" fullWidth icon={<ReceiptText size={20} />}>
                Meri shift / Meter reading
              </BigButton>
            </Link>
          </div>
        </div>

        <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-4 space-y-3">
          <h2 className="text-[18px] font-bold text-[#111827]">Recent Slips Today</h2>
          {activeTransactions.length === 0 ? (
            <p className="py-4 text-sm text-[#4B5563]">Abhi koi slip nahi hai. Upar se nayi slip lein.</p>
          ) : (
            <div className="divide-y divide-[#E5E7EB]">
              {activeTransactions.map((tx) => (
                <div key={tx.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#111827] truncate">{tx.description}</p>
                    <p className="text-xs text-[#4B5563]">{tx.date}</p>
                  </div>
                  <MoneyText value={tx.amount} size="md" />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-[1440px] mx-auto">
      {/* ══════════════════════════════════════════
          DESKTOP LAYOUT (>= 768px) — Manager / Owner
          ══════════════════════════════════════════ */}
      <div className="hidden md:block space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[20px] font-bold text-[#111827]">Station Overview</h1>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/dashboard/day-closing"
              className="inline-flex items-center gap-2 rounded-xl bg-[#C2410C] hover:bg-[#9A3412] px-4 py-2 text-[13px] font-semibold text-white transition"
            >
              <CalendarCheck size={15} />
              Today&apos;s Closing
            </Link>
            <button
              type="button"
              onClick={() => setAgsOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-[#C2410C]/35 bg-white hover:bg-[#FFF7ED] px-3.5 py-2 text-[13px] font-semibold text-[#C2410C] shadow-2xs transition cursor-pointer"
            >
              <Upload size={14} />
              Import AGS Report
            </button>
          </div>
        </div>

        {live.isError && (
          <StatusBanner
            tone="problem"
            title="Data load nahi hua. Server se connection check karein."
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

        {/* Row 1: 4 KPI Cards */}
        <section
          aria-label="Key Performance Metrics"
          className="grid grid-cols-2 lg:grid-cols-4 gap-4"
        >
          {kpiCards.map((card) => {
            const Icon = card.icon;
            const isPositive = Number(card.deltaPct ?? 0) >= 0;
            const DeltaArrow = isPositive ? ArrowUp : ArrowDown;
            return (
              <div
                key={card.id}
                className="rounded-[14px] border border-[#D1D5DB] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,39,0.04)] flex items-start gap-3.5"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FFF7ED] text-[#F97316]">
                  <Icon size={22} strokeWidth={1.9} />
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-[#4B5563] truncate">
                    {card.label}
                  </p>
                  <div className="mt-0.5">
                    <MoneyText
                      value={card.amount}
                      isLoading={live.isLoading}
                      isError={live.isError}
                      size="kpi"
                      className="text-[24px] tracking-tight text-[#111827]"
                    />
                  </div>
                  {card.note ? (
                    <p className="mt-1.5 text-[11.5px] text-[#4B5563] truncate">{card.note}</p>
                  ) : (
                    <div className="mt-1.5 flex items-center gap-1.5 text-[12px]">
                      <span
                        className={`inline-flex items-center gap-0.5 font-semibold tabular-nums ${
                          isPositive ? "text-[#15803D]" : "text-[#B91C1C]"
                        }`}
                      >
                        <DeltaArrow size={12} strokeWidth={2.5} />
                        {formatSignedPct(card.deltaPct)}
                      </span>
                      <span className="text-[#4B5563] truncate">{card.compareLabel}</span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </section>

        {/* Row 2: 2-Column Charts Row */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 rounded-[14px] border border-[#D1D5DB] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,39,0.04)]">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-[16px] font-bold text-[#111827]">Sales Trend</h2>

              <div className="relative">
                <select
                  aria-label="Sales Trend range"
                  value={trendRange}
                  onChange={(e) => setTrendRange(e.target.value as TrendRangeKey)}
                  className="appearance-none rounded-lg border border-[#D1D5DB] bg-white pl-3 pr-8 py-1.5 text-[12.5px] font-medium text-[#111827] focus:outline-none focus:ring-2 focus:ring-[#C2410C]/30 cursor-pointer"
                >
                  <option value="This Month">This Month</option>
                  <option value="Last Month">Last Month</option>
                  <option value="Last 7 Days">Last 7 Days</option>
                </select>
                <ChevronDown
                  size={14}
                  className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#4B5563]"
                />
              </div>
            </div>

            <SalesTrendChart points={trendPoints} />
          </div>

          <div className="lg:col-span-5 rounded-[14px] border border-[#D1D5DB] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,39,0.04)] flex flex-col justify-between">
            <h2 className="text-[16px] font-bold text-[#111827] mb-3">Top Products</h2>
            <div className="my-auto">
              <TopProductsDonut totalSales={totalSales} products={productSlices} />
            </div>
          </div>
        </section>

        {/* Row 3: 2-Column Bottom Row */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 rounded-[14px] border border-[#D1D5DB] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,39,0.04)]">
            <h2 className="text-[16px] font-bold text-[#111827] mb-3">
              Recent Transactions
            </h2>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[13px]">
                <thead>
                  <tr className="bg-[#F5F6F8] text-[#4B5563]">
                    <th className="py-2.5 px-3 font-medium rounded-l-lg">Date</th>
                    <th className="py-2.5 px-3 font-medium">Description</th>
                    <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                    <th className="py-2.5 px-3 font-medium">Type</th>
                    <th className="py-2.5 px-3 font-medium rounded-r-lg">Status</th>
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

          <div className="lg:col-span-5 rounded-[14px] border border-[#D1D5DB] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,39,0.04)]">
            <h2 className="text-[16px] font-bold text-[#111827] mb-3">Quick Actions</h2>

            <div className="grid grid-cols-3 gap-3">
              {DEALER_QUICK_ACTIONS.map((action) => {
                const Icon = ACTION_ICONS[action.iconKey];
                return (
                  <Link
                    key={action.id}
                    to={action.to}
                    className="group flex flex-col items-center justify-center gap-2 rounded-[14px] border border-[#FFEDD5] bg-[#FFF7ED]/70 hover:bg-[#FFEDD5]/70 py-4 px-2 text-center transition-colors min-h-[84px]"
                  >
                    <Icon
                      size={22}
                      strokeWidth={1.85}
                      className="text-[#C2410C] group-hover:scale-105 transition-transform"
                    />
                    <span className="text-[12.5px] font-semibold text-[#111827]">
                      {action.label}
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      {/* ══════════════════════════════════════════
          MOBILE LAYOUT (< 768px) — Manager / Owner
          ══════════════════════════════════════════ */}
      <div className="md:hidden space-y-3.5">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <h1 className="text-[20px] font-bold text-[#111827]">Aaj ka Hisaab</h1>
          <button
            type="button"
            onClick={() => setAgsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#C2410C]/35 bg-white px-3 py-2 text-xs font-semibold text-[#C2410C] cursor-pointer min-h-[40px]"
          >
            <Upload size={13} />
            Import AGS
          </button>
        </div>

        {live.isError && (
          <StatusBanner
            tone="problem"
            title="Data load nahi hua."
          />
        )}

        <MobileMonthlyBarChart data={mobileBars} />

        {/* Purchase / Sale tabs + All Liquids filter */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-4">
            {(["Purchase", "Sale"] as const).map((tab) => {
              const active = mobileTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setMobileTab(tab)}
                  className={`pb-1.5 text-[14px] font-semibold border-b-2 transition-colors cursor-pointer ${
                    active
                      ? "border-[#C2410C] text-[#C2410C]"
                      : "border-transparent text-[#4B5563]"
                  }`}
                >
                  {tab}
                </button>
              );
            })}
          </div>

          <div className="relative">
            <select
              aria-label="Filter liquids"
              value={liquidFilter}
              onChange={(e) => setLiquidFilter(e.target.value as LiquidFilter)}
              className="appearance-none rounded-xl border border-[#D1D5DB] bg-white pl-3 pr-8 py-1.5 text-[13px] font-medium text-[#111827] cursor-pointer"
            >
              <option value="All Liquids">All Liquids</option>
              <option value="Petrol">Petrol</option>
              <option value="Diesel">Diesel</option>
              <option value="Lubricants">Lubricants</option>
            </select>
            <ChevronDown
              size={14}
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#4B5563]"
            />
          </div>
        </div>

        {/* 3x3 White Rounded Tiles Grid */}
        <div className="grid grid-cols-3 gap-2.5">
          {DEALER_MOBILE_TILES.map((tile) => {
            const Icon = ACTION_ICONS[tile.iconKey];
            return (
              <Link
                key={tile.id}
                to={tile.to}
                className="flex flex-col items-center justify-center gap-1.5 rounded-[14px] border border-[#D1D5DB] bg-white px-2 py-3 text-center shadow-2xs active:scale-[0.98] transition min-h-[82px]"
              >
                <Icon size={22} strokeWidth={1.85} className="text-[#F97316]" />
                <span className="text-[11.5px] font-semibold leading-tight text-[#111827]">
                  {tile.label}
                </span>
              </Link>
            );
          })}
        </div>
      </div>

      <AgsImportDialog
        open={agsOpen}
        onOpenChange={setAgsOpen}
        onImported={() => live.refetch()}
      />
    </div>
  );
}
