import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ThermalReceiptSheet } from "./ThermalReceiptSheet";
import { buildEscPosSlipBytes, buildSlipPlainLines } from "@/lib/thermalPrint";

const sampleSlip = {
  stationName: "PumpLedger Fuel Station",
  slipNumber: "POS-102938",
  dateStr: "2026-12-17",
  fuelType: "DIESEL",
  quantityLiters: 22.42,
  ratePerLiter: 89.2,
  totalAmount: 2000,
  paymentMode: "CREDIT",
  vehicleNumber: "GJ12AX8910",
  customerName: "Sharma Transport",
};

describe("ThermalReceiptSheet & thermalPrint", () => {
  it("formats 58mm plain lines and ESC/POS byte stream", () => {
    const lines = buildSlipPlainLines(sampleSlip, "58mm");
    expect(lines[0]).toBe("PUMPLEDGER FUEL STATION");
    expect(lines.some((l) => l.includes("GJ12AX8910"))).toBe(true);
    expect(lines.some((l) => l.includes("2,000.00"))).toBe(true);

    const bytes = buildEscPosSlipBytes(sampleSlip, "58mm");
    expect(bytes[0]).toBe(0x1b);
    expect(bytes[1]).toBe(0x40);
    expect(bytes.length).toBeGreaterThan(80);
  });

  it("renders width switch, System Print, Share Slip Image, and WhatsApp link", () => {
    render(
      <ThermalReceiptSheet open={true} onOpenChange={() => {}} slip={sampleSlip} />
    );

    expect(screen.getByText(/Thermal Slip Print/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /System Print \(58mm\)/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Share Slip Image/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: /WhatsApp/i })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /80mm Roll/i }));
    expect(screen.getByRole("button", { name: /System Print \(80mm\)/i })).toBeTruthy();
  });
});
