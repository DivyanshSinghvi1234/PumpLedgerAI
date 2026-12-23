import { formatCurrency } from "@/lib/utils";

interface Props {
  customerName: string;
  openingBalance: number;
  closingBalance: number;
}

function renderBalance(val: number) {
  const num = Number(val ?? 0);
  if (num < 0) return `Advance ${formatCurrency(Math.abs(num))}`;
  return formatCurrency(num);
}

export default function LedgerSummary({
  customerName,
  openingBalance,
  closingBalance,
}: Props) {
  return (
    <div className="grid grid-cols-3 divide-x divide-[#E2E0DA] py-1">
      <div className="pr-3 min-w-0">
        <p className="text-xs font-medium text-[#4B5563] truncate">Customer</p>
        <p className="mt-0.5 text-sm sm:text-lg font-bold text-[#111827] truncate">
          {customerName}
        </p>
      </div>

      <div className="px-3 min-w-0">
        <p className="text-xs font-medium text-[#4B5563] truncate">
          Opening (page)
        </p>
        <p className="mt-0.5 text-sm sm:text-lg font-bold text-[#111827] tabular-nums truncate">
          {renderBalance(openingBalance)}
        </p>
      </div>

      <div className="pl-3 min-w-0">
        <p className="text-xs font-medium text-[#4B5563] truncate">
          Closing balance
        </p>
        <p className="mt-0.5 text-sm sm:text-lg font-bold text-[#111827] tabular-nums truncate">
          {renderBalance(closingBalance)}
        </p>
      </div>
    </div>
  );
}
