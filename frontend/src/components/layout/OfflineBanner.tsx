import { useState, useEffect } from "react";
import { WifiOff, RefreshCw, CheckCircle2, AlertTriangle } from "lucide-react";
import { Link } from "react-router-dom";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

export default function OfflineBanner() {
  const {
    isOnline,
    pendingCount,
    pausedAuthCount,
    pausedPumpCount,
    failedCount,
    isSyncing,
    triggerSync,
    clearQueue,
  } = useOnlineStatus();
  const [justSyncedCount, setJustSyncedCount] = useState(0);

  useEffect(() => {
    if (pendingCount > 0) return;
    const prev = Number(sessionStorage.getItem("pl_last_pending") || "0");
    if (prev > 0 && isOnline) {
      setJustSyncedCount(prev);
      const timer = setTimeout(() => setJustSyncedCount(0), 5000);
      sessionStorage.setItem("pl_last_pending", "0");
      return () => clearTimeout(timer);
    }
  }, [pendingCount, isOnline]);

  useEffect(() => {
    if (pendingCount > 0) {
      sessionStorage.setItem("pl_last_pending", String(pendingCount));
    }
  }, [pendingCount]);

  if (isOnline && pendingCount === 0 && justSyncedCount === 0) {
    return null;
  }

  if (justSyncedCount > 0 && isOnline && pendingCount === 0) {
    return (
      <div
        role="status"
        className="px-4 py-2 text-xs font-semibold flex items-center gap-2 bg-[#DCFCE7] text-[#15803D] border-b border-[#15803D]/25"
      >
        <CheckCircle2 size={16} />
        <span>✓ Synced to server ({justSyncedCount} {justSyncedCount === 1 ? "entry" : "entries"})</span>
      </div>
    );
  }

  const hasIssues = pausedAuthCount > 0 || pausedPumpCount > 0 || failedCount > 0;

  return (
    <div
      className={`px-3 sm:px-4 py-2 text-xs font-semibold flex flex-wrap items-center justify-between gap-2 transition-all duration-300 ${
        hasIssues
          ? "bg-[#FEF3C7] text-[#92400E] border-b border-[#92400E]/30"
          : !isOnline
            ? "bg-[#FEF3C7] text-[#92400E] border-b border-[#92400E]/30"
            : "bg-[#DCFCE7] text-[#15803D] border-b border-[#15803D]/25"
      }`}
    >
      <div className="flex items-center gap-2 flex-wrap">
        {!isOnline ? (
          <>
            <WifiOff size={16} className="shrink-0" />
            <span>
              <strong>Saved on device</strong> — Offline. {pendingCount} pending {pendingCount === 1 ? "entry" : "entries"} waiting to sync.
            </span>
          </>
        ) : pausedAuthCount > 0 ? (
          <>
            <AlertTriangle size={16} className="shrink-0" />
            <span>
              ⚠ Saved on device ({pendingCount}). Please log in again to sync.
            </span>
            <Link to="/login" className="underline font-bold">
              Login
            </Link>
          </>
        ) : hasIssues ? (
          <>
            <AlertTriangle size={16} className="shrink-0" />
            <span>
              ⚠ Saved on device: {pendingCount} entries ({pausedPumpCount} pump switched / {failedCount} failed).
            </span>
          </>
        ) : (
          <>
            <CheckCircle2 size={16} className="shrink-0" />
            <span>
              ✓ Back online. {pendingCount} saved {pendingCount === 1 ? "entry" : "entries"} ready to sync.
            </span>
          </>
        )}
      </div>

      {pendingCount > 0 && isOnline && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={triggerSync}
            disabled={isSyncing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#C2410C] text-white hover:bg-[#9A3412] transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={12} className={isSyncing ? "animate-spin" : ""} />
            {isSyncing ? "Syncing..." : "Sync to Server"}
          </button>
          {failedCount > 0 && (
            <button
              type="button"
              onClick={clearQueue}
              disabled={isSyncing}
              className="px-2.5 py-1.5 rounded-lg border border-[#D1D5DB] bg-white text-[#111827] hover:bg-[#F5F6F8] transition cursor-pointer disabled:opacity-50"
            >
              Clear
            </button>
          )}
        </div>
      )}
    </div>
  );
}
