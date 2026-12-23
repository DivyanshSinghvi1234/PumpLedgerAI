import { lazy, Suspense } from "react";
import { useSearchParams } from "react-router-dom";

import LoadingState from "@/components/common/LoadingState";
import { HubHeader } from "@/components/common/HubHeader";

const CloseDayWizardPage = lazy(() => import("@/features/day-closing/CloseDayWizardPage"));
const RegisterPage = lazy(() => import("@/features/income/RegisterPage"));

type ClosingTab = "close" | "register";

const TABS: { key: ClosingTab; label: string }[] = [
  { key: "close", label: "Close Day" },
  { key: "register", label: "Register Book" },
];

export default function DayClosingHubPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const activeTab: ClosingTab = rawTab === "register" ? "register" : "close";

  const setTab = (tab: ClosingTab) => {
    setSearchParams(tab === "close" ? {} : { tab }, { replace: true });
  };

  return (
    <div className="space-y-4">
      <HubHeader<ClosingTab>
        title="Today's Closing"
        tabs={TABS}
        activeTab={activeTab}
        onTabChange={setTab}
      />

      <Suspense fallback={<LoadingState />}>
        {activeTab === "close" ? <CloseDayWizardPage /> : <RegisterPage />}
      </Suspense>
    </div>
  );
}
