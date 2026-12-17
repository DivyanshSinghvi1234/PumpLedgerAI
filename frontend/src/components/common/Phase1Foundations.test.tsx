import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import {
  BigButton,
  ConfirmSheet,
  MoneyText,
  NumberPad,
  PartyCard,
  StatusBanner,
  TankGauge,
} from "@/components/common";
import Sidebar from "@/components/layout/Sidebar";
import { translateText } from "@/i18n/translations";

let mockUserRole: "ADMIN" | "MANAGER" | "OPERATOR" = "MANAGER";

vi.mock("@/features/auth/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    user: { uuid: "u-1", role: mockUserRole, full_name: "Test User" },
    role: mockUserRole,
    hasRole: (...roles: string[]) => roles.includes(mockUserRole),
    pumps: [{ uuid: "p-1", name: "BPCL Main" }],
    activePump: { uuid: "p-1", name: "BPCL Main" },
    switchPump: vi.fn(),
  }),
}));

describe("Phase 1 Foundations", () => {
  it("renders MoneyText states distinctly without ₹0 fallback on error", () => {
    const { rerender } = render(<MoneyText value={128750} />);
    expect(screen.getByText("₹1,28,750")).toBeInTheDocument();

    rerender(<MoneyText value={null} isError />);
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.queryByText("₹0")).not.toBeInTheDocument();

    rerender(<MoneyText value={2450.5} unit="L" decimals />);
    expect(screen.getByText("2,450.50 L")).toBeInTheDocument();
  });

  it("renders BigButton, StatusBanner, PartyCard, TankGauge, NumberPad, and ConfirmSheet", () => {
    const onDone = vi.fn();
    const onPadChange = vi.fn();
    const onConfirm = vi.fn();

    render(
      <div>
        <BigButton variant="primary">Slip save karein</BigButton>
        <StatusBanner tone="warning" title="Diesel 120 L kam dikh raha hai." />
        <StatusBanner tone="good" title="Hisaab aur dip mil rahe hain." />
        <PartyCard
          name="Ramesh Transport"
          phone="9876543210"
          balance={34500}
          creditLimit={50000}
          overdueDays={18}
          onGiveCredit={vi.fn()}
          onReceivePayment={vi.fn()}
        />
        <TankGauge
          name="HSD Tank 1"
          fuelLabel="Diesel"
          currentLiters={8400}
          capacityLiters={20000}
          daysRemaining={2.3}
          onOrder={vi.fn()}
        />
        <NumberPad value="12" onChange={onPadChange} onDone={onDone} />
      </div>
    );

    expect(screen.getByRole("button", { name: "Slip save karein" })).toHaveClass("bg-[#C2410C]");
    expect(screen.getByText(/⚠ Diesel 120 L kam dikh raha hai/)).toBeInTheDocument();
    expect(screen.getByText(/✓ Hisaab aur dip mil rahe hain/)).toBeInTheDocument();
    expect(screen.getByText("Ramesh Transport")).toBeInTheDocument();
    expect(screen.getByText("18 din se")).toBeInTheDocument();
    expect(screen.getByText("₹34,500")).toBeInTheDocument();
    expect(screen.getByText("HSD Tank 1")).toBeInTheDocument();
    expect(screen.getByText("lagbhag 2.3 din ka stock")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "5" }));
    expect(onPadChange).toHaveBeenCalledWith("125");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onDone).toHaveBeenCalled();

    render(
      <ConfirmSheet
        open
        onOpenChange={vi.fn()}
        title="Hisaab band karein?"
        description="Closing lock ho jayega."
        consequenceNote="Reopen sirf Admin kar sakta hai."
        onConfirm={onConfirm}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Pakka karein" }));
    expect(onConfirm).toHaveBeenCalled();
  });

  it("translates plain words into en, hinglish, and hi cleanly", () => {
    expect(translateText("Credit sale", "en")).toBe("Credit sale");
    expect(translateText("Credit sale", "hinglish")).toBe("Udhaar diya");
    expect(translateText("Credit sale", "hi")).toBe("उधार दिया");
    expect(translateText("Payment received", "hinglish")).toBe("Paisa mila");
    expect(translateText("Payment received", "hi")).toBe("पैसा मिला");
  });

  it("restricts OPERATOR sidebar to 2 screens while showing full nav to MANAGER", () => {
    mockUserRole = "OPERATOR";
    const { rerender } = render(
      <MemoryRouter>
        <Sidebar isOpen onClose={vi.fn()} />
      </MemoryRouter>
    );

    expect(screen.getByText("Slip lo / New slip")).toBeInTheDocument();
    expect(screen.getByText("Meri shift / My shift")).toBeInTheDocument();
    expect(screen.queryByText("Credit")).not.toBeInTheDocument();
    expect(screen.queryByText("Money")).not.toBeInTheDocument();

    mockUserRole = "MANAGER";
    rerender(
      <MemoryRouter>
        <Sidebar isOpen onClose={vi.fn()} />
      </MemoryRouter>
    );

    expect(screen.getByText("Home")).toBeInTheDocument();
    expect(screen.getByText("Credit")).toBeInTheDocument();
    expect(screen.getByText("Money")).toBeInTheDocument();
    expect(screen.queryByText("PumpLedger Tools")).not.toBeInTheDocument();
  });
});
