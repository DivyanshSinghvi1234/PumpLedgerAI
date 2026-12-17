import api from "@/api/client";
import { queryClient } from "@/lib/queryClient";
import { getCurrentUser } from "@/features/auth/services/authService";
import { getActivePumpUuid } from "@/features/auth/services/pump";

export type OfflineItemStatus =
  | "queued"
  | "paused_auth"
  | "paused_pump"
  | "failed_validation";

export interface QueuedTransaction {
  id: string;
  idempotencyKey: string;
  pumpUuid: string | null;
  userUuid: string | null;
  type: "VOUCHER" | "PAYMENT" | "METER_READING";
  endpoint: string;
  payload: unknown;
  timestamp: number;
  attempts: number;
  description: string;
  status?: OfflineItemStatus;
  lastError?: string;
}

const STORAGE_KEY = "pumpledger_offline_queue";

type QueueListener = (queue: QueuedTransaction[]) => void;
const listeners: Set<QueueListener> = new Set();

function notifyListeners(queue: QueuedTransaction[]) {
  listeners.forEach((listener) => listener(queue));
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

export function getOfflineQueue(): QueuedTransaction[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as QueuedTransaction[];
    // Backfill legacy items created before idempotencyKey existed
    return parsed.map((item) => ({
      ...item,
      idempotencyKey: item.idempotencyKey || item.id,
      pumpUuid: item.pumpUuid ?? null,
      userUuid: item.userUuid ?? null,
      status: item.status ?? "queued",
    }));
  } catch {
    return [];
  }
}

export function saveOfflineQueue(queue: QueuedTransaction[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
    notifyListeners(queue);
  } catch (e) {
    console.error("Failed to save offline queue", e);
  }
}

export function enqueueOfflineTransaction(
  type: QueuedTransaction["type"],
  endpoint: string,
  payload: unknown,
  description: string,
  options?: {
    idempotencyKey?: string;
    pumpUuid?: string | null;
    userUuid?: string | null;
  }
): QueuedTransaction {
  const queue = getOfflineQueue();
  const idempotencyKey = options?.idempotencyKey || generateIdempotencyKey();

  // Deduplicate if the same idempotencyKey is already queued
  const existing = queue.find((item) => item.idempotencyKey === idempotencyKey);
  if (existing) {
    return existing;
  }

  const currentUser = getCurrentUser();
  const newItem: QueuedTransaction = {
    id: `OFFLINE-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    idempotencyKey,
    pumpUuid:
      options?.pumpUuid !== undefined ? options.pumpUuid : getActivePumpUuid(),
    userUuid:
      options?.userUuid !== undefined
        ? options.userUuid
        : (currentUser?.uuid ?? null),
    type,
    endpoint,
    payload,
    timestamp: Date.now(),
    attempts: 0,
    description,
    status: "queued",
  };

  queue.push(newItem);
  saveOfflineQueue(queue);
  return newItem;
}

export function removeOfflineTransaction(id: string): void {
  const queue = getOfflineQueue();
  const filtered = queue.filter((item) => item.id !== id);
  saveOfflineQueue(filtered);
}

export function subscribeOfflineQueue(listener: QueueListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let isSyncing = false;

export async function processOfflineQueue(): Promise<{
  successCount: number;
  failCount: number;
}> {
  if (isSyncing || !navigator.onLine) {
    return { successCount: 0, failCount: 0 };
  }

  isSyncing = true;
  const queue = getOfflineQueue();
  if (queue.length === 0) {
    isSyncing = false;
    return { successCount: 0, failCount: 0 };
  }

  const currentUser = getCurrentUser();
  const currentUserUuid = currentUser?.uuid ?? null;
  const allowedPumpUuids = new Set(
    (currentUser?.pump_access ?? []).map((p) => p.uuid)
  );
  const currentActivePump = getActivePumpUuid();

  let successCount = 0;
  let failCount = 0;
  let authPaused = false;
  const remainingQueue: QueuedTransaction[] = [];

  for (const rawItem of queue) {
    const item = { ...rawItem };

    // If token expired earlier in this loop, preserve remaining items untouched.
    if (authPaused) {
      remainingQueue.push({
        ...item,
        status: "paused_auth",
        lastError: "Login session expired. Re-login to sync.",
      });
      continue;
    }

    // Never upload another user's queued entries under the current session.
    if (item.userUuid && currentUserUuid && item.userUuid !== currentUserUuid) {
      remainingQueue.push({
        ...item,
        status: "paused_auth",
        lastError: "Queued by another user. Sign in as that user to sync.",
      });
      continue;
    }

    // Guard pump switches: only send if pump is accessible to current user, and pin X-Pump-UUID to the item's pump.
    const targetPumpUuid = item.pumpUuid ?? currentActivePump;
    if (
      item.pumpUuid &&
      currentUser &&
      allowedPumpUuids.size > 0 &&
      !allowedPumpUuids.has(item.pumpUuid)
    ) {
      remainingQueue.push({
        ...item,
        status: "paused_pump",
        lastError: "Queued for another pump. Switch back to sync.",
      });
      failCount++;
      continue;
    }

    try {
      const headers: Record<string, string> = {
        "Idempotency-Key": item.idempotencyKey,
        "X-Offline-Queue-Sync": "true",
      };
      if (targetPumpUuid) {
        headers["X-Pump-UUID"] = targetPumpUuid;
      }

      await api.post(item.endpoint, item.payload, { headers });
      successCount++;
    } catch (err: unknown) {
      const status =
        typeof err === "object" &&
        err !== null &&
        "response" in err &&
        typeof (err as { response?: { status?: unknown } }).response?.status ===
          "number"
          ? (err as { response: { status: number } }).response.status
          : undefined;
      const detail =
        typeof err === "object" &&
        err !== null &&
        "response" in err &&
        typeof (err as { response?: { data?: { detail?: unknown } } }).response
          ?.data?.detail === "string"
          ? (err as { response: { data: { detail: string } } }).response.data
              .detail
          : undefined;

      // 401 (expired JWT) or 429 (rate limit): NEVER delete queued items — pause and notify UI.
      if (status === 401 || status === 429) {
        authPaused = true;
        remainingQueue.push({
          ...item,
          status: "paused_auth",
          lastError:
            status === 401
              ? "Login session expired. Re-login to sync."
              : "Server busy. Retrying shortly.",
        });
        failCount++;
      } else if (status === 403) {
        remainingQueue.push({
          ...item,
          status: "paused_pump",
          lastError: detail || "Pump or role permission changed.",
        });
        failCount++;
      } else if (status !== undefined && status >= 400 && status < 500) {
        // Permanent 4xx validation rejection: keep visible in queue marked failed_validation so nothing disappears silently.
        console.error(
          `Offline item ${item.id} rejected by server with ${status}`,
          err
        );
        remainingQueue.push({
          ...item,
          attempts: item.attempts + 1,
          status: "failed_validation",
          lastError: detail || `Server validation error (${status})`,
        });
        failCount++;
      } else {
        // Network or 5xx error: keep in queue for retry with same idempotencyKey.
        remainingQueue.push({
          ...item,
          attempts: item.attempts + 1,
          status: "queued",
          lastError: "Network unreachable",
        });
        failCount++;
      }
    }
  }

  saveOfflineQueue(remainingQueue);

  if (authPaused && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("pumpledger:auth-required"));
  }

  if (successCount > 0) {
    queryClient.invalidateQueries();
  }

  isSyncing = false;
  return { successCount, failCount };
}

// Automatically trigger sync when browser comes online
if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    void processOfflineQueue();
  });
}
