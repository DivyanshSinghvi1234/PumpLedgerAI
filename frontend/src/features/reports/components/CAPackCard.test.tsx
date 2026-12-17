import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import CAPackCard from "./CAPackCard";

vi.mock("@/api/client", () => ({
  default: {
    get: vi.fn().mockResolvedValue({
      data: {
        month: "2026-12",
        from_date: "2026-12-01",
        to_date: "2026-12-31",
        ready_for_ca: false,
        pending_tally_count: 5,
        issues: [
          {
            code: "OPEN_DAYS",
            severity: "WARNING",
            title: "2 din ka hisaab band (lock) nahi hai",
            detail: "Open dates: 2026-12-16, 2026-12-17",
            route: "/dashboard/close-day",
          },
        ],
      },
    }),
  },
}));

describe("CAPackCard", () => {
  it("shows 'Pehle yeh theek karein' checklist and Download CA Pack button", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <CAPackCard />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Pehle yeh theek karein/i)).toBeTruthy();
      expect(screen.getByText(/2 din ka hisaab band/i)).toBeTruthy();
    });
    expect(screen.getByRole("link", { name: /Fix karein/i }).getAttribute("href")).toBe("/dashboard/close-day");
    expect(screen.getByRole("button", { name: /Download CA Pack/i })).toBeTruthy();
  });
});
