import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import RegisterPage from "./RegisterPage";

vi.mock("@/features/auth/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    user: { username: "manager", full_name: "Test Manager", role: "MANAGER" },
    activePump: { uuid: "p1", name: "Shree Petroleum" },
    hasRole: (r: string) => r === "MANAGER",
  }),
}));

vi.mock("@/features/vouchers/hooks/useVoucherList", () => ({
  useVoucherList: () => ({
    data: { items: [] },
    refetch: vi.fn(),
  }),
}));

vi.mock("@/api/client", () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: null }),
    post: vi.fn().mockResolvedValue({ data: {} }),
  },
}));

vi.mock("@/features/inventory/services/inventoryService", () => ({
  default: {
    getBulkReadingsForm: vi.fn().mockResolvedValue({ items: [] }),
    getPriceSchedules: vi.fn().mockResolvedValue({ items: [] }),
    submitBulkReadings: vi.fn().mockResolvedValue({}),
  },
}));

vi.mock("@/features/payments/services/paymentService", () => ({
  default: {
    getPayments: vi.fn().mockResolvedValue({ items: [] }),
  },
}));

vi.mock("@/features/income/services/incomeService", () => ({
  default: {
    getIncomes: vi.fn().mockResolvedValue({ items: [] }),
    createIncome: vi.fn().mockResolvedValue({}),
    deleteIncome: vi.fn().mockResolvedValue({}),
  },
}));

vi.mock("@/features/day-closing/services/dayClosingService", () => ({
  default: {
    getDraft: vi.fn().mockResolvedValue({ tank_dips: [] }),
    submitClosing: vi.fn().mockResolvedValue({}),
    reopenClosing: vi.fn().mockResolvedValue({}),
    saveTankDips: vi.fn().mockResolvedValue({}),
  },
}));

vi.mock("@/features/admin/services/bankAccountService", () => ({
  default: {
    getBankAccounts: vi.fn().mockResolvedValue([]),
    getUpiAccounts: vi.fn().mockResolvedValue([]),
    getUpiCollectionSummary: vi.fn().mockResolvedValue({ total_upi: 0, items: [] }),
  },
}));

vi.mock("@/features/staff/services/staffService", () => ({
  default: {
    listEmployees: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("@/features/pipeline/services/pipelineService", () => ({
  pipelineService: {
    getSnapshot: vi.fn().mockResolvedValue({
      date: "2026-12-03",
      is_locked: false,
      vouchers: { credit_sales: 0, upi_sales: 0, card_sales: 0 },
      cash_proof: { expected_drawer_cash: 0, denominations: {} },
      profit: { net_profit: 0, margin_source: "UNCONFIGURED" },
    }),
  },
}));

vi.mock("@/features/customers/services/customerService", () => ({
  default: {
    getCustomers: vi.fn().mockResolvedValue({ items: [] }),
  },
}));

vi.mock("@/components/common/BankAccountSelect", () => ({
  default: () => <div data-testid="bank-select-mock" />,
}));

vi.mock("@/components/common/UpiCollectionBreakdown", () => ({
  default: () => null,
}));

function renderRegister() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <RegisterPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("RegisterPage smoke tests", () => {
  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  it("renders Register Book and Station Setup Checklist", async () => {
    renderRegister();
    expect(screen.getByText("Register Book")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText("Station Setup Checklist")).toBeInTheDocument();
    });
    expect(screen.getByText("1. Add Tanks & Nozzles")).toBeInTheDocument();
  });

  it("opens Full Screen with Rotate button and exits cleanly on Escape", async () => {
    renderRegister();
    const fsBtns = screen.getAllByText("Full Screen");
    fireEvent.click(fsBtns[0]);

    expect(screen.getByText("Auto-Fit Screen")).toBeInTheDocument();
    expect(screen.getByText("Rotate")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByText("Auto-Fit Screen")).not.toBeInTheDocument();
    });
  });

  it("minimizes and restores the register from the toolbar", () => {
    renderRegister();
    const minBtn = screen.getByTitle("Minimize Register");
    fireEvent.click(minBtn);

    expect(screen.getByText("Show Register")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Show Register"));
    expect(screen.queryByText("Show Register")).not.toBeInTheDocument();
  });
});
