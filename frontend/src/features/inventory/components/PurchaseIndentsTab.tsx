import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Truck, Plus, CheckCircle, Clock, AlertCircle, Trash2 } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import BankAccountSelect from "@/components/common/BankAccountSelect";
import UpiAccountSelect from "@/components/common/UpiAccountSelect";
import { getTodayDateString } from "@/lib/utils";
import inventoryService from "../services/inventoryService";
import type {
  PurchaseIndent,
  PurchaseIndentCreate,
  PurchaseIndentStatusUpdate,
  OMCCompany,
  FuelType,
} from "../types";


export default function PurchaseIndentsTab({ isAdminOrManager }: { isAdminOrManager: boolean }) {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const todayStr = getTodayDateString();

  // Modal States
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [dispatchDialogOpen, setDispatchDialogOpen] = useState(false);
  const [deliverDialogOpen, setDeliverDialogOpen] = useState(false);
  const [selectedIndent, setSelectedIndent] = useState<PurchaseIndent | null>(null);

  // Form Fields - Create (type liters for any/all of Diesel, Petrol, Speed + one combined cost)
  const [omcCompany, setOmcCompany] = useState<OMCCompany>("BPCL");
  const [terminalName, setTerminalName] = useState("Kota Depot");
  const [fuelQty, setFuelQty] = useState<Record<"DIESEL" | "PETROL" | "SPEED", string>>({
    DIESEL: "",
    PETROL: "",
    SPEED: "",
  });
  const [totalPurchaseCost, setTotalPurchaseCost] = useState("");
  const [expectedDate, setExpectedDate] = useState(todayStr);
  const [createPaymentMode, setCreatePaymentMode] = useState<"CREDIT" | "BANK" | "UPI" | "BPCL">("BANK");
  const [createBankUuid, setCreateBankUuid] = useState("");
  const [createUpiUuid, setCreateUpiUuid] = useState("");
  const [createRemarks, setCreateRemarks] = useState("");

  // Simple Transfer to Tank state (single or split across 2+ tanks)
  const [transferTankUuid, setTransferTankUuid] = useState("");
  const [isSplitTransfer, setIsSplitTransfer] = useState(false);
  const [splitRows, setSplitRows] = useState<{ tank_uuid: string; liters: string }[]>([]);
  const [transferDate, setTransferDate] = useState(todayStr);
  const [transferInvoice, setTransferInvoice] = useState("");

  // Form Fields - Dispatch
  const [tankTruckNum, setTankTruckNum] = useState("");

  // Auto-open "Order karein" dialog when navigated with ?order_fuel=DIESEL
  useEffect(() => {
    const orderFuel = searchParams.get("order_fuel");
    if (orderFuel === "PETROL" || orderFuel === "DIESEL" || orderFuel === "SPEED") {
      setFuelQty({ DIESEL: "", PETROL: "", SPEED: "" });
      setCreateDialogOpen(true);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("order_fuel");
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // Queries
  const { data: indents, isLoading, isError, refetch } = useQuery({
    queryKey: ["purchase-indents"],
    queryFn: () => inventoryService.getPurchaseIndents(),
  });

  const { data: tanks } = useQuery({
    queryKey: ["tanks"],
    queryFn: () => inventoryService.getTanks(),
  });

  // Mutations
  const createIndentMutation = useMutation({
    mutationFn: async (items: PurchaseIndentCreate[]) => {
      for (const item of items) {
        await inventoryService.createPurchaseIndent(item);
      }
      return items.length;
    },
    onSuccess: (count) => {
      toast.success(
        count > 1
          ? `${count} OMC Purchase Indents created!`
          : "OMC Purchase Indent created successfully!"
      );
      setCreateDialogOpen(false);
      setFuelQty({ DIESEL: "", PETROL: "", SPEED: "" });
      setTotalPurchaseCost("");
      setCreateRemarks("");
      queryClient.invalidateQueries({ queryKey: ["purchase-indents"] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.detail || "Failed to create purchase indent.");
    },
  });

  const updateStatusMutation = useMutation({
    mutationFn: ({ uuid, data }: { uuid: string; data: PurchaseIndentStatusUpdate }) =>
      inventoryService.updatePurchaseIndentStatus(uuid, data),
    onSuccess: (_, variables) => {
      if (variables.data.status === "DELIVERED") {
        toast.success("TT Delivered & Fuel Decanted into Storage Tank!");
      } else {
        toast.success("Purchase Indent status updated!");
      }
      setDispatchDialogOpen(false);
      setDeliverDialogOpen(false);
      setSelectedIndent(null);
      queryClient.invalidateQueries({ queryKey: ["purchase-indents"] });
      queryClient.invalidateQueries({ queryKey: ["tanks"] });
      queryClient.invalidateQueries({ queryKey: ["tank-deliveries"] });
      queryClient.invalidateQueries({ queryKey: ["tank-forecasts"] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.detail || "Failed to update status.");
    },
  });

  const deleteIndentMutation = useMutation({
    mutationFn: (uuid: string) => inventoryService.deletePurchaseIndent(uuid),
    onSuccess: () => {
      toast.success("Purchase Indent cancelled.");
      queryClient.invalidateQueries({ queryKey: ["purchase-indents"] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.detail || "Failed to cancel indent.");
    },
  });

  const openDispatch = (indent: PurchaseIndent) => {
    setSelectedIndent(indent);
    setTankTruckNum(indent.tank_truck_number || "");
    setDispatchDialogOpen(true);
  };

  const openDeliver = (indent: PurchaseIndent) => {
    setSelectedIndent(indent);
    const matching = (tanks ?? [])
      .filter((t) => t.fuel_type === indent.fuel_type)
      .sort(
        (a, b) =>
          (Number(b.capacity_liters) - Number(b.current_stock_liters)) -
          (Number(a.capacity_liters) - Number(a.current_stock_liters))
      );
    const firstWithSpace = matching.find(
      (t) => Number(t.capacity_liters) - Number(t.current_stock_liters) >= Number(indent.ordered_liters)
    );
    setTransferTankUuid((firstWithSpace ?? matching[0])?.uuid ?? "");
    setIsSplitTransfer(false);
    setSplitRows(
      matching.length >= 2
        ? [
          { tank_uuid: matching[0].uuid, liters: "" },
          { tank_uuid: matching[1].uuid, liters: "" },
        ]
        : [{ tank_uuid: matching[0]?.uuid ?? "", liters: String(indent.ordered_liters) }]
    );
    setTransferDate(todayStr);
    setTransferInvoice(indent.invoice_number ?? "");
    setDeliverDialogOpen(true);
  };

  // Summaries
  const activeIndents = indents?.filter((i) => i.status === "INDENTED" || i.status === "DISPATCHED") || [];
  const inTransitTTs = indents?.filter((i) => i.status === "DISPATCHED") || [];
  const deliveredToday = indents?.filter((i) => i.status === "DELIVERED") || [];

  return (
    <div className="space-y-6">
      {/* Top Header & New Indent Button */}
      {isAdminOrManager && (
        <div className="flex flex-wrap justify-end items-center gap-2">
          <Button
            onClick={() => setCreateDialogOpen(true)}
            className="bg-fuel-amber hover:bg-fuel-amber/90 text-canvas font-medium shadow-md shadow-fuel-amber/15 cursor-pointer text-xs h-9"
          >
            <Plus size={16} className="mr-2" /> New OMC Purchase Indent
          </Button>
        </div>
      )}

      {/* Overview Stat Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="glass border-hairline">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-mono uppercase tracking-wider text-ink-subtle flex items-center justify-between">
              Pending Indents
              <Clock size={16} className="text-fuel-amber" />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-ink font-mono">
              {activeIndents.length} <span className="text-xs font-normal text-ink-muted">Orders</span>
            </div>
            <p className="text-[11px] text-ink-subtle mt-1">
              Total volume: {activeIndents.reduce((acc, i) => acc + i.ordered_liters, 0).toLocaleString()} L
            </p>
          </CardContent>
        </Card>

        <Card className="glass border-hairline">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-mono uppercase tracking-wider text-ink-subtle flex items-center justify-between">
              Tank Trucks in Transit
              <Truck size={16} className="text-blue-500" />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-ink font-mono">
              {inTransitTTs.length} <span className="text-xs font-normal text-ink-muted">TT Trucks</span>
            </div>
            <p className="text-[11px] text-ink-subtle mt-1">
              Expected at station today
            </p>
          </CardContent>
        </Card>

        <Card className="glass border-hairline">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-mono uppercase tracking-wider text-ink-subtle flex items-center justify-between">
              Delivered & Decanted
              <CheckCircle size={16} className="text-emerald-500" />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-500 font-mono">
              {deliveredToday.reduce((acc, i) => acc + i.ordered_liters, 0).toLocaleString()} <span className="text-xs font-normal text-ink-muted">Liters</span>
            </div>
            <p className="text-[11px] text-ink-subtle mt-1">
              Across {deliveredToday.length} completed drops
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Main Table View */}
      <Card className="glass border-hairline overflow-hidden">
        <CardHeader className="bg-surface-2/60 border-b border-hairline py-4">
          <CardTitle className="text-sm font-bold text-ink flex items-center gap-2">
            <Truck size={16} className="text-fuel-amber" /> OMC Terminal Purchase Indents & Delivery Pipeline
          </CardTitle>
          <CardDescription className="text-xs text-ink-subtle mt-0.5">
            Track bulk fuel orders placed with Oil Companies (IOCL, BPCL, HPCL) through terminal dispatch and tank decanting
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-12 text-center text-xs text-ink-subtle animate-pulse">
              Loading purchase indents...
            </div>
          ) : isError ? (
            <div className="p-12 text-center text-xs text-red-400 space-y-2">
              <AlertCircle size={20} className="mx-auto" />
              <p>Failed to load purchase indents.</p>
              <Button size="sm" variant="outline" onClick={() => refetch()} className="text-xs">Retry</Button>
            </div>
          ) : !indents || indents.length === 0 ? (
            <div className="p-12 text-center text-xs text-ink-subtle italic">
              No purchase indents recorded yet. Click "New OMC Purchase Indent" to record a bulk fuel order.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-hairline hover:bg-transparent">
                    <TableHead className="px-5 text-[10px] font-mono uppercase tracking-wider text-ink-subtle">Indent #</TableHead>
                    <TableHead className="text-[10px] font-mono uppercase tracking-wider text-ink-subtle">OMC / Terminal</TableHead>
                    <TableHead className="text-[10px] font-mono uppercase tracking-wider text-ink-subtle">Fuel & Volume</TableHead>
                    <TableHead className="text-[10px] font-mono uppercase tracking-wider text-ink-subtle">TT Vehicle #</TableHead>
                    <TableHead className="text-[10px] font-mono uppercase tracking-wider text-ink-subtle">Expected Date</TableHead>
                    <TableHead className="text-[10px] font-mono uppercase tracking-wider text-ink-subtle font-center">Status</TableHead>
                    <TableHead className="px-5 text-[10px] font-mono uppercase tracking-wider text-ink-subtle text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {indents.map((ind) => {
                    let statusBadge = (
                      <Badge className="text-[9px] bg-fuel-amber/15 text-fuel-amber border-transparent font-bold">
                        INDENTED
                      </Badge>
                    );
                    if (ind.status === "DISPATCHED") {
                      statusBadge = (
                        <Badge className="text-[9px] bg-blue-500/15 text-blue-500 border-transparent font-bold animate-pulse">
                          🚚 DISPATCHED (IN TRANSIT)
                        </Badge>
                      );
                    } else if (ind.status === "DELIVERED") {
                      statusBadge = (
                        <Badge className="text-[9px] bg-emerald-500/15 text-emerald-500 border-transparent font-bold">
                          ✓ DELIVERED & DECANTED
                        </Badge>
                      );
                    } else if (ind.status === "CANCELLED") {
                      statusBadge = (
                        <Badge className="text-[9px] bg-red-500/15 text-red-500 border-transparent font-bold">
                          CANCELLED
                        </Badge>
                      );
                    }

                    return (
                      <TableRow key={ind.uuid} className="border-b border-hairline hover:bg-surface-3/35">
                        <TableCell className="px-5 text-xs font-mono font-bold text-ink">
                          {ind.indent_number}
                        </TableCell>
                        <TableCell className="text-xs text-ink font-semibold">
                          {ind.omc_company}
                          <span className="block text-[10px] text-ink-subtle font-normal">{ind.terminal_name}</span>
                        </TableCell>
                        <TableCell className="text-xs text-ink font-bold">
                          {ind.ordered_liters.toLocaleString()} L
                          <Badge className="text-[8px] ml-1.5 bg-surface-2 text-ink-muted border-hairline">
                            {ind.fuel_type}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs font-mono font-semibold text-ink-muted">
                          {ind.tank_truck_number || <span className="italic text-ink-subtle">Unassigned</span>}
                        </TableCell>
                        <TableCell className="text-xs text-ink-muted">
                          {new Date(ind.expected_delivery_date).toLocaleDateString("en-IN", { dateStyle: "medium" })}
                        </TableCell>
                        <TableCell className="text-xs">
                          {statusBadge}
                          {ind.decanted_tank_name && (
                            <span className="block text-[10px] text-emerald-400 font-semibold mt-0.5">
                              Decanted into: {ind.decanted_tank_name}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="px-5 text-right space-x-1">
                          {isAdminOrManager && ind.status === "INDENTED" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openDispatch(ind)}
                              className="h-7 text-xs border-hairline text-blue-400 hover:text-blue-300 hover:bg-blue-500/10 cursor-pointer"
                            >
                              Dispatch TT
                            </Button>
                          )}
                          {isAdminOrManager && (ind.status === "INDENTED" || ind.status === "DISPATCHED") && (
                            <Button
                              size="sm"
                              onClick={() => openDeliver(ind)}
                              className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer font-bold"
                            >
                              Transfer to Tank
                            </Button>
                          )}
                          {isAdminOrManager && ind.status !== "DELIVERED" && ind.status !== "CANCELLED" && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                if (confirm(`Cancel purchase indent ${ind.indent_number}?`)) {
                                  deleteIndentMutation.mutate(ind.uuid);
                                }
                              }}
                              className="h-7 text-xs text-red-400 hover:text-red-300 hover:bg-red-500/10 cursor-pointer"
                            >
                              Cancel
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* New Purchase Indent Dialog */}
      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent className="glass border border-hairline sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold tracking-tight text-ink flex items-center gap-2">
              <Truck size={18} className="text-fuel-amber" /> Create OMC Purchase Indent
            </DialogTitle>
            <DialogDescription className="text-xs text-ink-subtle">
              Place a bulk fuel purchase order with Oil Marketing Company supply terminals
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!terminalName.trim()) {
                toast.error("Enter terminal / depot name.");
                return;
              }
              const parsedQtys: { fuel_type: FuelType; qty: number }[] = (
                ["DIESEL", "PETROL", "SPEED"] as const
              )
                .map((ft) => ({ fuel_type: ft, qty: parseFloat(fuelQty[ft]) || 0 }))
                .filter((p) => p.qty > 0);
              if (parsedQtys.length === 0) {
                toast.error("Enter liters for at least one fuel (Diesel, Petrol, or Speed).");
                return;
              }
              const totalLiters = parsedQtys.reduce((s, p) => s + p.qty, 0);
              const totalCost = totalPurchaseCost.trim() ? parseFloat(totalPurchaseCost) : undefined;
              const blendedRate =
                totalCost !== undefined && !isNaN(totalCost) && totalCost > 0 && totalLiters > 0
                  ? Number((totalCost / totalLiters).toFixed(4))
                  : undefined;
              const payloads: PurchaseIndentCreate[] = parsedQtys.map((p) => ({
                omc_company: omcCompany,
                terminal_name: terminalName.trim(),
                fuel_type: p.fuel_type,
                ordered_liters: p.qty,
                expected_delivery_date: expectedDate,
                procurement_cost_per_liter: blendedRate,
                payment_mode: createPaymentMode,
                bank_account_uuid:
                  createPaymentMode !== "CREDIT" && createBankUuid ? createBankUuid : undefined,
                remarks: createRemarks.trim() || undefined,
              }));
              createIndentMutation.mutate(payloads);
            }}
            className="space-y-4 py-2"
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-ink-muted">Oil Marketing Company</Label>
                <select
                  value={omcCompany}
                  onChange={(e) => setOmcCompany(e.target.value as OMCCompany)}
                  className="w-full bg-surface-2 border border-hairline rounded-md px-3 py-2 text-xs text-ink outline-none"
                >
                  <option value="IOCL">Indian Oil (IOCL)</option>
                  <option value="BPCL">Bharat Petroleum (BPCL)</option>
                  <option value="HPCL">Hindustan Petroleum (HPCL)</option>
                  <option value="RELIANCE">Reliance Petroleum</option>
                  <option value="SHELL">Shell India</option>
                  <option value="NAYARA">Nayara Energy</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-ink-muted">Terminal / Supply Depot</Label>
                <Input
                  placeholder="e.g. Kota Depot"
                  value={terminalName}
                  onChange={(e) => setTerminalName(e.target.value)}
                  className="bg-surface-2 border-hairline text-xs text-ink"
                  required
                />
              </div>
            </div>

            {/* Direct quantity boxes for Diesel / Petrol / Speed */}
            <div className="space-y-2 rounded-xl border border-hairline bg-surface-2/40 p-3">
              <Label className="text-xs font-bold text-ink">
                Quantities (Liters) <span className="font-normal text-ink-subtle">— fill any you are ordering</span>
              </Label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ["DIESEL", "Diesel (HSD)"],
                    ["PETROL", "Petrol (MS)"],
                    ["SPEED", "Speed"],
                  ] as const
                ).map(([ft, label]) => (
                  <label key={ft} className="space-y-1">
                    <span className="text-[11px] font-semibold text-ink-muted block">{label}</span>
                    <Input
                      type="number"
                      min={0}
                      step="100"
                      placeholder="0"
                      value={fuelQty[ft]}
                      onChange={(e) => setFuelQty((prev) => ({ ...prev, [ft]: e.target.value }))}
                      className="h-10 bg-surface-1 border-hairline text-xs text-ink font-mono font-bold text-right"
                    />
                  </label>
                ))}
              </div>
              {(() => {
                const sumL =
                  (Number(fuelQty.DIESEL) || 0) +
                  (Number(fuelQty.PETROL) || 0) +
                  (Number(fuelQty.SPEED) || 0);
                if (sumL <= 0) return null;
                return (
                  <p className="text-[11px] font-mono font-bold text-ink text-right">
                    Total: {sumL.toLocaleString("en-IN")} L
                  </p>
                );
              })()}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-ink-muted">Expected Delivery Date</Label>
                <Input
                  type="date"
                  value={expectedDate}
                  onChange={(e) => setExpectedDate(e.target.value)}
                  className="bg-surface-2 border-hairline text-xs text-ink"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-ink-muted">
                  Total Purchasing Cost (₹){" "}
                  <span className="font-normal text-ink-subtle">(all items)</span>
                </Label>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="e.g. 1062000"
                  value={totalPurchaseCost}
                  onChange={(e) => setTotalPurchaseCost(e.target.value)}
                  className="bg-surface-2 border-hairline text-xs text-ink"
                />
                {(() => {
                  const sumL =
                    (Number(fuelQty.DIESEL) || 0) +
                    (Number(fuelQty.PETROL) || 0) +
                    (Number(fuelQty.SPEED) || 0);
                  const cost = Number(totalPurchaseCost) || 0;
                  if (sumL <= 0 || cost <= 0) return null;
                  return (
                    <p className="text-[11px] font-mono font-semibold text-fuel-amber">
                      Avg rate: ₹{(cost / sumL).toLocaleString("en-IN", { maximumFractionDigits: 2 })}/L
                    </p>
                  );
                })()}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-ink-muted">Payment Mode</Label>
                <select
                  value={createPaymentMode}
                  onChange={(e) => {
                    const mode = e.target.value as "CREDIT" | "BANK" | "UPI" | "BPCL";
                    setCreatePaymentMode(mode);
                    if (mode === "CREDIT") {
                      setCreateBankUuid("");
                      setCreateUpiUuid("");
                    }
                  }}
                  className="w-full bg-surface-2 border border-hairline rounded-md px-3 py-2 text-xs text-ink outline-none"
                >
                  <option value="CREDIT">OMC Credit (Pay on Delivery)</option>
                  <option value="BPCL">BPCL Dealer Account (Auto-deduct)</option>
                  <option value="BANK">Bank Transfer (Pre-pay Now)</option>
                  <option value="UPI">UPI (Pre-pay Now)</option>
                </select>
              </div>
              <BankAccountSelect
                value={createBankUuid}
                onChange={(uuid) => {
                  setCreateBankUuid(uuid);
                  if (uuid && createPaymentMode === "CREDIT") {
                    setCreatePaymentMode("BANK");
                  }
                }}
                label="Pre-pay From Bank (Optional)"
              />
            </div>

            {createPaymentMode === "UPI" && (
              <UpiAccountSelect
                value={createUpiUuid}
                onChange={(upiUuid, linkedBankUuid) => {
                  setCreateUpiUuid(upiUuid);
                  if (linkedBankUuid) {
                    setCreateBankUuid(linkedBankUuid);
                  }
                }}
              />
            )}

            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-ink-muted">Remarks <span className="font-normal text-ink-subtle">(optional)</span></Label>
              <Input
                placeholder="e.g. Indented for weekend holiday rush"
                value={createRemarks}
                onChange={(e) => setCreateRemarks(e.target.value)}
                className="bg-surface-2 border-hairline text-xs text-ink"
              />
            </div>

            <DialogFooter className="pt-3 border-t border-hairline">
              <Button type="button" variant="ghost" onClick={() => setCreateDialogOpen(false)} className="text-xs h-9 cursor-pointer">
                Cancel
              </Button>
              <Button type="submit" disabled={createIndentMutation.isPending} className="bg-fuel-amber hover:bg-fuel-amber/90 text-canvas font-bold text-xs h-9 cursor-pointer">
                {createIndentMutation.isPending ? "Creating..." : "Place OMC Indent"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dispatch TT Dialog */}
      <Dialog open={dispatchDialogOpen} onOpenChange={setDispatchDialogOpen}>
        <DialogContent className="glass border border-hairline sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-ink flex items-center gap-2">
              <Truck size={16} className="text-blue-500" /> Assign Tank Truck (TT) Vehicle
            </DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!selectedIndent) return;
              updateStatusMutation.mutate({
                uuid: selectedIndent.uuid,
                data: {
                  status: "DISPATCHED",
                  tank_truck_number: tankTruckNum.trim() || undefined,
                },
              });
            }}
            className="space-y-4 py-2"
          >
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-ink-muted">Tank Truck (TT) Registration Number</Label>
              <Input
                placeholder="e.g. GJ-12-AX-8910"
                value={tankTruckNum}
                onChange={(e) => setTankTruckNum(e.target.value)}
                className="bg-surface-2 border-hairline text-xs text-ink font-mono font-bold"
                required
              />
            </div>
            <DialogFooter className="pt-3 border-t border-hairline">
              <Button type="button" variant="ghost" onClick={() => setDispatchDialogOpen(false)} className="text-xs h-9 cursor-pointer">
                Cancel
              </Button>
              <Button type="submit" disabled={updateStatusMutation.isPending} className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs h-9 cursor-pointer">
                Mark Dispatched
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Simple Transfer to Tank Dialog (Single or Split) */}
      <Dialog open={deliverDialogOpen} onOpenChange={setDeliverDialogOpen}>
        <DialogContent className="bg-surface-1 border-hairline text-ink max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">
              Transfer to Tank
            </DialogTitle>
            <DialogDescription className="text-xs text-ink-muted">
              {selectedIndent
                ? `${selectedIndent.indent_number} · ${Number(selectedIndent.ordered_liters).toLocaleString("en-IN")} L ${selectedIndent.fuel_type}`
                : ""}
            </DialogDescription>
          </DialogHeader>

          {selectedIndent && (() => {
            const matchingTanks = (tanks ?? []).filter(
              (t) => t.fuel_type === selectedIndent.fuel_type
            );
            const targetLiters = Number(selectedIndent.ordered_liters) || 0;
            const splitTotal = splitRows.reduce((s, r) => s + (Number(r.liters) || 0), 0);
            const hasDuplicateTank =
              new Set(splitRows.map((r) => r.tank_uuid).filter(Boolean)).size !==
              splitRows.filter((r) => r.tank_uuid).length;
            const singleTankObj = matchingTanks.find((t) => t.uuid === transferTankUuid);
            const singleOverflows =
              Boolean(singleTankObj) &&
              Number(singleTankObj!.current_stock_liters) + targetLiters >
                Number(singleTankObj!.capacity_liters);
            const splitOverflows = splitRows.some((r) => {
              const t = matchingTanks.find((x) => x.uuid === r.tank_uuid);
              return (
                Boolean(t) &&
                Number(r.liters) > 0 &&
                Number(t!.current_stock_liters) + Number(r.liters) > Number(t!.capacity_liters)
              );
            });
            const splitValid =
              splitRows.length >= 2 &&
              !hasDuplicateTank &&
              !splitOverflows &&
              splitRows.every((r) => r.tank_uuid && Number(r.liters) > 0) &&
              Math.abs(splitTotal - targetLiters) <= 0.5;
            const canSubmit = isSplitTransfer
              ? splitValid
              : Boolean(transferTankUuid) && !singleOverflows;

            return (
              <div className="space-y-4 py-2 text-xs">
                <label className="flex items-center gap-2 font-semibold text-ink cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isSplitTransfer}
                    onChange={(e) => setIsSplitTransfer(e.target.checked)}
                    className="h-4 w-4 accent-emerald-600"
                  />
                  Split across multiple tanks
                </label>

                {!isSplitTransfer ? (
                  <div className="space-y-1">
                    <Label className="text-xs font-bold text-ink-muted">Select Tank *</Label>
                    <select
                      value={transferTankUuid}
                      onChange={(e) => setTransferTankUuid(e.target.value)}
                      className="w-full h-10 rounded-md border border-hairline bg-surface-2 px-3 text-xs text-ink"
                    >
                      <option value="">-- Choose {selectedIndent.fuel_type} Tank --</option>
                      {matchingTanks.map((t) => {
                        const free = Math.max(0, Number(t.capacity_liters) - Number(t.current_stock_liters));
                        return (
                          <option key={t.uuid} value={t.uuid}>
                            {t.name} — {Number(t.current_stock_liters).toLocaleString("en-IN")} / {Number(t.capacity_liters).toLocaleString("en-IN")} L ({free.toLocaleString("en-IN")} L free)
                          </option>
                        );
                      })}
                    </select>
                    {singleTankObj && singleOverflows && (
                      <p className="text-[11px] font-semibold text-rose-600">
                        Not enough space in {singleTankObj.name}: only{" "}
                        {Math.max(
                          0,
                          Number(singleTankObj.capacity_liters) -
                            Number(singleTankObj.current_stock_liters)
                        ).toLocaleString("en-IN")}{" "}
                        L free. Enable &ldquo;Split across multiple tanks&rdquo; or pick another tank.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {splitRows.map((row, idx) => {
                      const chosenTank = matchingTanks.find((t) => t.uuid === row.tank_uuid);
                      const addL = Number(row.liters) || 0;
                      const curL = Number(chosenTank?.current_stock_liters ?? 0);
                      const capL = Number(chosenTank?.capacity_liters ?? 0);
                      return (
                      <div key={idx} className="space-y-1">
                      <div className="flex items-center gap-2">
                        <select
                          value={row.tank_uuid}
                          onChange={(e) => {
                            const next = [...splitRows];
                            next[idx] = { ...next[idx], tank_uuid: e.target.value };
                            setSplitRows(next);
                          }}
                          className="flex-1 h-9 rounded-md border border-hairline bg-surface-2 px-2 text-xs text-ink"
                        >
                          <option value="">-- Tank --</option>
                          {matchingTanks.map((t) => {
                            const pickedElsewhere = splitRows.some(
                              (other, oi) => oi !== idx && other.tank_uuid === t.uuid
                            );
                            return (
                              <option key={t.uuid} value={t.uuid} disabled={pickedElsewhere}>
                                {t.name} ({Math.max(0, Number(t.capacity_liters) - Number(t.current_stock_liters)).toLocaleString("en-IN")} L free){pickedElsewhere ? " — picked" : ""}
                              </option>
                            );
                          })}
                        </select>
                        <Input
                          type="number"
                          min={0}
                          step="1"
                          placeholder="Liters"
                          value={row.liters}
                          onChange={(e) => {
                            const next = [...splitRows];
                            next[idx] = { ...next[idx], liters: e.target.value };
                            setSplitRows(next);
                          }}
                          className="w-24 h-9 text-right font-mono text-xs"
                        />
                        {splitRows.length > 2 && (
                          <button
                            type="button"
                            onClick={() => setSplitRows(splitRows.filter((_, i) => i !== idx))}
                            className="p-1.5 rounded text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                            title="Remove tank"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                      {chosenTank && addL > 0 && (
                        <p
                          className={`text-[10px] font-mono pl-1 ${
                            curL + addL > capL ? "text-amber-600 font-bold" : "text-ink-muted"
                          }`}
                        >
                          {curL.toLocaleString("en-IN")} → {(curL + addL).toLocaleString("en-IN")} / {capL.toLocaleString("en-IN")} L
                          {curL + addL > capL ? " (exceeds capacity!)" : ""}
                        </p>
                      )}
                      </div>
                      );
                    })}
                    {hasDuplicateTank && (
                      <p className="text-[11px] font-semibold text-rose-600">
                        Pick a different tank for each split row.
                      </p>
                    )}
                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={() => setSplitRows([...splitRows, { tank_uuid: matchingTanks[0]?.uuid ?? "", liters: "" }])}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                      >
                        <Plus size={13} /> Add tank
                      </button>
                      <span
                        className={`font-mono font-bold ${Math.abs(splitTotal - targetLiters) <= 0.5
                            ? "text-emerald-600"
                            : "text-amber-600"
                          }`}
                      >
                        {splitTotal.toLocaleString("en-IN")} / {targetLiters.toLocaleString("en-IN")} L
                      </span>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-hairline">
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold text-ink-muted">Date</Label>
                    <Input
                      type="date"
                      value={transferDate}
                      onChange={(e) => setTransferDate(e.target.value)}
                      className="h-9 text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold text-ink-muted">Invoice # (optional)</Label>
                    <Input
                      placeholder="e.g. BPCL-123"
                      value={transferInvoice}
                      onChange={(e) => setTransferInvoice(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                </div>

                <DialogFooter className="pt-2">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setDeliverDialogOpen(false)}
                    className="h-9 text-xs cursor-pointer"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    disabled={!canSubmit || updateStatusMutation.isPending}
                    onClick={() => {
                      updateStatusMutation.mutate({
                        uuid: selectedIndent.uuid,
                        data: {
                          status: "DELIVERED",
                          actual_delivery_date: transferDate || todayStr,
                          decanted_tank_uuid: isSplitTransfer ? splitRows[0].tank_uuid : transferTankUuid,
                          splits: isSplitTransfer
                            ? splitRows.map((r) => ({
                              tank_uuid: r.tank_uuid,
                              liters: Number(r.liters),
                            }))
                            : undefined,
                          invoice_number: transferInvoice.trim() || undefined,
                          payment_mode: selectedIndent.payment_mode || "CREDIT",
                          bank_account_uuid: selectedIndent.bank_account_uuid || undefined,
                        },
                      });
                    }}
                    className="h-9 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                  >
                    {updateStatusMutation.isPending ? "Transferring..." : "Confirm Transfer"}
                  </Button>
                </DialogFooter>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
