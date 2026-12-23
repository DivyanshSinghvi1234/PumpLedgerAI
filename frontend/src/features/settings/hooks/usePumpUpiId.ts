import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import settingService from "@/features/settings/services/settingService";

const LEGACY_UPI_STORAGE_KEY = "pump_upi_id";

/**
 * Per-pump Station UPI ID backed by GET/POST /api/v1/settings/pump_upi_id.
 * Performs a one-time migration of any legacy localStorage value to the server,
 * removes it from localStorage, and never reads localStorage again.
 */
export function usePumpUpiId() {
  const queryClient = useQueryClient();
  const { activePump, hasRole } = useCurrentUser();
  const canManage = hasRole("ADMIN", "MANAGER");
  const pumpUuid = activePump?.uuid ?? "default";
  const migratedForRef = useRef<string | null>(null);

  const query = useQuery({
    queryKey: ["setting", "pump_upi_id", pumpUuid],
    queryFn: async () => {
      const value = await settingService.getSetting<string>("pump_upi_id");
      return typeof value === "string" ? value.trim() : "";
    },
    enabled: Boolean(activePump?.uuid) && canManage,
  });

  const saveMutation = useMutation({
    mutationFn: async (nextUpiId: string) => {
      const trimmed = nextUpiId.trim();
      const saved = await settingService.saveSetting<string>("pump_upi_id", trimmed);
      return typeof saved === "string" ? saved.trim() : trimmed;
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(["setting", "pump_upi_id", pumpUuid], saved);
      try {
        localStorage.removeItem(LEGACY_UPI_STORAGE_KEY);
      } catch {
        // ignore storage errors
      }
      toast.success("Station UPI ID saved to server.");
    },
    onError: (err: any) => {
      const detail = err?.response?.data?.detail;
      toast.error(
        typeof detail === "string"
          ? `Could not save UPI ID: ${detail}`
          : "Could not save Station UPI ID to server. Please try again."
      );
    },
  });

  // One-time migration from legacy localStorage -> /settings/pump_upi_id
  useEffect(() => {
    if (!canManage || !activePump?.uuid || !query.isSuccess) return;
    if (migratedForRef.current === pumpUuid) return;
    migratedForRef.current = pumpUuid;

    let legacyVal = "";
    try {
      legacyVal = (localStorage.getItem(LEGACY_UPI_STORAGE_KEY) || "").trim();
    } catch {
      return;
    }

    if (!legacyVal) return;

    if (query.data) {
      // Server already has a value — drop stale legacy copy
      try {
        localStorage.removeItem(LEGACY_UPI_STORAGE_KEY);
      } catch {
        // ignore
      }
      return;
    }

    // Migrate legacy value once to server, then remove localStorage entry
    settingService
      .saveSetting<string>("pump_upi_id", legacyVal)
      .then((saved) => {
        queryClient.setQueryData(
          ["setting", "pump_upi_id", pumpUuid],
          typeof saved === "string" ? saved.trim() : legacyVal
        );
        try {
          localStorage.removeItem(LEGACY_UPI_STORAGE_KEY);
        } catch {
          // ignore
        }
        toast.info("Migrated Station UPI ID from this device to server.");
      })
      .catch(() => {
        toast.error(
          "Could not migrate saved UPI ID to server. Please re-save it in Credit settings."
        );
      });
  }, [canManage, activePump?.uuid, pumpUuid, query.isSuccess, query.data, queryClient]);

  return {
    upiId: query.data ?? "",
    isLoading: query.isLoading,
    isError: query.isError,
    isSaving: saveMutation.isPending,
    saveUpiId: (val: string) => saveMutation.mutateAsync(val),
  };
}
