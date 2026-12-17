export interface CalibrationPoint {
  cm: number;
  liters: number;
}

export interface TankCalibrationConfig {
  diameterCm?: number;
  points: CalibrationPoint[];
}

export type DipVarianceSeverity = "THEEK" | "DHYAAN" | "TURANT";

export interface DipVarianceAssessment {
  severity: DipVarianceSeverity;
  bannerTone: "good" | "warning" | "problem";
  badgeText: string;
  title: string;
  detail: string;
  varianceLiters: number;
  variancePercent: number;
}

/**
 * Linearly interpolate liters from a sorted cm -> liters calibration chart.
 * Returns null when chart has fewer than 2 points.
 */
export function lookupCalibrationLiters(
  dipCm: number,
  points: CalibrationPoint[]
): number | null {
  if (!Number.isFinite(dipCm) || dipCm < 0 || points.length < 2) {
    return null;
  }
  const sorted = [...points]
    .filter((p) => Number.isFinite(p.cm) && Number.isFinite(p.liters))
    .sort((a, b) => a.cm - b.cm);
  if (sorted.length < 2) return null;

  if (dipCm <= sorted[0].cm) return sorted[0].liters;
  const last = sorted[sorted.length - 1];
  if (dipCm >= last.cm) return last.liters;

  for (let i = 0; i < sorted.length - 1; i++) {
    const low = sorted[i];
    const high = sorted[i + 1];
    if (dipCm >= low.cm && dipCm <= high.cm) {
      const span = high.cm - low.cm;
      if (span <= 0) return low.liters;
      const ratio = (dipCm - low.cm) / span;
      return Number((low.liters + ratio * (high.liters - low.liters)).toFixed(1));
    }
  }
  return null;
}

/**
 * Fallback horizontal cylindrical UST approximation when a dealer hasn't typed a full chart yet.
 */
export function estimateCylinderLiters(
  dipCm: number,
  diameterCm: number,
  capacityLiters: number
): number {
  const safeCap = Math.max(1, Number(capacityLiters ?? 1));
  const safeDiam = Math.max(1, Number(diameterCm ?? 200));
  const h = Math.min(safeDiam, Math.max(0, Number(dipCm ?? 0)));
  const r = safeDiam / 2;
  const cosVal = Math.min(1, Math.max(-1, (r - h) / r));
  const theta = Math.acos(cosVal);
  const fraction = (theta - Math.sin(theta) * Math.cos(theta)) / Math.PI;
  return Number((safeCap * Math.min(1, Math.max(0, fraction))).toFixed(1));
}

/**
 * Plain-language Farak classifier (Blueprint Section 3.4):
 * - Tight early warning (e.g. backend threshold_percent, default 0.5%, or >= 30 L drop) -> ⚠ Dhyaan dein
 * - MDG 2024 4% operational variation limit -> ⛔ Turant dekhein (not proof of leak!)
 * - Otherwise -> ✅ Theek
 */
export function classifyDipVariance(
  varianceLiters: number,
  referenceStockLiters: number,
  fuelLabel: string,
  earlyThresholdPercent = 0.5
): DipVarianceAssessment {
  const safeVar = Number(varianceLiters ?? 0);
  const absL = Math.abs(safeVar);
  const denom = Math.max(1, Math.abs(Number(referenceStockLiters ?? 0)));
  const absPct = (absL / denom) * 100;
  const signedPct = (safeVar / denom) * 100;
  const litersRounded = Math.round(absL);
  const dirWord = safeVar < 0 ? "kam" : "zyada";

  if (absPct >= 4.0) {
    return {
      severity: "TURANT",
      bannerTone: "problem",
      badgeText: "⛔ Turant dekhein",
      title: "Farak limit se zyada. Malik aur company officer ko batayein.",
      detail: `${fuelLabel} mein ${litersRounded.toLocaleString("en-IN")} L (${absPct.toFixed(1)}%) ${dirWord} dikh raha hai — MDG 4% line paar hai. Variance alert leak ka saboot nahi hai; pehle dip, meter aur delivery dobara check karein.`,
      varianceLiters: safeVar,
      variancePercent: Number(signedPct.toFixed(2)),
    };
  }

  if (absPct > earlyThresholdPercent && absL >= 20) {
    return {
      severity: "DHYAAN",
      bannerTone: "warning",
      badgeText: "⚠ Dhyaan dein",
      title: `${fuelLabel} ${litersRounded.toLocaleString("en-IN")} L ${dirWord} dikh raha hai. Dip dobara lein.`,
      detail: `Book stock se ${absPct.toFixed(2)}% farak hai (warning threshold ${earlyThresholdPercent}%). Dubara dip lekar check karein.`,
      varianceLiters: safeVar,
      variancePercent: Number(signedPct.toFixed(2)),
    };
  }

  return {
    severity: "THEEK",
    bannerTone: "good",
    badgeText: "✅ Theek",
    title: "Hisaab aur dip mil rahe hain.",
    detail: `Farak sirf ${absL.toFixed(1)} L (${absPct.toFixed(2)}%) hai — normal range ke andar.`,
    varianceLiters: safeVar,
    variancePercent: Number(signedPct.toFixed(2)),
  };
}

/**
 * MDG 2024 Tanker density tolerance at 15°C: ±3.0 kg/m³ against invoice density.
 */
export function evaluateDensityDiff(
  invoiceDensity?: number | null,
  observedDensity?: number | null
): {
  diff: number | null;
  withinLimit: boolean;
} {
  if (
    invoiceDensity === null ||
    invoiceDensity === undefined ||
    observedDensity === null ||
    observedDensity === undefined ||
    !Number.isFinite(invoiceDensity) ||
    !Number.isFinite(observedDensity)
  ) {
    return { diff: null, withinLimit: true };
  }
  const diff = Number((observedDensity - invoiceDensity).toFixed(2));
  return {
    diff,
    withinLimit: Math.abs(diff) <= 3.0,
  };
}
