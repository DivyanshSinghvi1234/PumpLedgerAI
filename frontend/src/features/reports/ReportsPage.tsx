import { useState } from "react";

import PageHeader from "@/components/common/PageHeader";
import { PageTabs } from "@/components/common/PageTabs";

import VoucherReportSection from "./components/VoucherReportSection";
import CustomerReportSection from "./components/CustomerReportSection";
import LedgerReportSection from "./components/LedgerReportSection";
import DailySalesSection from "./components/DailySalesSection";
import DebtorAgingSection from "./components/DebtorAgingSection";
import ProfitLossSection from "./components/ProfitLossSection";
import CashFlowSection from "./components/CashFlowSection";
import CAPackCard from "./components/CAPackCard";

type Tab = "vouchers" | "customers" | "ledger" | "daily" | "aging" | "pnl" | "cashflow" | "capack";

const TABS: { key: Tab; label: string }[] = [
  { key: "vouchers", label: "Vouchers" },
  { key: "customers", label: "Customers" },
  { key: "ledger", label: "Ledger" },
  { key: "daily", label: "Daily Sales" },
  { key: "aging", label: "Debtor Aging" },
  { key: "pnl", label: "Profit & Loss" },
  { key: "cashflow", label: "Cash Flow (In vs Out)" },
  { key: "capack", label: "CA Pack (.zip)" },
];

export default function ReportsPage() {
  const [tab, setTab] = useState<Tab>("vouchers");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        description="Voucher, customer, ledger and daily sales reports."
      />

      <PageTabs<Tab>
        variant="pill"
        tabs={TABS}
        activeTab={tab}
        onChange={setTab}
      />

      {tab === "vouchers" && <VoucherReportSection />}
      {tab === "customers" && <CustomerReportSection />}
      {tab === "ledger" && <LedgerReportSection />}
      {tab === "daily" && <DailySalesSection />}
      {tab === "aging" && <DebtorAgingSection />}
      {tab === "pnl" && <ProfitLossSection />}
      {tab === "cashflow" && <CashFlowSection />}
      {tab === "capack" && <CAPackCard />}
    </div>
  );
}
