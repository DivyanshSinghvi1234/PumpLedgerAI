import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import DealerDashboardPage from "./DealerDashboardPage";
import {
  computeNetLiters,
  computeProductAmounts,
  DEALER_TOP_PRODUCTS,
  formatDealerINR,
} from "./dealerBaselineData";
import { parseAgsReport, SAMPLE_AGS_CSV } from "./agsReportParser";
import { getTodayDateString, getTodayDisplayDateString } from "@/lib/utils";
import type { LiveDealerMetrics } from "./hooks/useDealerLiveMetrics";

const mockLiveState: LiveDealerMetrics = {
  hasLiveData: false,
  isLoading: false,
  isError: false,
  totalSales: 0,
  totalPurchase: 0,
  totalExpenses: 0,
  totalProfit: 0,
  marginSource: "LIVE_RATES",
  outstanding: 0,
  snapshot: null,
  topProducts: DEALER_TOP_PRODUCTS,
  recentTransactions: [],
  alerts: [],
  refetch: vi.fn(),
};

vi.mock("./hooks/useDealerLiveMetrics", () => ({
  useDealerLiveMetrics: () => mockLiveState,
}));

vi.mock("@/features/auth/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    user: { role: "MANAGER", full_name: "Test Manager" },
    hasRole: (...roles: string[]) => roles.includes("MANAGER"),
    activePump: null,
  }),
}));

function renderDashboard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <DealerDashboardPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("DealerDashboardPage", () => {
  beforeEach(() => {
    Object.assign(mockLiveState, {
      hasLiveData: false,
      isLoading: false,
      isError: false,
      totalSales: 0,
      totalPurchase: 0,
      totalExpenses: 0,
      totalProfit: 0,
      marginSource: "LIVE_RATES",
      outstanding: 0,
      snapshot: null,
      topProducts: DEALER_TOP_PRODUCTS,
      recentTransactions: [],
      alerts: [],
    });
  });

  it("formats INR in en-IN and resolves dates in Asia/Kolkata", () => {
    expect(formatDealerINR(128750)).toBe("₹1,28,750");
    expect(formatDealerINR(null)).toBe("₹0");

    // 2026-12-17 19:00 UTC is 2026-12-18 00:30 IST
    const utcBoundary = new Date("2026-12-17T19:00:00Z");
    expect(getTodayDateString(utcBoundary)).toBe("2026-12-18");
    expect(getTodayDisplayDateString(utcBoundary)).toBe("18-12-2026");

    const emptyBreakdown = computeProductAmounts(128750);
    expect(emptyBreakdown.map((p) => p.percent)).toEqual([0, 0, 0, 0]);

    const breakdown = computeProductAmounts(128750, [
      { id: "petrol", label: "Petrol", percent: 40, color: "#F97316" },
      { id: "diesel", label: "Diesel", percent: 30, color: "#2563EB" },
      { id: "lubricants", label: "Lubricants", percent: 20, color: "#16A34A" },
      { id: "others", label: "Others", percent: 10, color: "#F59E0B" },
    ]);
    expect(breakdown.map((p) => p.percent)).toEqual([40, 30, 20, 10]);
    expect(breakdown[0].amount).toBe(51500);
  });

  it("parses AGS CSV reports and flags meter discrepancies and closing < opening", () => {
    const parsed = parseAgsReport(SAMPLE_AGS_CSV);
    expect(parsed.rows).toHaveLength(3);
    expect(parsed.rows[0].fuelType).toBe("PETROL");
    expect(parsed.rows[0].netLiters).toBe(645);
    expect(parsed.rows[0].mathWarning).toBeNull();
    expect(parsed.totalLiters).toBe(1575);

    const bad = parseAgsReport(
      "Nozzle,Product,Opening,Closing,Testing,Net Liters\nN1,Diesel,100,200,0,50"
    );
    expect(bad.rows[0].mathWarning).toContain("Meter diff");

    const reversed = parseAgsReport(
      "Nozzle,Product,Opening,Closing,Testing\nN1,Diesel,500,450,0"
    );
    expect(reversed.rows[0].mathWarning).toContain("Closing (450) < Opening (500)");
    expect(computeNetLiters(1000, 1550, 5)).toBe(545);
    expect(computeNetLiters(500, 450, 0)).toBe(-50);
  });

  it("renders live dashboard KPIs, profit estimate label, and hides fake charts/deltas", () => {
    renderDashboard();

    expect(screen.getAllByText("₹0").length).toBeGreaterThanOrEqual(4);
    expect(screen.queryByRole("button", { name: /Sample Baseline/i })).not.toBeInTheDocument();
    expect(screen.getByText(/No live vouchers recorded yet/i)).toBeInTheDocument();
    expect(screen.getAllByText("Today's profit (estimate until closed)").length).toBeGreaterThanOrEqual(1);

    // Fake delta percentages, empty Sales Trend chart, fake Top Products fallback, and fake mobile bar chart must be hidden
    expect(screen.queryByText(/vs\. yesterday/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/vs\. last week/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Sales Trend")).not.toBeInTheDocument();
    expect(screen.queryByText("Top Products")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Filter liquids")).not.toBeInTheDocument();

    expect(screen.getByRole("button", { name: /Import AGS/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "New slip" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Receive payment" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Today's closing/i }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/All clear today/i)).toBeInTheDocument();
    expect(screen.queryByText("Employee Shortage")).not.toBeInTheDocument();
  });

  it("distinguishes error state from ₹0 when data fails to load", () => {
    Object.assign(mockLiveState, {
      isError: true,
      isLoading: false,
      totalSales: null,
      totalPurchase: null,
      totalProfit: null,
      outstanding: null,
    });
    renderDashboard();

    expect(screen.getAllByRole("alert")[0]).toHaveTextContent(/Unable to load data/i);
    const metricsRegion = screen.getByLabelText("Key Performance Metrics");
    expect(within(metricsRegion).getAllByText("—")).toHaveLength(4);
    expect(within(metricsRegion).queryByText("₹0")).not.toBeInTheDocument();
  });
});
