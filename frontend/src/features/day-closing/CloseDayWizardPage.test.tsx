import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import CloseDayWizardPage from "./CloseDayWizardPage";

let mockIsAdmin = true;

vi.mock("@/features/auth/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    user: { uuid: "u-1", role: mockIsAdmin ? "ADMIN" : "MANAGER", full_name: "Test" },
    role: mockIsAdmin ? "ADMIN" : "MANAGER",
    hasRole: (...roles: string[]) =>
      mockIsAdmin ? roles.includes("ADMIN") : roles.includes("MANAGER"),
    activePump: { uuid: "pump-1", name: "Shri Vichaxan Filling Station" },
  }),
}));

vi.mock("./services/dayClosingService", () => ({
  default: {
    getDraft: vi.fn().mockResolvedValue({
      closing_date: "2026-12-17",
      already_closed: false,
      existing_closing_uuid: null,
      gross_meter_sales: 11200,
      cash_sales: 9300,
      upi_sales: 1900,
      card_sales: 0,
      bank_sales: 0,
      credit_sales: 0,
      total_voucher_sales: 2900,
      upi_count: 1,
      card_count: 0,
      credit_count: 0,
      cash_expenses: 0,
      opening_float: 0,
      nozzle_lines: [
        {
          nozzle_uuid: "n-1",
          nozzle_name: "Nozzle 1",
          fuel_type: "DIESEL",
          opening_reading: 1000,
          closing_reading: null,
          interim_6am_reading: null,
          testing_liters: 0,
          sales_liters: 0,
          rate: 95,
          amount: 0,
          missing_reading: true,
        },
      ],
      tank_dips: [],
      warnings: [],
    }),
    closeDay: vi.fn(),
    reopenClosing: vi.fn(),
  },
}));

vi.mock("@/features/pipeline/services/pipelineService", () => ({
  pipelineService: {
    getSnapshot: vi.fn().mockResolvedValue({
      date: "2026-12-17",
      is_locked: false,
      closing_uuid: null,
      meters: { gross_meter_sales: 11200, total_liters: 120, missing_nozzles: [], nozzle_count: 1 },
      vouchers: { cash_sales: 1000, upi_sales: 1900, card_sales: 0, bank_sales: 0, credit_sales: 0, total_voucher_sales: 2900, unbilled_cash_fuel: 8300, meter_vs_voucher_gap: 8300 },
      cash_proof: {
        opening_float: 0,
        cash_fuel_sales: 9300,
        cash_other_income: 0,
        cash_payments_received: 0,
        cash_expenses: 0,
        cash_bank_deposits: 0,
        cash_to_next_day: 0,
        expected_drawer_cash: 9300,
        counted_notes_total: 0,
        variance: -9300,
        denom_source: "NONE",
        denominations: { notes_500: 0, notes_200: 0, notes_100: 0, notes_50: 0, notes_20: 0, notes_10: 0, coins: 0 },
      },
      digital_collections: { voucher_upi: 1900, voucher_card: 0, voucher_bank: 0, credit_payments_digital: 500, total_digital: 2400 },
      shift_settlement: { count: 0, total_variance: 0, latest_uuid: null },
      bank_reconciliation: [],
    }),
    getPreLockCheck: vi.fn().mockResolvedValue({
      date: "2026-12-17",
      can_lock: true,
      variance: 0,
      checkpoints: [{ id: "nozzle_readings", title: "All nozzles recorded", passed: true, detail: "OK" }],
    }),
  },
}));

vi.mock("@/features/vouchers/services/voucherService", () => ({
  default: { getVouchers: vi.fn().mockResolvedValue({ items: [] }) },
}));

vi.mock("@/api/client", () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: { has_6am_change: false } }),
  },
}));

vi.mock("@/features/inventory/services/inventoryService", () => ({
  default: {
    postBulkReadings: vi.fn(),
  },
}));

function renderWizard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <CloseDayWizardPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("CloseDayWizardPage (Phase 3)", () => {
  beforeEach(() => {
    localStorage.clear();
    mockIsAdmin = true;
  });

  it("blocks closing < opening unless Rollover is checked, and keeps expected cash blind until saved", async () => {
    renderWizard();

    const closeInput = await screen.findByPlaceholderText("Closing daalein");
    fireEvent.change(closeInput, { target: { value: "900" } });
    expect(await screen.findByText(/Closing < Opening/i)).toBeInTheDocument();

    // Fix reading so step can advance
    fireEvent.change(closeInput, { target: { value: "1100" } });

    // Jump to Step 4 (Blind Cash Ginti)
    fireEvent.click(screen.getByRole("button", { name: /4\. Cash Ginti/i }));

    // Expected cash ₹9,300 MUST be hidden before saving cash count
    expect(screen.queryByText("₹9,300")).not.toBeInTheDocument();

    // Enter 18 x ₹500 notes = ₹9,000 and save blind count
    fireEvent.change(screen.getByLabelText("₹500 Note"), { target: { value: "18" } });
    fireEvent.click(screen.getByRole("button", { name: "Cash ginti save karein" }));

    // Expected ₹9,300 and shortage message now revealed
    expect(await screen.findByText("₹9,300")).toBeInTheDocument();
    expect(screen.getByText(/₹300 kam hai/i)).toBeInTheDocument();

    // Step 5 shows WhatsApp share + backend expected-cash waterfall
    fireEvent.click(screen.getByRole("button", { name: /5\. Check & Band/i }));
    expect(await screen.findByText(/Expected Cash Equation/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /WhatsApp Share/i })).toHaveAttribute(
      "href",
      expect.stringContaining("https://wa.me/")
    );
  });
});
