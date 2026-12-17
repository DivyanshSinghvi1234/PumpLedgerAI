import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import TankerChecklistModal from "./TankerChecklistModal";
import type { FuelTank } from "../types";

vi.mock("@/api/client", () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: [] }),
  },
}));

const sampleTank: FuelTank = {
  id: 1,
  uuid: "tank-1",
  name: "HSD Tank 1",
  fuel_type: "DIESEL",
  capacity_liters: 20000,
  current_stock_liters: 5000,
  tally_godown_name: null,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};

describe("TankerChecklistModal", () => {
  it("blocks unloading when density diff exceeds ±3 kg/m³ and submits checklist notes once valid", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onSubmit = vi.fn();

    render(
      <QueryClientProvider client={qc}>
        <TankerChecklistModal
          open={true}
          onOpenChange={() => {}}
          tanks={[sampleTank]}
          initialTankUuid="tank-1"
          onSubmit={onSubmit}
        />
      </QueryClientProvider>
    );

    expect((screen.getByRole("button", { name: /Pehle 4 Checks/i }) as HTMLButtonElement).disabled).toBe(true);

    // Mark all 4 checks "Theek"
    for (const btn of screen.getAllByRole("button", { name: /^Theek$/i })) {
      fireEvent.click(btn);
    }

    // Enter density diff = +4.0 kg/m³ -> fails ±3 limit
    const invInput = screen.getByPlaceholderText("e.g. 830.0");
    const obsInput = screen.getByPlaceholderText("e.g. 831.2");
    fireEvent.change(invInput, { target: { value: "830.0" } });
    fireEvent.change(obsInput, { target: { value: "834.0" } });

    expect(screen.getByText(/Unloading rokein! Check fail hua hai/i)).toBeTruthy();
    const blockedBtn = screen.getByRole("button", { name: /Check Fail — Unload Roka Gaya/i }) as HTMLButtonElement;
    expect(blockedBtn.disabled).toBe(true);

    // Fix observed density within ±3 kg/m³ and enter delivery quantity
    fireEvent.change(obsInput, { target: { value: "831.0" } });
    fireEvent.change(screen.getByPlaceholderText("e.g. 12000"), { target: { value: "10000" } });

    const submitBtn = screen.getByRole("button", { name: /Unload Confirm & Stock Jodein/i }) as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(false);
    fireEvent.click(submitBtn);

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0].quantityLiters).toBe(10000);
    expect(onSubmit.mock.calls[0][0].remarks).toContain("MDG Checklist");
    expect(onSubmit.mock.calls[0][0].remarks).toContain("Density@15C diff +1 kg/m³");
  });
});
