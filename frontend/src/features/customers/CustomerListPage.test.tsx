import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi, beforeEach } from "vitest";
import CustomerListPage from "./CustomerListPage";

let mockRole = "MANAGER";

vi.mock("@/features/auth/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    role: mockRole,
    hasRole: (...roles: string[]) => roles.includes(mockRole),
    activePump: { uuid: "pump-1", name: "Test Pump" },
  }),
}));

vi.mock("@/api/client", () => ({
  default: {
    get: vi.fn((url: string) => {
      if (url === "/v1/customers/risk-scores") {
        return Promise.resolve({
          data: [
            {
              customer_uuid: "c-new",
              name: "Alpha Travels",
              mobile: "9999900001",
              outstanding_balance: 5000,
              credit_limit: 50000,
              overdue_days: 4,
              risk_score: "GREEN",
              collection_stage: "CURRENT",
            },
            {
              customer_uuid: "c-old",
              name: "Sharma Logistics",
              mobile: "9876543210",
              outstanding_balance: 34500,
              credit_limit: 30000,
              overdue_days: 22,
              risk_score: "RED",
              collection_stage: "SOFT_HOLD",
            },
          ],
        });
      }
      if (url === "/v1/customers/duplicates") {
        return Promise.resolve({ data: [] });
      }
      if (url === "/v1/settings/pump_upi_id") {
        return Promise.resolve({ data: { key: "pump_upi_id", value: "sharmafuel@okaxis" } });
      }
      return Promise.resolve({ data: { items: [], outstanding_balance: 34500 } });
    }),
    post: vi.fn(),
  },
}));

vi.mock("./hooks/useCustomerList", () => ({
  useCustomerList: () => ({
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    data: {
      items: [
        {
          id: 1,
          uuid: "c-new",
          customer_code: "CUST001",
          name: "Alpha Travels",
          mobile: "9999900001",
          email: null,
          gst_number: null,
          address: null,
          outstanding_balance: 5000,
          opening_balance: 0,
          credit_limit: 50000,
          is_active: true,
        },
        {
          id: 2,
          uuid: "c-old",
          customer_code: "CUST002",
          name: "Sharma Logistics",
          mobile: "9876543210",
          email: null,
          gst_number: null,
          address: null,
          outstanding_balance: 34500,
          opening_balance: 0,
          credit_limit: 30000,
          is_active: true,
        },
      ],
      pagination: { page: 1, page_size: 200, total_items: 2, total_pages: 1 },
    },
  }),
}));

vi.mock("./hooks/useDeleteCustomer", () => ({
  useDeleteCustomer: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));

vi.mock("@/features/vehicles/services/vehicleService", () => ({
  default: {
    getVehicles: vi.fn().mockResolvedValue({
      items: [
        {
          uuid: "v-1",
          customer_uuid: "c-old",
          customer_name: "Sharma Logistics",
          vehicle_number: "GJ12AX8910",
          vehicle_type: "TRUCK",
          outstanding_balance: "34500",
        },
      ],
    }),
  },
}));

vi.mock("@/features/payments/services/paymentService", () => ({
  default: {
    getPayments: vi.fn().mockResolvedValue({ items: [] }),
    createPayment: vi.fn().mockResolvedValue({}),
  },
}));

vi.mock("@/features/inventory/services/inventoryService", () => ({
  default: {
    getPriceSchedules: vi.fn().mockResolvedValue([
      { uuid: "ps-1", fuel_type: "DIESEL", rate: 90, is_applied: true },
    ]),
  },
}));

describe("CustomerListPage (Phase 4 Udhaar Cards)", () => {
  beforeEach(() => {
    mockRole = "MANAGER";
    localStorage.setItem("pump_upi_id", "sharmafuel@okaxis");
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

  async function renderCardsPage() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <CustomerListPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const cardsToggle = await screen.findByRole("button", { name: /^Cards$/i });
    fireEvent.click(cardsToggle);
    return view;
  }

  it("sorts party cards by most overdue first and matches last 4 vehicle digits", async () => {
    await renderCardsPage();

    // Sharma Logistics (22 din se) must appear before Alpha Travels (4 din se)
    const buttons = await screen.findAllByRole("button", { name: /Sharma Logistics|Alpha Travels/ });
    expect(buttons[0].textContent).toContain("Sharma Logistics");

    // Search by last 4 digits of Sharma Logistics' truck "8910"
    const searchInput = screen.getByLabelText("Search credit parties");
    fireEvent.change(searchInput, { target: { value: "8910" } });

    await waitFor(() => {
      expect(screen.getByText("Sharma Logistics")).toBeTruthy();
      expect(screen.queryByText("Alpha Travels")).toBeNull();
    });
  });

  it("opens pre-filled Paisa mila payment sheet and includes UPI ID in WhatsApp reminder", async () => {
    await renderCardsPage();

    await waitFor(() => {
      const waLinks = screen.getAllByRole("link", { name: /WhatsApp reminder/i });
      const sharmaHref = waLinks[0].getAttribute("href") ?? "";
      expect(decodeURIComponent(sharmaHref)).toContain("sharmafuel@okaxis");
      expect(decodeURIComponent(sharmaHref)).toContain("34,500");
    });

    const payButtons = screen.getAllByRole("button", { name: /^Receive Payment$/i });
    fireEvent.click(payButtons[0]);

    await waitFor(() => {
      expect(screen.getByText(/Receive Payment — Sharma Logistics/i)).toBeTruthy();
    });
  });

  it("shows 'Ask Manager for Approval' and blocks over-limit credit for OPERATOR", async () => {
    mockRole = "OPERATOR";
    await renderCardsPage();

    const creditBtns = await screen.findAllByRole("button", { name: /^Give Credit$/i });
    fireEvent.click(creditBtns[0]);

    const amtInput = await screen.findByPlaceholderText("e.g. 2000");
    fireEvent.change(amtInput, { target: { value: "1000" } });

    expect(screen.getByText(/Ask Manager for Approval/i)).toBeTruthy();
    const saveBtn = screen.getByRole("button", { name: /Save Credit/i }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);
  });
});
