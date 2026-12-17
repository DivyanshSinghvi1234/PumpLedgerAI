import { describe, expect, it } from "vitest";
import { parseVoiceSlipTranscript } from "./voiceParser";

describe("parseVoiceSlipTranscript", () => {
  it("parses Hinglish party, amount, and diesel", () => {
    const out = parseVoiceSlipTranscript("Sharma Transport 2000 ka diesel");
    expect(out.fuelType).toBe("DIESEL");
    expect(out.amount).toBe(2000);
    expect(out.customerHint).toBe("Sharma Transport");
  });

  it("parses liters and cash payment mode", () => {
    const out = parseVoiceSlipTranscript("15 litre petrol cash");
    expect(out.liters).toBe(15);
    expect(out.fuelType).toBe("PETROL");
    expect(out.paymentMode).toBe("CASH");
  });

  it("parses gaadi 4 digits and UPI", () => {
    const out = parseVoiceSlipTranscript("Gaadi 8910 UPI 500");
    expect(out.vehicleHint).toBe("8910");
    expect(out.paymentMode).toBe("UPI");
    expect(out.amount).toBe(500);
  });

  it("handles empty speech cleanly", () => {
    expect(parseVoiceSlipTranscript("   ")).toEqual({ rawTranscript: "" });
  });

  it("parses comma-formatted speech numbers like 2,000", () => {
    const out = parseVoiceSlipTranscript("Sharma Transport 2,000 ka diesel");
    expect(out.amount).toBe(2000);
    expect(out.fuelType).toBe("DIESEL");
    expect(out.customerHint).toBe("Sharma Transport");
  });
});
