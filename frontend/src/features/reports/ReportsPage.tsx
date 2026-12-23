import { lazy, Suspense } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRightLeft,
  BookOpen,
  Calendar,
  ChevronRight,
  Clock,
  FileArchive,
  FileCode,
  FileText,
  TrendingUp,
  Users,
} from "lucide-react";

import LoadingState from "@/components/common/LoadingState";
import VoucherReportSection from "./components/VoucherReportSection";
import CustomerReportSection from "./components/CustomerReportSection";
import LedgerReportSection from "./components/LedgerReportSection";
import DailySalesSection from "./components/DailySalesSection";
import DebtorAgingSection from "./components/DebtorAgingSection";
import CashFlowSection from "./components/CashFlowSection";
import CAPackCard from "./components/CAPackCard";

const TallyExportPage = lazy(() => import("@/features/tally/TallyExportPage"));

type ReportKey =
  | "daily"
  | "vouchers"
  | "parties"
  | "ledger"
  | "aging"
  | "cashflow"
  | "tally"
  | "capack";

const REPORT_CARDS: {
  key: ReportKey;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}[] = [
  { key: "daily", title: "Daily Sales", subtitle: "Day-by-day fuel and amount totals", icon: Calendar },
  { key: "vouchers", title: "Slips Report", subtitle: "Filter and export slips", icon: FileText },
  { key: "parties", title: "Parties Summary", subtitle: "Credit party balances and contact info", icon: Users },
  { key: "ledger", title: "Party Ledger", subtitle: "Statement for one credit party", icon: BookOpen },
  { key: "aging", title: "Overdue Aging", subtitle: "Pending dues grouped by age", icon: Clock },
  { key: "cashflow", title: "Cash Flow", subtitle: "Money in vs money out", icon: ArrowRightLeft },
  { key: "tally", title: "Tally Export", subtitle: "Export XML for Tally Prime", icon: FileCode },
  { key: "capack", title: "CA Pack (.zip)", subtitle: "Monthly accountant bundle", icon: FileArchive },
];

export default function ReportsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const raw = searchParams.get("report") ?? searchParams.get("tab");

  // Backward compat for old ?tab=customers / ?tab=pnl
  const mapped: ReportKey | null =
    raw === "customers"
      ? "parties"
      : raw === "daily" ||
          raw === "vouchers" ||
          raw === "parties" ||
          raw === "ledger" ||
          raw === "aging" ||
          raw === "cashflow" ||
          raw === "tally" ||
          raw === "capack"
        ? raw
        : null;

  const selected = mapped ? REPORT_CARDS.find((c) => c.key === mapped) : null;

  if (selected) {
    return (
      <div className="space-y-4 pb-6">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSearchParams({}, { replace: true })}
            className="h-10 inline-flex items-center gap-1.5 rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm font-semibold text-[#111827] hover:bg-[#F5F6F8] cursor-pointer"
          >
            <ArrowLeft size={16} />
            Back
          </button>
          <h1 className="text-xl font-bold text-[#111827]">{selected.title}</h1>
        </div>

        <Suspense fallback={<LoadingState />}>
          {selected.key === "daily" && <DailySalesSection />}
          {selected.key === "vouchers" && <VoucherReportSection />}
          {selected.key === "parties" && <CustomerReportSection />}
          {selected.key === "ledger" && <LedgerReportSection />}
          {selected.key === "aging" && <DebtorAgingSection />}
          {selected.key === "cashflow" && <CashFlowSection />}
          {selected.key === "tally" && <TallyExportPage embedded />}
          {selected.key === "capack" && <CAPackCard />}
        </Suspense>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-6">
      <h1 className="text-2xl font-bold tracking-tight text-[#111827]">Reports</h1>

      {/* Profit & Loss lives in Money -> Profit (one thing, one place) */}
      <Link
        to="/dashboard/money?tab=profit"
        className="rounded-[14px] border border-[#D1D5DB] bg-white p-4 flex items-center justify-between gap-3 hover:bg-[#F9FAFB] transition"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-10 w-10 rounded-xl bg-[#FFF7ED] text-[#C2410C] flex items-center justify-center shrink-0">
            <TrendingUp size={20} />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#111827]">Profit &amp; Loss</p>
            <p className="text-xs text-[#4B5563]">Open inside Money → Profit</p>
          </div>
        </div>
        <ChevronRight size={18} className="text-[#4B5563] shrink-0" />
      </Link>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {REPORT_CARDS.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setSearchParams({ report: card.key }, { replace: true })}
              className="rounded-[14px] border border-[#D1D5DB] bg-white p-4 flex items-center justify-between gap-3 text-left hover:bg-[#F9FAFB] transition cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-10 w-10 rounded-xl bg-[#F5F6F8] text-[#111827] flex items-center justify-center shrink-0">
                  <Icon size={20} />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#111827]">{card.title}</p>
                  <p className="text-xs text-[#4B5563] truncate">{card.subtitle}</p>
                </div>
              </div>
              <ChevronRight size={18} className="text-[#4B5563] shrink-0" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
