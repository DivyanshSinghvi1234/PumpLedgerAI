import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, MessageCircle, QrCode, Copy, CheckCircle2, Sparkles, Truck, Plus, History } from "lucide-react";
import { toast } from "sonner";
import api from "@/api/client";
import voucherService from "@/features/vouchers/services/voucherService";
import vehicleService from "@/features/vehicles/services/vehicleService";
import ReceivePaymentDialog from "@/features/payments/components/ReceivePaymentDialog";
import VehicleDialog from "@/features/vehicles/components/VehicleDialog";
import DeleteVehicleDialog from "@/features/vehicles/components/DeleteVehicleDialog";
import VehicleActions from "@/features/vehicles/components/VehicleActions";
import { useDeleteVehicle } from "@/features/vehicles/hooks/useDeleteVehicle";
import type { Vehicle } from "@/features/vehicles/types/vehicle";

import LoadingState from "@/components/common/LoadingState";
import EmptyState from "@/components/common/EmptyState";
import { ResponsiveSheet } from "@/components/common/ResponsiveSheet";
import { Button } from "@/components/ui/button";
import { formatCurrency, getTodayDateString } from "@/lib/utils";
import { getWhatsAppShareUrl } from "@/lib/whatsapp";

import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import { usePumpUpiId } from "@/features/settings/hooks/usePumpUpiId";

import LedgerSummary from "./components/LedgerSummary";
import LedgerTable from "./components/LedgerTable";
import AdjustmentDialog from "./components/AdjustmentDialog";
import ReconciliationDialog from "./components/ReconciliationDialog";
import ledgerService from "./services/ledgerService";
import type { LedgerEntry } from "./types/ledger";
import { useCustomerLedger } from "./hooks/useCustomerLedger";
import AuditTimelineDialog from "@/components/common/AuditTimelineDialog";

export default function CustomerLedgerPage() {
  const { customerUuid = "" } = useParams();

  const { hasRole, activePump } = useCurrentUser();
  const canManage = hasRole("ADMIN", "MANAGER");

  const [page, setPage] = useState(1);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingAdjustment, setEditingAdjustment] = useState<LedgerEntry | null>(null);
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [upiOpen, setUpiOpen] = useState(false);
  const { upiId, isSaving: savingUpi, saveUpiId } = usePumpUpiId();
  const [upiDraft, setUpiDraft] = useState("");
  const [selectedVoucherUuids, setSelectedVoucherUuids] = useState<string[]>([]);
  const [payDialogOpen, setPayDialogOpen] = useState(false);
  const [isSettlingBatch, setIsSettlingBatch] = useState(false);
  const [vehiclesSheetOpen, setVehiclesSheetOpen] = useState(false);
  const [vehicleDialogOpen, setVehicleDialogOpen] = useState(false);
  const [deleteVehicleOpen, setDeleteVehicleOpen] = useState(false);
  const [selectedVehicle, setSelectedVehicle] = useState<Vehicle>();
  const deleteVehicleMutation = useDeleteVehicle();
  const queryClient = useQueryClient();

  const { data: customerVehiclesData } = useQuery({
    queryKey: ["vehicles", "customer", customerUuid],
    queryFn: () =>
      vehicleService.getVehicles({
        page: 1,
        page_size: 100,
      }),
    enabled: Boolean(customerUuid),
  });
  const partyVehicles = (customerVehiclesData?.items ?? []).filter(
    (v) => v.customer_uuid === customerUuid
  );

  const { data: unpaidVouchersData } = useQuery({
    queryKey: ["customer-unpaid-vouchers", customerUuid],
    queryFn: () =>
      voucherService.getVouchers({
        customer_uuid: customerUuid,
        payment_status: "UNPAID",
        page_size: 50,
      }),
    enabled: Boolean(customerUuid),
  });

  const unpaidVouchers = (unpaidVouchersData?.items ?? []).filter(
    (v) => Number(v.balance_due ?? 0) > 0 && v.customer_uuid === customerUuid
  );
  const selectedTotal = unpaidVouchers
    .filter((v) => selectedVoucherUuids.includes(v.uuid))
    .reduce((sum, v) => sum + Number(v.balance_due ?? v.total_amount ?? 0), 0);

  const handleZeroOutRoundOff = async () => {
    if (!data) return;
    const bal = Number(data.closing_balance);
    if (bal <= 0 || bal > 10) return;
    try {
      await api.post(`/v1/customers/${customerUuid}/ledger/adjustments`, {
        entry_type: "CREDIT_ADJUSTMENT",
        amount: bal,
        entry_date: getTodayDateString(),
        remarks: "Round-off / small paisa write-off",
      });
      toast.success(`Written off ₹${bal.toFixed(2)} round-off.`);
      queryClient.invalidateQueries({ queryKey: ["customerLedger", customerUuid] });
      queryClient.invalidateQueries({ queryKey: ["customers"] });
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to write off round-off.");
    }
  };

  const handlePaySelectedBills = async () => {
    if (selectedVoucherUuids.length === 0) return;
    setIsSettlingBatch(true);
    try {
      for (const vUuid of selectedVoucherUuids) {
        const v = unpaidVouchers.find((x) => x.uuid === vUuid);
        if (!v) continue;
        await api.post(`/v1/vouchers/${vUuid}/settle`, {
          amount: Number(v.balance_due ?? v.total_amount),
          payment_mode: "CASH",
          payment_date: new Date().toISOString().split("T")[0],
          remarks: `Selected bill settlement #${v.invoice_number}`,
        });
      }
      toast.success(`Settled ${selectedVoucherUuids.length} selected bill(s)!`);
      setSelectedVoucherUuids([]);
      queryClient.invalidateQueries({ queryKey: ["customer-unpaid-vouchers", customerUuid] });
      queryClient.invalidateQueries({ queryKey: ["customerLedger", customerUuid] });
      queryClient.invalidateQueries({ queryKey: ["customers"] });
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to settle selected bills.");
    } finally {
      setIsSettlingBatch(false);
    }
  };

  const openStatementWithPreset = (preset: "this_month" | "last_month" | "last_7" | "unpaid") => {
    const now = new Date();
    const fmt = (d: Date) => d.toISOString().split("T")[0];
    let params = "";
    if (preset === "this_month") {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      params = `?from=${fmt(start)}&to=${fmt(now)}`;
    } else if (preset === "last_month") {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const end = new Date(now.getFullYear(), now.getMonth(), 0);
      params = `?from=${fmt(start)}&to=${fmt(end)}`;
    } else if (preset === "last_7") {
      const start = new Date(now);
      start.setDate(now.getDate() - 7);
      params = `?from=${fmt(start)}&to=${fmt(now)}`;
    } else {
      params = "?unpaid=1";
    }
    window.open(`/statement/${customerUuid}${params}`, "_blank");
  };

  const {
    data,
    isLoading,
    isError,
  } = useCustomerLedger(customerUuid, {
    page,
    page_size: 20,
  });

  if (isLoading) {
    return <LoadingState />;
  }

  if (isError || !data) {
    return (
      <EmptyState message="Unable to load ledger." />
    );
  }

  return (
    <div className="space-y-4 pb-6">
      {/* Compact boxless header */}
      <header className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              to="/dashboard/customers"
              aria-label="Back to Customers"
              className="h-10 w-10 shrink-0 inline-flex items-center justify-center rounded-[10px] border border-[#D1D5DB] bg-white text-[#111827] hover:bg-[#F5F6F8]"
            >
              <ArrowLeft size={18} />
            </Link>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#111827] truncate">
              {data.customer_name}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setVehiclesSheetOpen(true)}
              className="h-10 rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-sm font-semibold text-[#111827] hover:bg-[#F5F6F8] cursor-pointer inline-flex items-center gap-1.5"
            >
              <Truck size={15} />
              Vehicles{partyVehicles.length > 0 ? ` (${partyVehicles.length})` : ""}
            </button>

            <button
              type="button"
              onClick={() => setAuditOpen(true)}
              className="h-10 rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm font-medium text-[#111827] hover:bg-[#F5F6F8] cursor-pointer inline-flex items-center gap-1.5"
              title="View change history timeline"
            >
              <History size={15} />
              <span className="hidden sm:inline">History</span>
            </button>

            <button
              type="button"
              onClick={() => window.open(`/statement/${customerUuid}`, "_blank")}
              className="h-10 rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm font-medium text-[#111827] hover:bg-[#F5F6F8] cursor-pointer"
            >
              Statement
            </button>

            <button
              type="button"
              onClick={() => {
                const message = `Dear ${data.customer_name}, your account balance at ${activePump?.name || "Fuel Station"} is ${formatCurrency(data.closing_balance)}. Statement link: ${window.location.origin}/statement/${customerUuid}`;
                window.open(getWhatsAppShareUrl((data as any).mobile, message), "_blank");
              }}
              aria-label="Send WhatsApp Reminder"
              className="h-10 rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm font-medium text-[#111827] hover:bg-[#F5F6F8] cursor-pointer inline-flex items-center gap-1.5"
            >
              <MessageCircle size={15} />
              <span className="hidden sm:inline">WhatsApp</span>
            </button>

            {canManage && Number(data.closing_balance) > 0 && (
              <button
                type="button"
                onClick={() => setPayDialogOpen(true)}
                className="h-10 rounded-[10px] bg-[#15803D] text-white hover:bg-[#166534] px-3.5 cursor-pointer inline-flex items-center gap-1.5 text-sm font-semibold"
              >
                <CheckCircle2 size={15} />
                Settle ({formatCurrency(data.closing_balance)})
              </button>
            )}

            {canManage && (
              <Button
                type="button"
                onClick={() => setDialogOpen(true)}
                className="h-10 rounded-[10px] px-3.5 font-semibold"
              >
                + Item / Adjustment
              </Button>
            )}
          </div>
        </div>

        {/* Secondary actions row */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(["this_month", "last_month", "last_7", "unpaid"] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => openStatementWithPreset(p)}
              className="h-8 rounded-lg border border-[#D1D5DB] bg-white px-2.5 font-medium text-[#4B5563] hover:text-[#111827] cursor-pointer"
            >
              {p === "this_month"
                ? "This month"
                : p === "last_month"
                  ? "Last month"
                  : p === "last_7"
                    ? "7 days"
                    : "Unpaid"}
            </button>
          ))}
          {Number(data.closing_balance) > 0 && (
            <button
              type="button"
              onClick={() => setUpiOpen((v) => !v)}
              className="h-8 rounded-lg border border-[#D1D5DB] bg-white px-2.5 font-medium text-[#111827] inline-flex items-center gap-1 cursor-pointer"
            >
              <QrCode size={13} />
              UPI link
            </button>
          )}
          {canManage && (
            <button
              type="button"
              onClick={() => setReconcileOpen(true)}
              className="h-8 rounded-lg border border-[#D1D5DB] bg-white px-2.5 font-medium text-[#111827] cursor-pointer"
            >
              Reconcile
            </button>
          )}
          {canManage && Number(data.closing_balance) > 0 && Number(data.closing_balance) <= 5 && (
            <button
              type="button"
              onClick={handleZeroOutRoundOff}
              className="h-8 rounded-lg border border-[#D1D5DB] bg-white px-2.5 font-medium text-[#111827] inline-flex items-center gap-1 cursor-pointer"
            >
              <Sparkles size={13} />
              Write off ({formatCurrency(data.closing_balance)})
            </button>
          )}
        </div>
      </header>

      {upiOpen && Number(data.closing_balance) > 0 && (
        <div className="rounded-xl border border-[#D1D5DB] bg-white p-4 flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1 flex-1 min-w-[220px]">
            <label className="block text-xs font-semibold text-[#4B5563]">
              Station UPI ID (saved per pump on server)
            </label>
            <div className="flex items-center gap-2">
              <input
                placeholder="e.g. pump@hdfcbank"
                value={upiDraft || upiId}
                onChange={(e) => setUpiDraft(e.target.value)}
                className="w-full max-w-xs min-h-[40px] rounded-md border border-[#D1D5DB] bg-white px-3 py-1.5 text-sm text-[#111827]"
              />
              <button
                type="button"
                disabled={savingUpi}
                onClick={async () => {
                  try {
                    await saveUpiId(upiDraft || upiId);
                    setUpiDraft("");
                  } catch {
                    // error toast already displayed by usePumpUpiId
                  }
                }}
                className="min-h-[40px] rounded-md border border-[#D1D5DB] bg-white px-3 text-xs font-semibold text-[#111827] hover:bg-[#F5F6F8] cursor-pointer disabled:opacity-50"
              >
                {savingUpi ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
          {upiId.trim() && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const upiLink = `upi://pay?pa=${encodeURIComponent(upiId.trim())}&pn=${encodeURIComponent(activePump?.name || "Fuel Station")}&am=${Number(data.closing_balance).toFixed(2)}&cu=INR`;
                  navigator.clipboard.writeText(upiLink);
                  toast.success("UPI payment link copied!");
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
              >
                <Copy size={13} />
                Copy UPI Link ({formatCurrency(data.closing_balance)})
              </button>
              <button
                type="button"
                onClick={() => {
                  const upiLink = `upi://pay?pa=${encodeURIComponent(upiId.trim())}&pn=${encodeURIComponent(activePump?.name || "Fuel Station")}&am=${Number(data.closing_balance).toFixed(2)}&cu=INR`;
                  const msg = `Dear ${data.customer_name}, please pay ${formatCurrency(data.closing_balance)} via UPI: ${upiLink} | Statement: ${window.location.origin}/statement/${customerUuid}`;
                  window.open(getWhatsAppShareUrl((data as any).mobile, msg), "_blank");
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
              >
                <MessageCircle size={13} />
                Send via WhatsApp
              </button>
            </div>
          )}
        </div>
      )}

      <LedgerSummary
        customerName={data.customer_name}
        openingBalance={data.opening_balance}
        closingBalance={data.closing_balance}
      />

      {/* Select & Pay Specific Unpaid Bills */}
      {canManage && unpaidVouchers.length > 0 && (
        <div className="rounded-xl border border-hairline bg-surface-1 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-ink">
                Select &amp; Pay Specific Bills ({unpaidVouchers.length} Unpaid)
              </h3>
              <p className="text-[11px] text-ink-muted">
                Tick specific invoices to settle them together instead of strict FIFO.
              </p>
            </div>
            {selectedVoucherUuids.length > 0 && (
              <button
                type="button"
                disabled={isSettlingBatch}
                onClick={handlePaySelectedBills}
                className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
              >
                {isSettlingBatch
                  ? "Settling..."
                  : `Pay Selected (${selectedVoucherUuids.length} · ${formatCurrency(selectedTotal)})`}
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto">
            {unpaidVouchers.map((v) => {
              const checked = selectedVoucherUuids.includes(v.uuid);
              return (
                <label
                  key={v.uuid}
                  className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs cursor-pointer transition ${
                    checked ? "border-emerald-500 bg-emerald-500/10" : "border-hairline bg-surface-2"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedVoucherUuids((prev) =>
                          prev.includes(v.uuid) ? prev.filter((id) => id !== v.uuid) : [...prev, v.uuid]
                        )
                      }
                    />
                    <div>
                      <div className="font-mono font-semibold text-ink">#{v.invoice_number}</div>
                      <div className="text-[10px] text-ink-muted">{v.invoice_date}</div>
                    </div>
                  </div>
                  <span className="font-mono font-bold text-rose-500">
                    {formatCurrency(v.balance_due ?? v.total_amount)}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      <LedgerTable
        entries={data.items}
        canManage={canManage}
        onEditAdjustment={(entry) => {
          setEditingAdjustment(entry);
          setDialogOpen(true);
        }}
        onDeleteAdjustment={async (entry) => {
          if (!window.confirm(`Delete this ${entry.entry_type.replace("_", " ")} (₹${Math.abs(entry.amount)})?`)) return;
          try {
            await ledgerService.deleteAdjustment(customerUuid, entry.uuid);
            toast.success("Adjustment deleted");
            queryClient.invalidateQueries({ queryKey: ["customerLedger", customerUuid] });
            queryClient.invalidateQueries({ queryKey: ["customers"] });
            queryClient.invalidateQueries({ queryKey: ["registerLedgerAdjustments"] });
          } catch (err: any) {
            toast.error(err?.response?.data?.detail || "Could not delete adjustment");
          }
        }}
      />

      <div className="flex items-center justify-end gap-2">
        <button
          disabled={page <= 1}
          onClick={() => setPage((p) => p - 1)}
          className="rounded border px-3 py-2 disabled:opacity-50"
        >
          Previous
        </button>

        <span>
          Page {page} of{" "}
          {data.pagination.total_pages}
        </span>

        <button
          disabled={
            page >= data.pagination.total_pages
          }
          onClick={() => setPage((p) => p + 1)}
          className="rounded border px-3 py-2 disabled:opacity-50"
        >
          Next
        </button>
      </div>

      {canManage && (
        <>
          <AdjustmentDialog
            open={dialogOpen}
            customerUuid={customerUuid}
            editEntry={editingAdjustment}
            onOpenChange={(o) => {
              setDialogOpen(o);
              if (!o) setEditingAdjustment(null);
            }}
          />
          <ReconciliationDialog
            open={reconcileOpen}
            customerUuid={customerUuid}
            customerName={data.customer_name}
            onOpenChange={setReconcileOpen}
          />
          <ReceivePaymentDialog
            open={payDialogOpen}
            onOpenChange={setPayDialogOpen}
            customerOptions={[{ label: data.customer_name, value: customerUuid }]}
            defaultValues={{
              customer_uuid: customerUuid,
              customer_name: data.customer_name,
              amount: Number(data.closing_balance) > 0 ? Number(data.closing_balance) : undefined,
            }}
          />
        </>
      )}

      <AuditTimelineDialog
        open={auditOpen}
        onOpenChange={setAuditOpen}
        title={`Audit History — ${data.customer_name}`}
        targetTable="customers"
        targetId={customerUuid}
      />

      {/* Party Vehicles Sheet (Add / Edit / Delete moved from Credit tab bar) */}
      <ResponsiveSheet
        open={vehiclesSheetOpen}
        onOpenChange={setVehiclesSheetOpen}
        title={`Vehicles — ${data.customer_name}`}
      >
        <div className="space-y-4">
          {canManage && (
            <Button
              type="button"
              onClick={() => {
                setSelectedVehicle(undefined);
                setVehicleDialogOpen(true);
              }}
              className="w-full h-11 rounded-[12px] font-semibold"
            >
              <Plus size={16} />
              Add Vehicle
            </Button>
          )}

          {partyVehicles.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#4B5563]">
              No vehicles added for this party yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {partyVehicles.map((v) => (
                <div
                  key={v.uuid}
                  className="rounded-[12px] border border-[#D1D5DB] bg-white p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#111827] truncate tabular-nums">
                      {v.vehicle_number}
                    </p>
                    <p className="text-xs text-[#4B5563]">
                      {v.vehicle_type ?? "Vehicle"}
                    </p>
                  </div>
                  {canManage && (
                    <VehicleActions
                      onViewLedger={() =>
                        window.open(`/dashboard/vehicles/${v.uuid}/ledger`, "_self")
                      }
                      onEdit={() => {
                        setSelectedVehicle(v);
                        setVehicleDialogOpen(true);
                      }}
                      onDelete={() => {
                        setSelectedVehicle(v);
                        setDeleteVehicleOpen(true);
                      }}
                    />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </ResponsiveSheet>

      {canManage && (
        <>
          <VehicleDialog
            open={vehicleDialogOpen}
            onOpenChange={(open) => {
              setVehicleDialogOpen(open);
              if (!open) {
                queryClient.invalidateQueries({ queryKey: ["vehicles", "customer", customerUuid] });
                queryClient.invalidateQueries({ queryKey: ["vehicles-for-party-search"] });
              }
            }}
            vehicle={selectedVehicle}
            defaultCustomer={{ uuid: customerUuid, name: data.customer_name }}
            customerOptions={[{ label: data.customer_name, value: customerUuid }]}
          />
          <DeleteVehicleDialog
            open={deleteVehicleOpen}
            onOpenChange={setDeleteVehicleOpen}
            loading={deleteVehicleMutation.isPending}
            vehicle={selectedVehicle}
            onConfirm={async () => {
              if (!selectedVehicle) return;
              await deleteVehicleMutation.mutateAsync(selectedVehicle.uuid);
              setDeleteVehicleOpen(false);
              setSelectedVehicle(undefined);
              queryClient.invalidateQueries({ queryKey: ["vehicles", "customer", customerUuid] });
              queryClient.invalidateQueries({ queryKey: ["vehicles-for-party-search"] });
            }}
          />
        </>
      )}
    </div>
  );
}


