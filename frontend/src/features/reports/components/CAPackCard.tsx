import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, FileArchive, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import api from "@/api/client";
import { getTodayDateString } from "@/lib/utils";
import { BigButton } from "@/components/common/BigButton";
import { StatusBanner } from "@/components/common/StatusBanner";

interface PreflightIssue {
  code: string;
  severity: "BLOCKER" | "WARNING" | "INFO";
  title: string;
  detail: string;
  route: string;
}

interface PreflightResponse {
  month: string;
  from_date: string;
  to_date: string;
  ready_for_ca: boolean;
  pending_tally_count: number;
  issues: PreflightIssue[];
}

export default function CAPackCard() {
  const defaultMonth = getTodayDateString().slice(0, 7);
  const [month, setMonth] = useState(defaultMonth);
  const [downloading, setDownloading] = useState(false);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["ca-pack-preflight", month],
    queryFn: async () => {
      const res = await api.get<PreflightResponse>("/v1/reports/ca-pack/preflight", {
        params: { month },
      });
      return res.data;
    },
  });

  const handleDownloadPack = async () => {
    setDownloading(true);
    try {
      const res = await api.get("/v1/reports/ca-pack/download", {
        params: { month },
        responseType: "blob",
      });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `PumpLedger_CA_Pack_${month}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`CA Pack (${month}) download ho gaya!`);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "CA Pack download fail hua.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="rounded-[16px] border border-[#D1D5DB] bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#111827] flex items-center gap-2">
            <FileArchive size={20} className="text-[#C2410C]" />
            One-Tap CA Pack (Tally XML + GST / Aging CSV)
          </h2>
          <p className="text-xs text-[#4B5563] mt-0.5">
            Poore mahine ki Sales, Payments, Expenses, Contra XML, Debtor Aging aur P&amp;L ek ZIP mein download karein.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            aria-label="CA Pack Month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="min-h-[44px] rounded-[12px] border border-[#D1D5DB] bg-[#F5F6F8] px-3 text-sm font-bold text-[#111827]"
          />
          <BigButton
            variant="primary"
            size="md"
            loading={downloading}
            onClick={handleDownloadPack}
          >
            <FileArchive size={16} /> Download CA Pack (.zip)
          </BigButton>
        </div>
      </div>

      {isLoading ? (
        <p className="text-xs text-[#4B5563]">Pre-flight checks chal rahe hain...</p>
      ) : isError || !data ? (
        <div className="space-y-2">
          <StatusBanner
            tone="problem"
            title="CA Pack pre-flight check load nahi hua"
            description="Server se monthly readiness check nahi mila."
          />
          <BigButton variant="secondary" size="md" onClick={() => refetch()}>
            Dobara check karein
          </BigButton>
        </div>
      ) : data.issues.length === 0 ? (
        <StatusBanner
          tone="good"
          title="Sab theek hai — CA ko bhejne ke liye ready!"
          description={`Month ${data.month} (${data.from_date} se ${data.to_date}): koi pending slip ya khula hisaab nahi mila.`}
        />
      ) : (
        <div className="space-y-2.5">
          <p className="text-xs font-bold uppercase tracking-wider text-[#92400E] flex items-center gap-1.5">
            <ShieldAlert size={14} />
            Pehle yeh theek karein ({data.issues.length} items)
          </p>
          <div className="space-y-2">
            {data.issues.map((issue) => (
              <div
                key={issue.code}
                className={`rounded-[12px] border p-3 flex flex-wrap items-center justify-between gap-2 ${
                  issue.severity === "BLOCKER"
                    ? "border-[#B91C1C]/35 bg-[#FEE2E2]/55"
                    : issue.severity === "WARNING"
                      ? "border-[#92400E]/35 bg-[#FEF3C7]/60"
                      : "border-[#1D4ED8]/30 bg-[#DBEAFE]/55"
                }`}
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#111827] flex items-center gap-1.5">
                    <CheckCircle2 size={14} className="shrink-0 opacity-60" />
                    {issue.title}
                  </p>
                  <p className="text-xs text-[#4B5563] mt-0.5">{issue.detail}</p>
                </div>
                <Link
                  to={issue.route}
                  className="inline-flex items-center gap-1 rounded-[10px] border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-bold text-[#C2410C] hover:bg-[#FFF7ED]"
                >
                  Fix karein <ArrowRight size={13} />
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
