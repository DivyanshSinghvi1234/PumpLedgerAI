import { useQuery } from "@tanstack/react-query";
import api from "@/api/client";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import { pipelineService, type DailySnapshot } from "@/features/pipeline/services/pipelineService";
import inventoryService from "@/features/inventory/services/inventoryService";
import { getTodayDateString } from "@/lib/utils";
import { useDashboard } from "./useDashboard";
import {
  type DealerTransaction,
  type TopProductItem,
} from "../dealerBaselineData";

interface CommandCenterResponse {
  pnl_today?: {
    fuel_revenue: number;
    fuel_gross_margin: number;
    other_income: number;
    total_expenses: number;
    stock_loss_value: number;
    true_net_profit: number;
  };
  balance_sheet?: {
    cash_in_hand: number;
    bank_balance: number;
    total_liquid_funds: number;
    customer_receivables: number;
  };
}

export interface DealerAlert {
  id: string;
  tone: "warning" | "problem" | "info";
  title: string;
  to: string;
}

export interface LiveDealerMetrics {
  hasLiveData: boolean;
  isLoading: boolean;
  isError: boolean;
  totalSales: number | null;
  totalPurchase: number | null;
  totalExpenses: number | null;
  totalProfit: number | null;
  marginSource: string | null;
  outstanding: number | null;
  snapshot: DailySnapshot | null;
  topProducts: TopProductItem[];
  recentTransactions: DealerTransaction[];
  alerts: DealerAlert[];
  refetch: () => void;
}

export function useDealerLiveMetrics(): LiveDealerMetrics {
  const { hasRole } = useCurrentUser();
  const isAdminOrManager = hasRole("ADMIN", "MANAGER");
  const todayStr = getTodayDateString();

  const dashboardQuery = useDashboard(isAdminOrManager);

  const snapshotQuery = useQuery({
    queryKey: ["daily-snapshot", todayStr],
    queryFn: () => pipelineService.getSnapshot(todayStr),
    enabled: isAdminOrManager,
  });

  const commandCenterQuery = useQuery({
    queryKey: ["command-center", 7],
    queryFn: async () => {
      const res = await api.get<CommandCenterResponse>("/v1/command-center", {
        params: { forecast_days: 7 },
      });
      return res.data;
    },
    enabled: isAdminOrManager,
  });

  const deliveriesQuery = useQuery({
    queryKey: ["tanker-deliveries"],
    queryFn: () => inventoryService.getDeliveries(),
    enabled: isAdminOrManager,
  });

  const summary = dashboardQuery.data?.summary;
  const snapshot = snapshotQuery.data ?? null;
  const cc = commandCenterQuery.data;
  const deliveries = deliveriesQuery.data ?? [];

  const salesFailed = dashboardQuery.isError && (!isAdminOrManager || snapshotQuery.isError);
  const meterSales = Number(snapshot?.meters?.gross_meter_sales ?? 0);
  const todayVoucherSales = Number(summary?.today_sales ?? 0);
  const totalSales = salesFailed
    ? null
    : meterSales > 0
      ? meterSales
      : todayVoucherSales;

  const purchaseFailed = !isAdminOrManager || deliveriesQuery.isError;
  const todayPurchase = deliveries
    .filter((d) => String(d.delivery_date || "").startsWith(todayStr))
    .reduce(
      (sum, d) =>
        sum + Number(d.quantity_liters ?? 0) * Number(d.procurement_rate ?? 0),
      0
    );
  const totalPurchase = purchaseFailed ? null : todayPurchase;

  const rawProfit = cc?.pnl_today?.true_net_profit ?? snapshot?.profit?.net_profit;
  const totalProfit =
    isAdminOrManager && rawProfit !== undefined && rawProfit !== null
      ? Number(rawProfit)
      : null;

  const rawExpenses = cc?.pnl_today?.total_expenses ?? snapshot?.profit?.total_expenses;
  const totalExpenses =
    isAdminOrManager && rawExpenses !== undefined && rawExpenses !== null
      ? Number(rawExpenses)
      : null;

  const marginSource = snapshot?.profit?.margin_source ?? null;

  const outstanding =
    isAdminOrManager && cc?.balance_sheet && !commandCenterQuery.isError
      ? Number(cc.balance_sheet.customer_receivables ?? 0)
      : null;

  // Build product mix from fuel_distribution ONLY when live data exists (never fake 0% slices)
  const dist = dashboardQuery.data?.fuel_distribution;
  const petrolCount = Number(dist?.petrol ?? 0);
  const dieselCount = Number(dist?.diesel ?? 0);
  const lubeCount = Number(dist?.lubricant ?? 0);
  const distTotal = petrolCount + dieselCount + lubeCount;

  const topProducts: TopProductItem[] =
    distTotal > 0
      ? [
          {
            id: "petrol",
            label: "Petrol",
            percent: Math.round((petrolCount / distTotal) * 100),
            color: "#F97316",
          },
          {
            id: "diesel",
            label: "Diesel",
            percent: Math.round((dieselCount / distTotal) * 100),
            color: "#2563EB",
          },
          {
            id: "lubricants",
            label: "Lubricants",
            percent: Math.max(
              0,
              100 -
                Math.round((petrolCount / distTotal) * 100) -
                Math.round((dieselCount / distTotal) * 100)
            ),
            color: "#16A34A",
          },
        ]
      : [];

  const recentVouchers = dashboardQuery.data?.recent_vouchers ?? [];
  const recentTransactions: DealerTransaction[] = recentVouchers.slice(0, 5).map((v) => ({
    id: v.uuid,
    date: String(v.invoice_date || todayStr),
    description: `${v.payment_mode} Sale - ${v.vehicle_number || v.invoice_number}`,
    amount: Number(v.total_amount ?? 0),
    type: "Income",
    status: v.verification_status === "VERIFIED" ? "Success" : "Pending",
  }));

  const isLoading =
    dashboardQuery.isLoading ||
    (isAdminOrManager &&
      (snapshotQuery.isLoading ||
        commandCenterQuery.isLoading ||
        deliveriesQuery.isLoading));

  const isError =
    dashboardQuery.isError ||
    (isAdminOrManager &&
      (snapshotQuery.isError ||
        commandCenterQuery.isError ||
        deliveriesQuery.isError));

  const hasLiveData =
    Number(totalSales ?? 0) > 0 ||
    Number(totalPurchase ?? 0) > 0 ||
    Number(outstanding ?? 0) > 0 ||
    recentTransactions.length > 0;

  const alerts: DealerAlert[] = [];
  if (isAdminOrManager) {
    const pendingSlips = recentTransactions.filter((t) => t.status === "Pending").length;
    if (pendingSlips > 0) {
      alerts.push({
        id: "pending-slips",
        tone: "warning",
        title: `${pendingSlips} slip${pendingSlips === 1 ? "" : "s"} waiting for review`,
        to: "/dashboard/slips?tab=list",
      });
    }
    if (snapshot?.profit?.margin_source === "UNCONFIGURED") {
      alerts.push({
        id: "margin-unconfigured",
        tone: "info",
        title: "Set fuel commission rate to estimate profit",
        to: "/dashboard/money?tab=profit",
      });
    }
    if ((cc as any)?.cashflow_forecast?.low_balance_warning) {
      alerts.push({
        id: "low-cash",
        tone: "problem",
        title: "Low projected cash & bank balance",
        to: "/dashboard/money",
      });
    }
    if (snapshot?.meters && Number((snapshot.meters as any).missing_count ?? 0) > 0) {
      const mc = Number((snapshot.meters as any).missing_count);
      alerts.push({
        id: "missing-meters",
        tone: "warning",
        title: `${mc} nozzle meter reading${mc === 1 ? "" : "s"} missing today`,
        to: "/dashboard/day-closing",
      });
    }
  }

  return {
    hasLiveData,
    isLoading,
    isError,
    totalSales,
    totalPurchase,
    totalExpenses,
    totalProfit,
    marginSource,
    outstanding,
    snapshot,
    topProducts,
    recentTransactions,
    alerts,
    refetch: () => {
      void dashboardQuery.refetch();
      if (isAdminOrManager) {
        void snapshotQuery.refetch();
        void commandCenterQuery.refetch();
        void deliveriesQuery.refetch();
      }
    },
  };
}
