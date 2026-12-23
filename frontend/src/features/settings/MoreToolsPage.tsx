import { lazy, Suspense, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ChevronRight,
  Database,
  Download,
  Globe,
  History,
  Smartphone,
  Tag,
  Users,
} from "lucide-react";

import api from "@/api/client";
import LoadingState from "@/components/common/LoadingState";
import { Button } from "@/components/ui/button";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import { usePumpUpiId } from "@/features/settings/hooks/usePumpUpiId";
import { toast } from "sonner";

const UserManagementPage = lazy(() => import("@/features/users/UserManagementPage"));
const AuditLogPage = lazy(() => import("@/features/audit/AuditLogPage"));
const PriceSchedulesTab = lazy(() => import("@/features/inventory/components/PriceSchedulesTab"));
const DispenserTab = lazy(() => import("@/features/inventory/components/DispenserTab"));

type SettingsSection = "users" | "prices" | "backup" | "audit" | "upi" | "language";

export default function MoreToolsPage() {
  const { hasRole } = useCurrentUser();
  const isAdmin = hasRole("ADMIN");
  const isAdminOrManager = hasRole("ADMIN", "MANAGER");
  const { upiId, isSaving: savingUpi, saveUpiId } = usePumpUpiId();
  const [upiDraft, setUpiDraft] = useState("");
  const [backupLoading, setBackupLoading] = useState(false);

  const [searchParams, setSearchParams] = useSearchParams();
  const rawSection = searchParams.get("section") ?? searchParams.get("tab");

  // Backward compat for old ?tab=staff / ?tab=tally
  if (rawSection === "staff") {
    return <Navigate to="/dashboard/staff" replace />;
  }
  if (rawSection === "tally") {
    return <Navigate to="/dashboard/reports?report=tally" replace />;
  }

  const activeSection: SettingsSection | null =
    rawSection === "users" && isAdmin
      ? "users"
      : rawSection === "prices" ||
          rawSection === "audit" ||
          rawSection === "upi" ||
          rawSection === "language"
        ? rawSection
        : rawSection === "backup" && isAdmin
          ? "backup"
          : null;

  const handleDownloadBackup = async () => {
    setBackupLoading(true);
    try {
      const resp = await api.get("/v1/settings/backup/download", { responseType: "blob" });
      const url = URL.createObjectURL(resp.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `pumpledger_backup_${new Date().toISOString().split("T")[0]}.db`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Database backup downloaded.");
    } catch {
      toast.error("Could not download database backup.");
    } finally {
      setBackupLoading(false);
    }
  };

  const cards: {
    key: SettingsSection;
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ size?: number; className?: string }>;
    adminOnly?: boolean;
  }[] = [
    { key: "users", title: "Pump and users", subtitle: "Accounts, roles & pump access", icon: Users, adminOnly: true },
    { key: "prices", title: "Prices and nozzles", subtitle: "Fuel rates, dispensers & nozzles", icon: Tag },
    { key: "backup", title: "Backup", subtitle: "Download database snapshot", icon: Database, adminOnly: true },
    { key: "audit", title: "Activity log", subtitle: "Read-only history of changes", icon: History },
    { key: "upi", title: "WhatsApp UPI ID", subtitle: upiId ? `Current: ${upiId}` : "Not set yet", icon: Smartphone },
    { key: "language", title: "Language", subtitle: "English", icon: Globe },
  ];

  const visibleCards = cards.filter((c) => !c.adminOnly || isAdmin);

  if (activeSection) {
    const meta = visibleCards.find((c) => c.key === activeSection);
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
          <h1 className="text-xl font-bold text-[#111827]">{meta?.title ?? "Settings"}</h1>
        </div>

        <Suspense fallback={<LoadingState />}>
          {activeSection === "users" && isAdmin && <UserManagementPage />}

          {activeSection === "prices" && (
            <div className="space-y-6">
              <PriceSchedulesTab isAdminOrManager={isAdminOrManager} />
              <DispenserTab isAdminOrManager={isAdminOrManager} />
            </div>
          )}

          {activeSection === "backup" && isAdmin && (
            <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-5 space-y-3 max-w-lg">
              <p className="text-sm text-[#4B5563]">
                Download a point-in-time snapshot of the pump database for safekeeping.
              </p>
              <Button
                type="button"
                disabled={backupLoading}
                onClick={handleDownloadBackup}
                className="h-11 rounded-[12px]"
              >
                <Download size={16} />
                {backupLoading ? "Preparing backup..." : "Download Backup"}
              </Button>
            </div>
          )}

          {activeSection === "audit" && <AuditLogPage />}

          {activeSection === "upi" && (
            <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-5 space-y-3 max-w-lg">
              <p className="text-sm text-[#4B5563]">
                Saved per pump on the server and included in WhatsApp payment reminders.
              </p>
              <input
                type="text"
                value={upiDraft || upiId}
                onChange={(e) => setUpiDraft(e.target.value)}
                placeholder="e.g. pump@hdfcbank"
                className="w-full min-h-[48px] rounded-[12px] border border-[#D1D5DB] bg-white px-3.5 text-base text-[#111827]"
              />
              <Button
                type="button"
                disabled={savingUpi}
                onClick={async () => {
                  try {
                    await saveUpiId(upiDraft || upiId);
                    setUpiDraft("");
                  } catch {
                    // toast shown by usePumpUpiId
                  }
                }}
                className="h-11 rounded-[12px]"
              >
                {savingUpi ? "Saving..." : "Save UPI ID"}
              </Button>
            </div>
          )}

          {activeSection === "language" && (
            <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-5 space-y-2 max-w-lg">
              <p className="text-sm font-semibold text-[#111827]">English</p>
              <p className="text-xs text-[#4B5563]">
                App language is locked to English across all screens.
              </p>
            </div>
          )}
        </Suspense>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-6">
      <h1 className="text-2xl font-bold tracking-tight text-[#111827]">Settings</h1>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {visibleCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setSearchParams({ section: card.key }, { replace: true })}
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
