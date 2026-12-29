import type { DrawPrizeInput, PrizePreset } from "./luckyDrawApi";

export interface PrizeTier {
  fromRank: number;
  toRank: number;
  title: string;
  value: number;
}

function stripTrailingRank(title: string, rank: number): string {
  return title.replace(new RegExp(`\\s*#${rank}$`), "").trim() || title;
}

export function formatTierRange(t: Pick<PrizeTier, "fromRank" | "toRank">): string {
  return t.fromRank === t.toRank ? `#${t.fromRank}` : `#${t.fromRank}–${t.toRank}`;
}

export function expandTiersToPrizes(tiers: PrizeTier[]): DrawPrizeInput[] {
  const out: DrawPrizeInput[] = [];
  for (const t of tiers) {
    const from = Math.max(1, Math.floor(t.fromRank));
    const to = Math.max(from, Math.floor(t.toRank));
    const baseTitle = t.title.trim() || "Cash Prize";
    const value = Math.max(0, Number(t.value) || 0);
    for (let r = from; r <= to; r += 1) {
      out.push({
        rank: r,
        title: from === to ? baseTitle : `${baseTitle} #${r}`,
        value,
        draw_order: r,
      });
    }
  }
  return out.sort((a, b) => a.rank - b.rank);
}

/**
 * Collapse consecutive prizes with the same base title & value into compact tiers
 * so 20+ prizes display cleanly in admin, preset cards, and printed QR posters.
 */
export function groupPrizesIntoTiers(prizes: DrawPrizeInput[]): PrizeTier[] {
  if (prizes.length === 0) return [];
  const sorted = [...prizes].sort((a, b) => a.rank - b.rank);
  const tiers: PrizeTier[] = [];
  for (const p of sorted) {
    const base = stripTrailingRank(p.title, p.rank);
    const val = Number(p.value) || 0;
    const prev = tiers[tiers.length - 1];
    if (
      prev &&
      prev.toRank + 1 === p.rank &&
      prev.value === val &&
      prev.title.toLowerCase() === base.toLowerCase()
    ) {
      prev.toRank = p.rank;
    } else {
      tiers.push({
        fromRank: p.rank,
        toRank: p.rank,
        title: base,
        value: val,
      });
    }
  }
  return tiers;
}

export const BUILTIN_PRIZE_PRESETS: PrizePreset[] = [
  {
    id: "builtin-monthly-5250",
    name: "Monthly ₹5,250 (20 Winners)",
    total_winners: 20,
    total_value: 5250,
    prizes: expandTiersToPrizes([
      { fromRank: 1, toRank: 1, title: "1st Prize", value: 2000 },
      { fromRank: 2, toRank: 2, title: "2nd Prize", value: 1000 },
      { fromRank: 3, toRank: 3, title: "3rd Prize", value: 500 },
      { fromRank: 4, toRank: 5, title: "Cash Prize", value: 250 },
      { fromRank: 6, toRank: 15, title: "Cash Prize", value: 100 },
      { fromRank: 16, toRank: 20, title: "Cash Prize", value: 50 },
    ]),
  },
  {
    id: "builtin-weekly-2000",
    name: "Weekly ₹2,000 (10 Winners)",
    total_winners: 10,
    total_value: 2000,
    prizes: expandTiersToPrizes([
      { fromRank: 1, toRank: 1, title: "1st Prize", value: 700 },
      { fromRank: 2, toRank: 2, title: "2nd Prize", value: 400 },
      { fromRank: 3, toRank: 3, title: "3rd Prize", value: 200 },
      { fromRank: 4, toRank: 10, title: "Cash Prize", value: 100 },
    ]),
  },
  {
    id: "builtin-bumper-10000",
    name: "Bumper ₹10,000 (15 Winners)",
    total_winners: 15,
    total_value: 10000,
    prizes: expandTiersToPrizes([
      { fromRank: 1, toRank: 1, title: "Grand Prize", value: 5000 },
      { fromRank: 2, toRank: 2, title: "2nd Prize", value: 2000 },
      { fromRank: 3, toRank: 3, title: "3rd Prize", value: 1000 },
      { fromRank: 4, toRank: 5, title: "Runner-Up", value: 500 },
      { fromRank: 6, toRank: 15, title: "Cash Prize", value: 100 },
    ]),
  },
];
