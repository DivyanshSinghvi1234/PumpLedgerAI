import { describe, expect, it } from "vitest";
import {
  classifyDipVariance,
  estimateCylinderLiters,
  evaluateDensityDiff,
  lookupCalibrationLiters,
} from "./tankHelpers";

describe("tankHelpers (Phase 4)", () => {
  it("interpolates cm to liters using calibration chart points", () => {
    const pts = [
      { cm: 0, liters: 0 },
      { cm: 50, liters: 4000 },
      { cm: 100, liters: 10000 },
    ];
    expect(lookupCalibrationLiters(25, pts)).toBe(2000);
    expect(lookupCalibrationLiters(75, pts)).toBe(7000);
    expect(lookupCalibrationLiters(120, pts)).toBe(10000);
  });

  it("estimates half tank capacity at radius height for cylinder fallback", () => {
    expect(estimateCylinderLiters(100, 200, 20000)).toBe(10000);
  });

  it("classifies dip variance in plain words with early warning and MDG 4% regulatory limit", () => {
    const ok = classifyDipVariance(-10, 10000, "DIESEL", 0.5);
    expect(ok.severity).toBe("THEEK");
    expect(ok.title).toContain("Hisaab aur dip mil rahe hain");

    const warn = classifyDipVariance(-120, 10000, "DIESEL", 0.5);
    expect(warn.severity).toBe("DHYAAN");
    expect(warn.title).toContain("120 L kam dikh raha hai");

    const crit = classifyDipVariance(-450, 10000, "DIESEL", 0.5);
    expect(crit.severity).toBe("TURANT");
    expect(crit.title).toContain("Malik aur company officer ko batayein");
    expect(crit.detail).toContain("leak ka saboot nahi hai");
  });

  it("evaluates tanker density difference against MDG 2024 ±3.0 kg/m³ limit", () => {
    expect(evaluateDensityDiff(830.0, 832.5)).toEqual({ diff: 2.5, withinLimit: true });
    expect(evaluateDensityDiff(830.0, 834.0)).toEqual({ diff: 4.0, withinLimit: false });
  });
});
