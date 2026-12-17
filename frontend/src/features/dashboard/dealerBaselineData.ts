import { getTodayDisplayDateString } from "@/lib/utils";

export type TrendRangeKey = "This Month" | "Last Month" | "Last 7 Days";
export type MobileMetricTab = "Purchase" | "Sale";
export type LiquidFilter = "All Liquids" | "Petrol" | "Diesel" | "Lubricants";

export interface DealerKpiSummary {
  date: string;
  totalSales: number;
  salesDeltaPct: number;
  salesCompareLabel: string;
  totalPurchase: number;
  purchaseDeltaPct: number;
  purchaseCompareLabel: string;
  profitDeltaPct: number;
  profitCompareLabel: string;
  outstanding: number;
  outstandingDeltaPct: number;
  outstandingCompareLabel: string;
}

export interface SalesTrendPoint {
  label: string;
  value: number;
  showXAxisLabel?: boolean;
}

export interface TopProductItem {
  id: "petrol" | "diesel" | "lubricants" | "others";
  label: string;
  percent: number;
  color: string;
}

export interface DealerTransaction {
  id: string;
  date: string;
  description: string;
  amount: number;
  type: "Income" | "Expense";
  status: "Success" | "Pending";
}

export interface DealerNavAction {
  id: string;
  label: string;
  to: string;
  iconKey:
    | "sales"
    | "purchase"
    | "inventory"
    | "customers"
    | "reports"
    | "reminders"
    | "day_business"
    | "shortage"
    | "bank"
    | "attendance"
    | "employee_business"
    | "day_closing";
}

export interface MonthlyBarDatum {
  month: string;
  value: number;
}

export const DEALER_DEFAULT_DATE = getTodayDisplayDateString();

export const DEALER_BASELINE_KPIS: DealerKpiSummary = {
  date: DEALER_DEFAULT_DATE,
  totalSales: 0,
  salesDeltaPct: 0,
  salesCompareLabel: "vs. yesterday",
  totalPurchase: 0,
  purchaseDeltaPct: 0,
  purchaseCompareLabel: "vs. last week",
  profitDeltaPct: 0,
  profitCompareLabel: "vs. last week",
  outstanding: 0,
  outstandingDeltaPct: 0,
  outstandingCompareLabel: "vs. last week",
};

/** Safe numeric net liter calculation (returns raw difference so negative readings can be blocked). */
export function computeNetLiters(
  opening: number | null | undefined,
  closing: number | null | undefined,
  testing: number | null | undefined
): number {
  const o = Number(opening ?? 0);
  const c = Number(closing ?? 0);
  const t = Number(testing ?? 0);
  return (Number.isFinite(c) ? c : 0) - (Number.isFinite(o) ? o : 0) - (Number.isFinite(t) ? t : 0);
}

/** Format rupee figures in Indian numbering (e.g. ₹1,28,750) with safe numeric fallback. */
export function formatDealerINR(value: number | null | undefined): string {
  const safe = Math.round(Number(value ?? 0));
  const absFormatted = Math.abs(safe).toLocaleString("en-IN");
  return safe < 0 ? `-₹${absFormatted}` : `₹${absFormatted}`;
}

export function formatSignedPct(pct: number | null | undefined): string {
  const safe = Number(pct ?? 0);
  const sign = safe > 0 ? "+" : "";
  return `${sign}${safe.toFixed(1)}%`;
}

// ponytail: Sales Trend defaults to the ₹0–₹20K scale from image_44d9ec.jpg (where ₹20K resembles 220K).
// Ceiling: change SALES_TREND_Y_MAX to 220_000 and step to 20_000 if switching to 220K scale.
export const SALES_TREND_Y_MAX = 20000;
export const SALES_TREND_Y_TICKS = [0, 5000, 10000, 15000, 20000] as const;

export const DEALER_SALES_TREND_BY_RANGE: Record<TrendRangeKey, SalesTrendPoint[]> = {
  "This Month": [],
  "Last Month": [],
  "Last 7 Days": [],
};

export const DEALER_TOP_PRODUCTS: TopProductItem[] = [
  { id: "petrol", label: "Petrol", percent: 0, color: "#F97316" },
  { id: "diesel", label: "Diesel", percent: 0, color: "#2563EB" },
  { id: "lubricants", label: "Lubricants", percent: 0, color: "#16A34A" },
  { id: "others", label: "Others", percent: 0, color: "#F59E0B" },
];

export function computeProductAmounts(
  totalSales: number | null | undefined,
  products: TopProductItem[] = DEALER_TOP_PRODUCTS
) {
  const safeTotal = Number(totalSales ?? 0);
  return products.map((item) => ({
    ...item,
    amount: Math.round((safeTotal * Number(item.percent ?? 0)) / 100),
  }));
}

export const DEALER_RECENT_TRANSACTIONS: DealerTransaction[] = [];

export const DEALER_QUICK_ACTIONS: DealerNavAction[] = [
  { id: "qa-sales", label: "Today's Closing", to: "/dashboard/day-closing", iconKey: "day_closing" },
  { id: "qa-register", label: "Daily Register", to: "/dashboard/register", iconKey: "sales" },
  { id: "qa-slips", label: "Slips & OCR", to: "/dashboard/slips", iconKey: "purchase" },
  { id: "qa-inventory", label: "Tank & Tanker", to: "/dashboard/inventory", iconKey: "inventory" },
  { id: "qa-customers", label: "Credit", to: "/dashboard/customers", iconKey: "customers" },
  { id: "qa-reports", label: "Reports & CA", to: "/dashboard/money?tab=reports", iconKey: "reports" },
];

export const MOBILE_BAR_TICKS = [240000, 260000, 280000, 300000, 320000, 340000] as const;

const MOBILE_MONTH_BASE: MonthlyBarDatum[] = [
  { month: "Aug, 2026", value: 0 },
  { month: "Sep, 2026", value: 0 },
  { month: "Oct, 2026", value: 0 },
  { month: "Nov, 2026", value: 0 },
  { month: "Dec, 2026", value: 0 },
  { month: "Jan, 2026", value: 0 },
  { month: "Feb, 2026", value: 0 },
  { month: "Mar, 2026", value: 0 },
  { month: "Apr, 2026", value: 0 },
  { month: "May, 2026", value: 0 },
  { month: "Jun, 2026", value: 0 },
  { month: "Jul, 2026", value: 0 },
];

export function getMobileMonthlyBars(
  _tab: MobileMetricTab,
  _liquid: LiquidFilter
): MonthlyBarDatum[] {
  return MOBILE_MONTH_BASE;
}

export const DEALER_MOBILE_TILES: DealerNavAction[] = [
  { id: "mob-day-business", label: "Day Business", to: "/dashboard/register", iconKey: "day_business" },
  { id: "mob-shortage", label: "Employee Shortage", to: "/dashboard/hyper-shift", iconKey: "shortage" },
  { id: "mob-bank", label: "Bank Deposits", to: "/dashboard/money", iconKey: "bank" },
  { id: "mob-customers", label: "Credit Customers", to: "/dashboard/customers", iconKey: "customers" },
  { id: "mob-stock", label: "Stock", to: "/dashboard/inventory", iconKey: "inventory" },
  { id: "mob-attendance", label: "Attendance", to: "/dashboard/settings?tab=staff", iconKey: "attendance" },
  { id: "mob-emp-biz", label: "Employee Wise Business", to: "/dashboard/hyper-shift", iconKey: "employee_business" },
  { id: "mob-reports", label: "Reports", to: "/dashboard/money?tab=reports", iconKey: "reports" },
  { id: "mob-day-close", label: "Day Business", to: "/dashboard/day-closing", iconKey: "day_closing" },
];
