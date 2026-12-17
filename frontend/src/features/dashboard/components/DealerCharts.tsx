import { useState } from "react";
import {
  formatDealerINR,
  MOBILE_BAR_TICKS,
  SALES_TREND_Y_MAX,
  SALES_TREND_Y_TICKS,
  type MonthlyBarDatum,
  type SalesTrendPoint,
  type TopProductItem,
} from "../dealerBaselineData";

/** Build smooth quadratic/catmull-like SVG path through points. */
function buildSmoothPath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return "";
  if (coords.length === 1) return `M ${coords[0].x} ${coords[0].y}`;
  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[i];
    const p1 = coords[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

export function SalesTrendChart({ points }: { points: SalesTrendPoint[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 620;
  const height = 225;
  const pad = { top: 14, right: 16, bottom: 30, left: 48 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const hasPoints = points.length > 0;
  const safePoints = hasPoints ? points : [];
  const denom = Math.max(1, safePoints.length - 1);

  const coords = safePoints.map((pt, idx) => {
    const x = pad.left + (idx / denom) * plotW;
    const clamped = Math.max(0, Math.min(SALES_TREND_Y_MAX, Number(pt.value ?? 0)));
    const y = pad.top + plotH - (clamped / SALES_TREND_Y_MAX) * plotH;
    return { ...pt, x, y, value: Number(pt.value ?? 0) };
  });

  const linePath = buildSmoothPath(coords);
  const areaPath =
    coords.length > 0
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} Z`
      : "";

  const activePoint = hoverIdx !== null ? coords[hoverIdx] : null;

  return (
    <div className="relative w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto overflow-visible select-none"
        role="img"
        aria-label="Sales Trend line and area chart"
      >
        <defs>
          <linearGradient id="dealer-sales-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#F97316" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#F97316" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines & Y-axis ticks */}
        {SALES_TREND_Y_TICKS.map((tick) => {
          const y = pad.top + plotH - (tick / SALES_TREND_Y_MAX) * plotH;
          const label = tick === 0 ? "₹0" : `₹${tick / 1000}K`;
          return (
            <g key={tick}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y}
                y2={y}
                stroke="#F3F4F6"
                strokeWidth={1}
              />
              <text
                x={pad.left - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-[#6B7280] text-[11px] font-medium"
              >
                {label}
              </text>
            </g>
          );
        })}

        {/* Vertical axis baseline */}
        <line
          x1={pad.left}
          x2={pad.left}
          y1={pad.top}
          y2={pad.top + plotH}
          stroke="#E5E7EB"
          strokeWidth={1}
        />

        {/* Area & Line */}
        {areaPath && <path d={areaPath} fill="url(#dealer-sales-area)" />}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke="#F97316"
            strokeWidth={2.5}
            strokeLinecap="round"
          />
        )}

        {/* X-axis labels */}
        {coords.map((pt, idx) =>
          pt.showXAxisLabel ? (
            <text
              key={`${pt.label}-${idx}`}
              x={pt.x}
              y={height - 8}
              textAnchor="middle"
              className="fill-[#6B7280] text-[11px] font-medium"
            >
              {pt.label}
            </text>
          ) : null
        )}

        {/* Data markers + invisible hit targets */}
        {coords.map((pt, idx) => {
          const isHovered = hoverIdx === idx;
          return (
            <g
              key={`pt-${pt.label}-${idx}`}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              className="cursor-pointer"
            >
              <circle cx={pt.x} cy={pt.y} r={12} fill="transparent" />
              <circle
                cx={pt.x}
                cy={pt.y}
                r={isHovered ? 5.5 : 3.6}
                fill="#F97316"
                stroke="#FFFFFF"
                strokeWidth={1.6}
              />
            </g>
          );
        })}

        {/* Interactive tooltip */}
        {activePoint && (
          <g transform={`translate(${Math.min(Math.max(activePoint.x, 70), width - 70)}, ${Math.max(activePoint.y - 34, 18)})`}>
            <rect
              x={-44}
              y={-18}
              width={88}
              height={24}
              rx={6}
              fill="#111827"
            />
            <text
              x={0}
              y={-2}
              textAnchor="middle"
              className="fill-white text-[10.5px] font-semibold"
            >
              {activePoint.label}: {formatDealerINR(activePoint.value)}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}

export function TopProductsDonut({
  totalSales,
  products,
}: {
  totalSales: number | null;
  products: Array<TopProductItem & { amount: number }>;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const size = 184;
  const stroke = 36;
  const radius = (size - stroke) / 2;
  const circ = 2 * Math.PI * radius;
  const totalPct = products.reduce((sum, p) => sum + Number(p.percent ?? 0), 0) || 100;

  let cumulativeFrac = 0;
  const slices = products.map((item) => {
    const frac = Number(item.percent ?? 0) / totalPct;
    const startFrac = cumulativeFrac;
    cumulativeFrac += frac;

    // SVG starts at 3 o'clock, rotated -90deg so start is 12 o'clock
    const midAngleRad = (startFrac + frac / 2) * 2 * Math.PI - Math.PI / 2;
    const labelX = size / 2 + radius * Math.cos(midAngleRad);
    const labelY = size / 2 + radius * Math.sin(midAngleRad);

    return {
      ...item,
      frac,
      dash: frac * circ,
      offset: startFrac * circ,
      labelX,
      labelY,
    };
  });

  const hoveredSlice = slices.find((s) => s.id === hoveredId);

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-5">
      {/* Donut Chart */}
      <div className="relative h-[184px] w-[184px] shrink-0">
        <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full select-none">
          <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="#F3F4F6"
              strokeWidth={stroke}
            />
            {slices.map((s) => (
              <circle
                key={s.id}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={s.color}
                strokeWidth={hoveredId === s.id ? stroke + 4 : stroke}
                strokeDasharray={`${s.dash} ${circ - s.dash}`}
                strokeDashoffset={-s.offset}
                className="transition-all duration-200 cursor-pointer"
                onMouseEnter={() => setHoveredId(s.id)}
                onMouseLeave={() => setHoveredId(null)}
              />
            ))}
          </g>

          {/* White percentage labels inside each slice */}
          {slices
            .filter((s) => Number(s.percent ?? 0) > 0)
            .map((s) => (
              <text
                key={`pct-${s.id}`}
                x={s.labelX}
                y={s.labelY + 4}
                textAnchor="middle"
                className="fill-white text-[11px] font-semibold pointer-events-none"
              >
                {s.percent}%
              </text>
            ))}
        </svg>

        {/* Center Total Sales Callout */}
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
          <span className="text-[11px] font-medium text-[#6B7280]">
            {hoveredSlice ? hoveredSlice.label : "Total Sales"}
          </span>
          <span className="text-[17px] font-bold tracking-tight text-[#111827] tabular-nums mt-0.5">
            {totalSales === null
              ? "—"
              : formatDealerINR(hoveredSlice ? hoveredSlice.amount : totalSales)}
          </span>
        </div>
      </div>

      {/* Right-hand Legend */}
      <div className="w-full flex-1 space-y-3 min-w-0">
        {slices.map((s) => (
          <div
            key={s.id}
            onMouseEnter={() => setHoveredId(s.id)}
            onMouseLeave={() => setHoveredId(null)}
            className={`flex items-center justify-between gap-3 rounded-lg px-2 py-1 text-[13.5px] transition-colors cursor-pointer ${
              hoveredId === s.id ? "bg-[#F9FAFB]" : ""
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: s.color }}
              />
              <span className="text-[#111827] font-medium truncate">{s.label}</span>
            </div>
            <span className="font-bold text-[#111827] tabular-nums shrink-0">
              {s.percent}%
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function MobileMonthlyBarChart({ data }: { data: MonthlyBarDatum[] }) {
  const minVal = 240000;
  const maxVal = 340000;
  const span = maxVal - minVal;

  return (
    <div className="rounded-2xl border border-[#E5E7EB] bg-white p-3 shadow-[0_1px_3px_rgba(17,24,39,0.04)]">
      <div className="space-y-1">
        {data.map((row) => {
          const val = Number(row.value ?? 0);
          const widthPct =
            val <= 0
              ? 0
              : Math.max(8, ((Math.max(minVal, Math.min(maxVal, val)) - minVal) / span) * 100);
          return (
            <div key={row.month} className="flex items-center gap-2">
              <span className="w-[54px] shrink-0 text-[10px] font-medium text-[#374151] tabular-nums">
                {row.month}
              </span>
              <div className="flex-1 h-2 bg-transparent flex items-center">
                {widthPct > 0 && (
                  <div
                    className="h-2 rounded-r-full bg-[#F97316] transition-all duration-300"
                    style={{ width: `${widthPct}%` }}
                    title={`${row.month}: ${formatDealerINR(row.value)}`}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom X-axis ticks */}
      <div className="mt-2.5 pl-[54px] flex items-center justify-between text-[8.5px] font-medium text-[#6B7280] tabular-nums">
        {MOBILE_BAR_TICKS.map((tick) => (
          <span key={tick}>{tick.toLocaleString("en-IN")}</span>
        ))}
      </div>
    </div>
  );
}
