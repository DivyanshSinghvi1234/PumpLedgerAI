import type { FuelType } from "@/types/voucher";

export interface AgsParsedRow {
  id: string;
  nozzleLabel: string;
  fuelType: FuelType;
  opening: number | null;
  closing: number | null;
  testing: number;
  netLiters: number;
  rate: number | null;
  amount: number | null;
  mathWarning: string | null;
}

export interface AgsParseResult {
  rows: AgsParsedRow[];
  totalLiters: number;
  totalAmount: number;
  warnings: string[];
}

export const SAMPLE_AGS_CSV = `Nozzle,Product,Opening,Closing,Testing,Net Liters,Rate,Amount
Nozzle 1 (MPD-1),MS Petrol,145210.50,145860.50,5.00,645.00,104.21,67215.45
Nozzle 2 (MPD-1),HSD Diesel,289400.00,290120.00,0.00,720.00,90.45,65124.00
Nozzle 3 (MPD-2),Speed Petrol,41200.25,41410.25,0.00,210.00,108.50,22785.00`;

function toNum(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[₹,\s]/g, "").trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function normalizeFuelType(raw: string | undefined): FuelType {
  const s = (raw || "").toUpperCase();
  if (s.includes("SPEED") || s.includes("XP95") || s.includes("POWER")) return "SPEED";
  if (s.includes("HSD") || s.includes("DIESEL")) return "DIESEL";
  if (s.includes("LUBE") || s.includes("LUBRICANT") || s.includes("OIL")) return "LUBRICANT";
  return "PETROL";
}

function parseDelimitedLine(line: string, delimiter: string): string[] {
  if (delimiter !== ",") {
    return line.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ""));
  }
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function extractMatrix(rawText: string): string[][] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  // AGS / MetaHOS ".xls" exports are often HTML tables
  if (/<table[\s>]/i.test(trimmed) && typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(trimmed, "text/html");
    const trs = Array.from(doc.querySelectorAll("tr"));
    return trs
      .map((tr) =>
        Array.from(tr.querySelectorAll("th, td")).map((cell) =>
          (cell.textContent || "").replace(/\s+/g, " ").trim()
        )
      )
      .filter((r) => r.some(Boolean));
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const sample = lines.slice(0, 5).join("\n");
  const delimiter = sample.includes("\t")
    ? "\t"
    : sample.includes(";") && !sample.includes(",")
      ? ";"
      : ",";

  return lines.map((l) => parseDelimitedLine(l, delimiter));
}

// ponytail: native CSV/TSV/HTML-XLS parser + Excel paste; upgrade to SheetJS if binary .xlsx upload is needed later.
export function parseAgsReport(rawText: string): AgsParseResult {
  const matrix = extractMatrix(rawText);
  if (matrix.length < 2) {
    return {
      rows: [],
      totalLiters: 0,
      totalAmount: 0,
      warnings: ["No tabular rows detected. Export CSV/XLS from AGS or paste table rows from Excel."],
    };
  }

  // Locate header row within first 10 lines
  const headerIdx = matrix.findIndex((row) => {
    const joined = row.join(" ").toLowerCase();
    return (
      (joined.includes("nozzle") || joined.includes("pump") || joined.includes("product") || joined.includes("fuel")) &&
      (joined.includes("opening") || joined.includes("closing") || joined.includes("liter") || joined.includes("qty") || joined.includes("sale"))
    );
  });

  if (headerIdx === -1) {
    return {
      rows: [],
      totalLiters: 0,
      totalAmount: 0,
      warnings: ["Could not find AGS column headers (Nozzle/Product/Opening/Closing/Net Liters)."],
    };
  }

  const headers = matrix[headerIdx].map((h) => h.toLowerCase());
  const findCol = (keywords: string[]) =>
    headers.findIndex((h) => keywords.some((kw) => h.includes(kw)));

  const colNozzle = findCol(["nozzle", "pump", "mpd", "dispenser"]);
  const colProduct = findCol(["product", "fuel", "grade", "item"]);
  const colOpen = findCol(["opening", "open", "start"]);
  const colClose = findCol(["closing", "close", "end"]);
  const colTest = findCol(["testing", "test"]);
  const colNet = findCol(["net", "liter", "ltr", "qty", "volume", "sale qty"]);
  const colRate = findCol(["rate", "price", "rsp"]);
  const colAmt = findCol(["amount", "total", "value", "sale amt", "rs"]);

  const rows: AgsParsedRow[] = [];
  const warnings: string[] = [];

  for (let i = headerIdx + 1; i < matrix.length; i++) {
    const row = matrix[i];
    const joined = row.join(" ").toLowerCase();
    if (!joined || joined.startsWith("total") || joined.includes("grand total")) continue;

    const nozzleLabel = (colNozzle >= 0 ? row[colNozzle] : "") || `Nozzle ${rows.length + 1}`;
    const fuelType = normalizeFuelType(colProduct >= 0 ? row[colProduct] : nozzleLabel);
    const opening = colOpen >= 0 ? toNum(row[colOpen]) : null;
    const closing = colClose >= 0 ? toNum(row[colClose]) : null;
    const testing = Math.max(0, colTest >= 0 ? toNum(row[colTest]) ?? 0 : 0);
    const rawNet = colNet >= 0 ? toNum(row[colNet]) : null;
    const rate = colRate >= 0 ? toNum(row[colRate]) : null;
    const rawAmt = colAmt >= 0 ? toNum(row[colAmt]) : null;

    const computedNet =
      opening !== null && closing !== null ? closing - opening - testing : null;
    const netLiters = rawNet ?? computedNet ?? 0;

    if (closing === null && netLiters <= 0) continue;

    let mathWarning: string | null = null;
    if (opening !== null && closing !== null && closing < opening) {
      mathWarning = `Closing (${closing}) < Opening (${opening})`;
    } else if (computedNet !== null && computedNet < 0) {
      mathWarning = `Negative net liters (${computedNet.toFixed(2)} L)`;
    } else if (computedNet !== null && rawNet !== null && Math.abs(computedNet - rawNet) > 0.5) {
      mathWarning = `Meter diff (${computedNet.toFixed(2)} L) != Net (${rawNet.toFixed(2)} L)`;
    }

    const amount = rawAmt ?? (rate !== null ? Math.round(netLiters * rate * 100) / 100 : null);

    rows.push({
      id: `ags-row-${i}`,
      nozzleLabel,
      fuelType,
      opening,
      closing,
      testing,
      netLiters: Number(netLiters.toFixed(2)),
      rate,
      amount,
      mathWarning,
    });
  }

  if (rows.length === 0) {
    warnings.push("Headers found, but no nozzle reading rows could be extracted.");
  }

  return {
    rows,
    totalLiters: rows.reduce((s, r) => s + Number(r.netLiters ?? 0), 0),
    totalAmount: rows.reduce((s, r) => s + Number(r.amount ?? 0), 0),
    warnings,
  };
}
