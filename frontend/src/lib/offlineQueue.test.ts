import { beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/api/client";
import {
  enqueueOfflineTransaction,
  getOfflineQueue,
  processOfflineQueue,
  removeOfflineTransaction,
  saveOfflineQueue,
} from "@/lib/offlineQueue";

vi.mock("@/api/client", () => ({
  default: {
    post: vi.fn(),
  },
}));

vi.mock("@/lib/queryClient", () => ({
  queryClient: {
    invalidateQueries: vi.fn(),
  },
}));

describe("offlineQueue", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: true,
    });
  });

  it("enqueues with idempotencyKey and pumpUuid, and removes cleanly", () => {
    localStorage.setItem("active_pump_uuid", "pump-A");
    localStorage.setItem(
      "user",
      JSON.stringify({ uuid: "user-1", pump_access: [{ uuid: "pump-A" }] })
    );

    const item = enqueueOfflineTransaction(
      "VOUCHER",
      "/v1/vouchers",
      { invoice_number: "INV-101", total_amount: 500 },
      "Diesel voucher ₹500"
    );

    expect(getOfflineQueue()).toHaveLength(1);
    expect(item.idempotencyKey).toBeTruthy();
    expect(item.pumpUuid).toBe("pump-A");
    expect(item.userUuid).toBe("user-1");

    // Duplicate enqueue with same idempotencyKey returns existing entry
    const dup = enqueueOfflineTransaction(
      "VOUCHER",
      "/v1/vouchers",
      { invoice_number: "INV-101", total_amount: 500 },
      "Diesel voucher ₹500",
      { idempotencyKey: item.idempotencyKey }
    );
    expect(dup.id).toBe(item.id);
    expect(getOfflineQueue()).toHaveLength(1);

    removeOfflineTransaction(item.id);
    expect(getOfflineQueue()).toHaveLength(0);
  });

  it("does not sync when browser is offline", async () => {
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: false,
    });
    enqueueOfflineTransaction("PAYMENT", "/v1/payments", { amount: 1000 }, "Payment");

    const result = await processOfflineQueue();

    expect(result).toEqual({ successCount: 0, failCount: 0 });
    expect(api.post).not.toHaveBeenCalled();
    expect(getOfflineQueue()).toHaveLength(1);
  });

  it("syncs with Idempotency-Key and pinned X-Pump-UUID even after switching pumps", async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ data: { id: 1 } } as never);
    saveOfflineQueue([]);
    localStorage.setItem(
      "user",
      JSON.stringify({
        uuid: "user-1",
        pump_access: [{ uuid: "pump-A" }, { uuid: "pump-B" }],
      })
    );
    localStorage.setItem("active_pump_uuid", "pump-A");

    const item = enqueueOfflineTransaction(
      "VOUCHER",
      "/v1/vouchers",
      { invoice_number: "INV-202" },
      "Queued voucher"
    );

    // User switches active pump to pump-B before reconnecting
    localStorage.setItem("active_pump_uuid", "pump-B");

    const result = await processOfflineQueue();

    expect(result).toEqual({ successCount: 1, failCount: 0 });
    expect(api.post).toHaveBeenCalledWith(
      "/v1/vouchers",
      { invoice_number: "INV-202" },
      {
        headers: {
          "Idempotency-Key": item.idempotencyKey,
          "X-Pump-UUID": "pump-A",
          "X-Offline-Queue-Sync": "true",
        },
      }
    );
    expect(getOfflineQueue()).toHaveLength(0);
  });

  it("preserves queued transactions on 401 token expiry instead of dropping them", async () => {
    vi.mocked(api.post).mockRejectedValueOnce({
      response: { status: 401, data: { detail: "Token expired" } },
    });
    saveOfflineQueue([]);
    enqueueOfflineTransaction("PAYMENT", "/v1/payments", { amount: 2500 }, "Ramesh ₹2500");

    const result = await processOfflineQueue();

    expect(result).toEqual({ successCount: 0, failCount: 1 });
    const q = getOfflineQueue();
    expect(q).toHaveLength(1);
    expect(q[0].status).toBe("paused_auth");
  });
});
