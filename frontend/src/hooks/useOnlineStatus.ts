import { useState, useEffect } from "react";
import { toast } from "sonner";
import {
  getOfflineQueue,
  saveOfflineQueue,
  subscribeOfflineQueue,
  processOfflineQueue,
  type QueuedTransaction,
} from "@/lib/offlineQueue";

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );

  const [queue, setQueue] = useState<QueuedTransaction[]>(getOfflineQueue);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      triggerSync();
    };

    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    const unsubscribe = subscribeOfflineQueue((updatedQueue) => {
      setQueue([...updatedQueue]);
    });

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      unsubscribe();
    };
  }, []);

  const triggerSync = async () => {
    setIsSyncing(true);
    try {
      const res = await processOfflineQueue();
      if (res.successCount > 0) {
        toast.success(`Synced ${res.successCount} queued item(s).`);
      } else if (res.failCount > 0) {
        toast.error(`Could not sync ${res.failCount} item(s). Backend may be offline or rejected the data.`);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const clearQueue = () => {
    saveOfflineQueue([]);
    toast.info("Cleared offline sync queue.");
  };

  const pausedAuthCount = queue.filter((q) => q.status === "paused_auth").length;
  const pausedPumpCount = queue.filter((q) => q.status === "paused_pump").length;
  const failedCount = queue.filter((q) => q.status === "failed_validation").length;

  return {
    isOnline,
    pendingCount: queue.length,
    pendingQueue: queue,
    pausedAuthCount,
    pausedPumpCount,
    failedCount,
    isSyncing,
    triggerSync,
    clearQueue,
  };
}
