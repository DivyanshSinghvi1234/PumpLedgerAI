import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Fuel, Plus, Calculator, History, AlertTriangle, Edit, Trash2, ArrowRightLeft, Ruler, Droplets } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import inventoryService from "../services/inventoryService";
import settingService from "@/features/settings/services/settingService";
import api from "@/api/client";
import { getTodayDateString } from "@/lib/utils";
import type { FuelType, FuelTankCreate, DipReadingCreate, TankTransferCreate } from "../types";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import { TankGauge } from "@/components/common/TankGauge";
import { StatusBanner } from "@/components/common/StatusBanner";
import TankerChecklistModal from "./TankerChecklistModal";
import {
  classifyDipVariance,
  estimateCylinderLiters,
  lookupCalibrationLiters,
  type CalibrationPoint,
  type TankCalibrationConfig,
} from "../utils/tankHelpers";


export default function StockReconciliationTab({ isAdminOrManager }: { isAdminOrManager: boolean }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const todayStr = getTodayDateString();

  // Dialog & Form states
  const [tankDialogOpen, setTankDialogOpen] = useState(false);
  const [tankName, setTankName] = useState("");
  const [tankFuelType, setTankFuelType] = useState<FuelType>("PETROL");
  const [tankCapacity, setTankCapacity] = useState("");
  const [tankInitialStock, setTankInitialStock] = useState("");
  const [tallyGodownName, setTallyGodownName] = useState("");

  const [editTankDialogOpen, setEditTankDialogOpen] = useState(false);
  const [editingTank, setEditingTank] = useState<any>(null);
  const [editTankName, setEditTankName] = useState("");
  const [editTankFuelType, setEditTankFuelType] = useState<FuelType>("PETROL");
  const [editTankCapacity, setEditTankCapacity] = useState("");
  const [editTankCurrentStock, setEditTankCurrentStock] = useState("");
  const [editTallyGodownName, setEditTallyGodownName] = useState("");
  const [editIgnoreCapacity, setEditIgnoreCapacity] = useState(false);

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deletingTank, setDeletingTank] = useState<any>(null);

  const [selectedTankUuid, setSelectedTankUuid] = useState("");
  const [dipDate, setDipDate] = useState(todayStr);
  const [dipEntryMode, setDipEntryMode] = useState<"LITERS" | "CM">("CM");
  const [openingDip, setOpeningDip] = useState("");
  const [closingDip, setClosingDip] = useState("");
  const [openingDipCm, setOpeningDipCm] = useState("");
  const [closingDipCm, setClosingDipCm] = useState("");
  const [waterDipMm, setWaterDipMm] = useState("0");
  const [chartDialogOpen, setChartDialogOpen] = useState(false);
  const [chartDiameterCm, setChartDiameterCm] = useState("220");
  const [chartText, setChartText] = useState("0:0\n50:3900\n100:9500\n150:15500\n220:20000");

  // Add Stock (MDG Tanker Checklist Modal) states
  const [addStockOpen, setAddStockOpen] = useState(false);
  const [stockTank, setStockTank] = useState<any>(null);
  const [reverseDeliveryUuid, setReverseDeliveryUuid] = useState<string | null>(null);

  // Inter-Tank Transfer states
  const [transferDialogOpen, setTransferDialogOpen] = useState(false);
  const [transferSourceUuid, setTransferSourceUuid] = useState("");
  const [transferDestUuid, setTransferDestUuid] = useState("");
  const [transferDate, setTransferDate] = useState(todayStr);
  const [transferQty, setTransferQty] = useState("");
  const [transferReason, setTransferReason] = useState("Tank Cleaning & Decanting");
  const [transferRemarks, setTransferRemarks] = useState("");
  const [transferIgnoreCapacity, setTransferIgnoreCapacity] = useState(false);

  // Queries
  const {
    data: tanks,
    isLoading: tanksLoading,
    isError: tanksError,
    error: tanksErrorObj,
    refetch: refetchTanks,
  } = useQuery({
    queryKey: ["tanks"],
    queryFn: () => inventoryService.getTanks(),
  });

  const {
    data: dips,
    isLoading: dipsLoading,
    isError: dipsError,
    error: dipsErrorObj,
    refetch: refetchDips,
  } = useQuery({
    queryKey: ["dips"],
    queryFn: () => inventoryService.getDips(),
  });

  const { data: varianceSummary } = useQuery({
    queryKey: ["stock-variance-daily", todayStr],
    queryFn: async () => {
      const res = await api.get("/v1/stock-variances/daily", {
        params: { variance_date: todayStr },
      });
      return res.data as {
        threshold_percent: number;
        items: Array<{
          tank_uuid: string;
          tank_name: string;
          fuel_type: string;
          book_stock: number;
          physical_dip: number | null;
          variance_liters: number | null;
          variance_percent: number | null;
          status: string;
        }>;
      };
    },
    enabled: isAdminOrManager,
  });

  const { data: tankChartsSetting } = useQuery({
    queryKey: ["settings", "tank_dip_charts"],
    queryFn: () => settingService.getSetting("tank_dip_charts"),
  });

  const dipChartsMap = useMemo<Record<string, TankCalibrationConfig>>(() => {
    const val = tankChartsSetting?.setting_value;
    if (val && typeof val === "object" && !Array.isArray(val)) {
      return val as Record<string, TankCalibrationConfig>;
    }
    return {};
  }, [tankChartsSetting]);

  const {
    data: forecasts,
  } = useQuery({
    queryKey: ["tank-forecasts"],
    queryFn: () => inventoryService.getTankForecasts(),
  });

  const {
    data: transfers,
  } = useQuery({
    queryKey: ["tank-transfers"],
    queryFn: () => inventoryService.getTransfers(),
  });

  const { data: deliveries = [] } = useQuery({
    queryKey: ["tank-deliveries"],
    queryFn: () => inventoryService.getDeliveries(),
  });

  const deleteDeliveryMutation = useMutation({
    mutationFn: (uuid: string) => api.delete(`/v1/tanks/deliveries/${uuid}`),
    onSuccess: () => {
      toast.success("Tanker delivery reversed (stock, expense & bank restored).");
      queryClient.invalidateQueries({ queryKey: ["tanks"] });
      queryClient.invalidateQueries({ queryKey: ["tank-deliveries"] });
      queryClient.invalidateQueries({ queryKey: ["bank-accounts"] });
      queryClient.invalidateQueries({ queryKey: ["bank-accounts-summary"] });
      queryClient.invalidateQueries({ queryKey: ["tank-deliveries"] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail || "Failed to reverse delivery."),
  });

  // Mutations
  const createTransferMutation = useMutation({
    mutationFn: (data: TankTransferCreate) => inventoryService.createTankTransfer(data),
    onSuccess: () => {
      toast.success("Inter-tank transfer recorded successfully!");
      setTransferDialogOpen(false);
      setTransferSourceUuid("");
      setTransferDestUuid("");
      setTransferQty("");
      setTransferRemarks("");
      setTransferIgnoreCapacity(false);
      queryClient.invalidateQueries({ queryKey: ["tanks"] });
      queryClient.invalidateQueries({ queryKey: ["tank-transfers"] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.detail || "Failed to record inter-tank transfer.");
    },
  });

  const deleteTransferMutation = useMutation({
    mutationFn: (uuid: string) => inventoryService.deleteTankTransfer(uuid),
    onSuccess: () => {
      toast.success("Inter-tank transfer reverted successfully!");
      queryClient.invalidateQueries({ queryKey: ["tanks"] });
      queryClient.invalidateQueries({ queryKey: ["tank-transfers"] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.detail || "Failed to revert transfer.");
    },
  });

  const createTankMutation = useMutation({
    mutationFn: (data: FuelTankCreate) => inventoryService.createTank(data),
    onSuccess: () => {
      toast.success("Fuel tank created successfully!");
      setTankDialogOpen(false);
      setTankName("");
      setTankCapacity("");
      setTankInitialStock("");
      queryClient.invalidateQueries({ queryKey: ["tanks"] });
      queryClient.invalidateQueries({ queryKey: ["tank-forecasts"] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.detail || "Failed to create fuel tank.");
    },
  });

  const createDeliveryMutation = useMutation({
    mutationFn: async (
      items: {
        tank_uuid: string;
        delivery_date: string;
        quantity_liters: number;
        invoice_number?: string;
        supplier_name?: string;
        procurement_rate?: number;
        density?: number;
        remarks?: string;
        payment_mode?: string;
        bank_account_uuid?: string;
        ignore_capacity?: boolean;
        dip_before_liters?: number;
        dip_after_liters?: number;
      }[]
    ) => {
      for (const item of items) {
        await inventoryService.createDelivery(item);
      }
      return items.length;
    },
    onSuccess: (count) => {
      toast.success(
        count > 1
          ? `Tanker split saved across ${count} tanks!`
          : "Tanker unload & stock entry saved!"
      );
      queryClient.invalidateQueries({ queryKey: ["tank-deliveries"] });
      queryClient.invalidateQueries({ queryKey: ["tanks"] });
      queryClient.invalidateQueries({ queryKey: ["bank-accounts"] });
      queryClient.invalidateQueries({ queryKey: ["bank-accounts-summary"] });
      queryClient.invalidateQueries({ queryKey: ["tank-forecasts"] });
      queryClient.invalidateQueries({ queryKey: ["stock-variance-daily"] });
      setAddStockOpen(false);
      setStockTank(null);
    },
    onError: (err: any) => {
      const detail = err.response?.data?.detail || "Failed to add stock.";
      if (typeof detail === "string" && detail.includes("CAPACITY_WARNING")) {
        toast.error("This delivery would exceed the tank capacity. Tick 'Fill beyond capacity' to override.");
      } else {
        toast.error(detail);
      }
    },
  });

  const postDipReadingMutation = useMutation({
    mutationFn: async ({ tankUuid, data }: { tankUuid: string; data: DipReadingCreate }) => {
      const res = await inventoryService.postDipReading(tankUuid, data);
      if (isAdminOrManager && data.reading_date) {
        api.post("/v1/stock-variances/dips", {
          variance_date: data.reading_date,
          dips: [{ tank_uuid: tankUuid, physical_dip: data.closing_dip_liters }],
        }).catch(() => { });
      }
      return res;
    },
    onSuccess: (created) => {
      const tank = tanks?.find((t) => t.id === created.tank_id);
      const assessment = classifyDipVariance(
        Number(created.variance_liters ?? 0),
        Number(tank?.current_stock_liters ?? created.closing_dip_liters ?? 1),
        tank?.fuel_type || "Fuel",
        varianceSummary?.threshold_percent ?? 0.5
      );
      if (assessment.severity === "TURANT") {
        toast.error(assessment.title);
      } else if (assessment.severity === "DHYAAN") {
        toast.warning(assessment.title);
      } else {
        toast.success(assessment.title);
      }
      setOpeningDip("");
      setClosingDip("");
      setOpeningDipCm("");
      setClosingDipCm("");
      setWaterDipMm("0");
      queryClient.invalidateQueries({ queryKey: ["dips"] });
      queryClient.invalidateQueries({ queryKey: ["tanks"] });
      queryClient.invalidateQueries({ queryKey: ["tank-forecasts"] });
      queryClient.invalidateQueries({ queryKey: ["stock-variance-daily"] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.detail || "Failed to post dip reading.");
    },
  });

  const saveChartMutation = useMutation({
    mutationFn: (nextMap: Record<string, TankCalibrationConfig>) =>
      settingService.saveSetting("tank_dip_charts", nextMap),
    onSuccess: () => {
      toast.success("Tank calibration chart saved.");
      setChartDialogOpen(false);
      queryClient.invalidateQueries({ queryKey: ["settings", "tank_dip_charts"] });
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || "Failed to save calibration chart.");
    },
  });

  const updateTankMutation = useMutation({
    mutationFn: ({ tankUuid, data }: { tankUuid: string; data: Partial<FuelTankCreate> & { ignore_capacity?: boolean } }) =>
      inventoryService.updateTank(tankUuid, data),
    onSuccess: () => {
      toast.success("Fuel tank updated successfully!");
      setEditTankDialogOpen(false);
      setEditingTank(null);
      queryClient.invalidateQueries({ queryKey: ["tanks"] });
      queryClient.invalidateQueries({ queryKey: ["tank-forecasts"] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.detail || "Failed to update fuel tank.");
    },
  });

  const deleteTankMutation = useMutation({
    mutationFn: (tankUuid: string) => inventoryService.deleteTank(tankUuid),
    onSuccess: () => {
      toast.success("Fuel tank deleted successfully!");
      setDeleteConfirmOpen(false);
      setDeletingTank(null);
      queryClient.invalidateQueries({ queryKey: ["tanks"] });
      queryClient.invalidateQueries({ queryKey: ["tank-forecasts"] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.detail || "Failed to delete fuel tank.");
    },
  });

  // Submit Handlers
  const handleCreateTank = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tankName.trim() || !tankCapacity || !tankInitialStock) {
      toast.error("Please fill in all fuel tank configurations.");
      return;
    }
    createTankMutation.mutate({
      name: tankName,
      fuel_type: tankFuelType,
      capacity_liters: parseFloat(tankCapacity),
      current_stock_liters: parseFloat(tankInitialStock),
      tally_godown_name: tallyGodownName.trim() || undefined,
    });
  };

  const handleOpenAddStock = (tank: any) => {
    setStockTank(tank);
    setAddStockOpen(true);
  };

  const handleOpenEdit = (tank: any) => {
    setEditingTank(tank);
    setEditTankName(tank.name);
    setEditTankFuelType(tank.fuel_type);
    setEditTankCapacity(String(tank.capacity_liters));
    setEditTankCurrentStock(String(tank.current_stock_liters));
    setEditTallyGodownName(tank.tally_godown_name || "");
    setEditIgnoreCapacity(false);
    setEditTankDialogOpen(true);
  };

  const handleOpenDelete = (tank: any) => {
    setDeletingTank(tank);
    setDeleteConfirmOpen(true);
  };

  const handleUpdateTank = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTank) return;
    if (!editTankName.trim() || !editTankCapacity || !editTankCurrentStock) {
      toast.error("Please fill in all fuel tank configurations.");
      return;
    }
    updateTankMutation.mutate({
      tankUuid: editingTank.uuid,
      data: {
        name: editTankName,
        fuel_type: editTankFuelType,
        capacity_liters: parseFloat(editTankCapacity),
        current_stock_liters: parseFloat(editTankCurrentStock),
        tally_godown_name: editTallyGodownName.trim() || null,
        ignore_capacity: editIgnoreCapacity,
      },
    });
  };

  const handleDeleteTank = () => {
    if (!deletingTank) return;
    deleteTankMutation.mutate(deletingTank.uuid);
  };

  const activeDipTank = useMemo(
    () => tanks?.find((t) => t.uuid === selectedTankUuid) ?? null,
    [tanks, selectedTankUuid]
  );

  const convertCmToLiters = (cmVal: string, tank: any | null): string => {
    if (!tank || !cmVal.trim()) return "";
    const cm = Number(cmVal);
    if (!Number.isFinite(cm) || cm < 0) return "";
    const cfg = dipChartsMap[tank.uuid];
    if (cfg?.points && cfg.points.length >= 2) {
      const looked = lookupCalibrationLiters(cm, cfg.points);
      if (looked !== null) return String(looked);
    }
    const est = estimateCylinderLiters(
      cm,
      cfg?.diameterCm ?? 220,
      Number(tank.capacity_liters ?? 20000)
    );
    return String(est);
  };

  const handleOpenChartEditor = () => {
    if (!activeDipTank) {
      toast.error("Select a tank first.");
      return;
    }
    const existing = dipChartsMap[activeDipTank.uuid];
    setChartDiameterCm(String(existing?.diameterCm ?? 220));
    if (existing?.points?.length) {
      setChartText(existing.points.map((p) => `${p.cm}:${p.liters}`).join("\n"));
    } else {
      const cap = Number(activeDipTank.capacity_liters ?? 20000);
      setChartText(
        `0:0\n55:${Math.round(cap * 0.2)}\n110:${Math.round(cap * 0.5)}\n165:${Math.round(cap * 0.8)}\n220:${cap}`
      );
    }
    setChartDialogOpen(true);
  };

  const handleSaveCalibrationChart = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDipTank) return;
    const points: CalibrationPoint[] = [];
    for (const line of chartText.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const parts = trimmed.split(/[:,\s]+/).map((p) => Number(p));
      if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
        points.push({ cm: parts[0], liters: parts[1] });
      }
    }
    points.sort((a, b) => a.cm - b.cm);
    const nextMap: Record<string, TankCalibrationConfig> = {
      ...dipChartsMap,
      [activeDipTank.uuid]: {
        diameterCm: Number(chartDiameterCm || 220),
        points,
      },
    };
    saveChartMutation.mutate(nextMap);
  };

  const handlePostDipReading = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTankUuid || !openingDip || !closingDip) {
      toast.error("Please select a tank and enter dip readings.");
      return;
    }
    const openVal = parseFloat(openingDip);
    const closeVal = parseFloat(closingDip);
    if (Number.isNaN(openVal) || Number.isNaN(closeVal) || openVal < 0 || closeVal < 0) {
      toast.error("Dip cannot be less than zero.");
      return;
    }
    if (activeDipTank && closeVal > Number(activeDipTank.capacity_liters ?? 0)) {
      toast.error(
        `Dip cannot exceed tank capacity (${Number(activeDipTank.capacity_liters).toLocaleString("en-IN")} L)!`
      );
      return;
    }
    if (Number(waterDipMm || 0) > 0) {
      toast.warning(`Water dip ${waterDipMm} mm detected — drain water before unloading.`);
    }
    postDipReadingMutation.mutate({
      tankUuid: selectedTankUuid,
      data: {
        opening_dip_liters: openVal,
        closing_dip_liters: closeVal,
        reading_date: dipDate,
      },
    });
  };

  // Derive negative stock tanks
  const negativeTanks = tanks?.filter((t) => t.current_stock_liters < 0) || [];

  return (
    <div className="space-y-6">
      {/* Header Add Button & Transfer Button */}
      {isAdminOrManager && (
        <div className="flex flex-wrap justify-end items-center gap-2">
          <Button
            onClick={() => {
              if (!tanks || tanks.length < 2) {
                toast.error("At least 2 fuel tanks are required to perform an inter-tank transfer.");
                return;
              }
              setTransferSourceUuid(tanks[0].uuid);
              setTransferDestUuid(tanks[1]?.uuid || "");
              setTransferDialogOpen(true);
            }}
            variant="outline"
            className="min-h-[44px] sm:min-h-[36px] border-hairline-strong text-ink hover:bg-surface-2 cursor-pointer font-semibold text-xs"
          >
            <ArrowRightLeft size={15} className="mr-2 text-[#2563EB]" /> Inter-Tank Transfer
          </Button>
          <Button
            onClick={() => setTankDialogOpen(true)}
            className="min-h-[44px] sm:min-h-[36px] font-semibold shadow-xs cursor-pointer text-xs"
          >
            <Plus size={16} className="mr-2" /> Add Fuel Tank
          </Button>
        </div>
      )}


      {/* Negative Stock Warning Banner */}
      {negativeTanks.length > 0 && (
        <div className="bg-red-500/10 border border-red-500/20 text-red-500 p-4 rounded-xl flex items-start gap-3 animate-pulse">
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h4 className="text-xs font-bold uppercase tracking-wider font-mono">Negative Stock Alert</h4>
            <p className="text-[11px] opacity-90 leading-relaxed">
              The following tanks have negative stock levels, indicating potential timing/ordering errors in recording physical deliveries:
            </p>
            <ul className="list-disc pl-5 text-[11px] space-y-0.5 font-bold mt-1.5">
              {negativeTanks.map((t) => (
                <li key={t.uuid}>
                  {t.name} ({t.fuel_type}): {t.current_stock_liters.toLocaleString(undefined, { minimumFractionDigits: 1 })} L
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Forecast Run-out Warnings */}
      {forecasts && forecasts.filter(f => f.days_until_empty !== null && f.days_until_empty <= 3.0).length > 0 && (
        <div className="bg-amber-500/10 border border-amber-500/20 text-amber-500 p-4 rounded-xl flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h4 className="text-xs font-bold uppercase tracking-wider font-mono">Run-out Forecast Warning</h4>
            <p className="text-[11px] opacity-90 leading-relaxed">
              The following tanks are projected to run dry within 3 days based on the average daily sales from the past 7 days:
            </p>
            <ul className="list-disc pl-5 text-[11px] space-y-0.5 font-bold mt-1.5">
              {forecasts.filter(f => f.days_until_empty !== null && f.days_until_empty <= 3.0).map(f => (
                <li key={f.tank_uuid}>
                  {f.tank_name} ({f.fuel_type}): Projected empty in <span className="underline font-black">{f.days_until_empty} days</span> (avg daily sales: {Number(f.avg_daily_sales ?? 0).toFixed(1)} L/day)
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Fuel Tanks section */}
      <div className="space-y-3">
        <h3 className="text-xs font-mono uppercase tracking-wider text-ink-muted font-bold flex items-center gap-1.5 px-1">
          <Fuel size={14} className="text-fuel-amber" /> Underground Storage Tanks (UST)
        </h3>
        {tanksLoading ? (
          <div className="py-12 text-center text-xs text-ink-subtle">Loading tanks...</div>
        ) : tanksError ? (
          <div className="py-12 text-center space-y-3">
            <div className="flex items-center justify-center gap-2 text-fuel-amber">
              <AlertTriangle size={16} />
              <p className="text-xs font-semibold">Couldn't load fuel tanks.</p>
            </div>
            <p className="text-[11px] text-ink-subtle max-w-md mx-auto">
              {(tanksErrorObj as any)?.response?.data?.detail ||
                "The server rejected this request. This is a loading error, not a missing setup."}
            </p>
            <button
              type="button"
              onClick={() => refetchTanks()}
              className="bg-fuel-amber hover:bg-fuel-amber/90 text-canvas font-semibold text-xs px-3 py-1.5 rounded cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : tanks && tanks.length > 0 ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {tanks.map((tank) => {
              const shortCode =
                tank.fuel_type === "PETROL"
                  ? "MS"
                  : tank.fuel_type === "DIESEL"
                    ? "HSD"
                    : tank.fuel_type === "SPEED"
                      ? "XP95"
                      : tank.fuel_type;
              const capL = Number(tank.capacity_liters ?? 0);
              const curL = Number(tank.current_stock_liters ?? 0);
              const forecast = forecasts?.find((f) => f.tank_uuid === tank.uuid);
              const daysLeft = forecast ? forecast.days_until_empty : null;
              const avgSales = forecast ? forecast.avg_daily_sales : 0;

              const varianceRow = varianceSummary?.items?.find((i) => i.tank_uuid === tank.uuid);
              const latestDip = dips?.find((d: any) => d.tank_id === tank.id || d.tank_uuid === tank.uuid);
              const rawVar =
                varianceRow?.variance_liters !== null && varianceRow?.variance_liters !== undefined
                  ? Number(varianceRow.variance_liters)
                  : latestDip
                    ? Number(latestDip.variance_liters ?? 0)
                    : null;
              const assessment =
                rawVar !== null
                  ? classifyDipVariance(
                    rawVar,
                    Number(varianceRow?.book_stock ?? curL),
                    tank.fuel_type,
                    varianceSummary?.threshold_percent ?? 0.5
                  )
                  : null;
              const lastDipLabel = latestDip
                ? new Date(latestDip.reading_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })
                : undefined;

              return (
                <div key={tank.uuid} className="space-y-2.5 rounded-[16px] border border-[#D1D5DB] bg-white p-3.5 shadow-2xs flex flex-col justify-between">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#4B5563] truncate">
                        {tank.tally_godown_name ? `Godown: ${tank.tally_godown_name}` : `${shortCode} Underground Tank`}
                      </span>
                      {isAdminOrManager && (
                        <div className="flex items-center gap-1 no-print">
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(tank)}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center text-[#4B5563] hover:text-[#C2410C] hover:bg-[#FFF7ED] rounded-lg transition-colors cursor-pointer"
                            title="Edit Tank"
                          >
                            <Edit size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenDelete(tank)}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center text-[#4B5563] hover:text-[#B91C1C] hover:bg-[#FEE2E2] rounded-lg transition-colors cursor-pointer"
                            title="Delete Tank"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      )}
                    </div>

                    <TankGauge
                      name={tank.name}
                      fuelLabel={shortCode}
                      currentLiters={curL}
                      capacityLiters={capL}
                      daysRemaining={daysLeft}
                      lastDipTime={lastDipLabel}
                      onOrder={
                        isAdminOrManager
                          ? () => navigate(`/dashboard/inventory?tab=deliveries&order_fuel=${tank.fuel_type}`)
                          : undefined
                      }
                      className="border-0 p-0 shadow-none"
                    />

                    {daysLeft !== null && (
                      <div className="text-xs text-[#4B5563] flex justify-between px-1 tabular-nums">
                        <span>Daily sales (7d avg):</span>
                        <span className="font-semibold text-[#111827]">
                          {Number(avgSales ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 1 })} L/day
                        </span>
                      </div>
                    )}

                    {assessment && (
                      <StatusBanner
                        tone={assessment.bannerTone}
                        title={`${assessment.badgeText}: ${assessment.title}`}
                        description={assessment.detail}
                      />
                    )}
                  </div>

                  {isAdminOrManager && (
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#D1D5DB] no-print">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setSelectedTankUuid(tank.uuid);
                          document.getElementById("dipTankSelect")?.focus();
                        }}
                        className="min-h-[44px] rounded-[12px] border-[#D1D5DB] text-xs font-bold text-[#111827] hover:bg-[#FFF7ED] cursor-pointer"
                      >
                        <Calculator size={14} className="mr-1.5 text-[#C2410C]" />
                        Record Dip
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleOpenAddStock(tank)}
                        className="min-h-[44px] rounded-[12px] bg-[#C2410C] hover:bg-[#9A3412] text-white text-xs font-bold cursor-pointer"
                      >
                        <Plus size={14} className="mr-1.5" />
                        Log Tanker
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <Card className="border-dashed border-hairline bg-transparent p-12 text-center flex flex-col items-center">
            <Fuel size={32} className="text-ink-subtle mb-3" />
            <h4 className="text-sm font-bold text-ink mb-1">No Fuel Tanks Configured</h4>
            <p className="text-xs text-ink-subtle mb-4">
              Please configure your underground storage tanks to track daily dip reconciliation.
            </p>
            {isAdminOrManager && (
              <Button
                onClick={() => setTankDialogOpen(true)}
                className="bg-fuel-amber hover:bg-fuel-amber/90 text-canvas text-xs font-bold shadow-md cursor-pointer"
              >
                Add Fuel Tank
              </Button>
            )}
          </Card>
        )}
      </div>

      {/* Form and Log side-by-side */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Form to log dip reading */}
        {isAdminOrManager && tanks && tanks.length > 0 && (
          <Card className="glass border-hairline h-fit">
            <CardHeader className="pb-3 border-b border-hairline">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Ruler size={16} className="text-[#C2410C]" />
                  <div>
                    <CardTitle className="text-sm font-bold text-ink">Dip Entry (cm or Litres)</CardTitle>
                    <CardDescription className="text-[11px] text-ink-subtle">
                      Automatically converts cm → L from calibration chart. Record water dip too.
                    </CardDescription>
                  </div>
                </div>
                {selectedTankUuid && (
                  <button
                    type="button"
                    onClick={handleOpenChartEditor}
                    className="rounded-lg border border-[#D1D5DB] bg-[#FFF7ED] px-2.5 py-1 text-[11px] font-bold text-[#C2410C] hover:bg-[#FFEDD5] cursor-pointer"
                  >
                    Chart Edit
                  </button>
                )}
              </div>
            </CardHeader>
            <form onSubmit={handlePostDipReading} className="p-4 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="dipTankSelect" className="text-xs font-bold text-ink-muted">Select Tank</Label>
                <select
                  id="dipTankSelect"
                  value={selectedTankUuid}
                  onChange={(e) => {
                    const nextUuid = e.target.value;
                    setSelectedTankUuid(nextUuid);
                    const nextTank = tanks.find((t) => t.uuid === nextUuid) ?? null;
                    if (dipEntryMode === "CM" && nextTank) {
                      if (openingDipCm) setOpeningDip(convertCmToLiters(openingDipCm, nextTank));
                      if (closingDipCm) setClosingDip(convertCmToLiters(closingDipCm, nextTank));
                    }
                  }}
                  className="w-full bg-surface-2 border border-hairline rounded-lg outline-none text-sm text-ink px-3 h-10 transition-colors focus:border-[#C2410C]"
                  required
                >
                  <option value="">-- Choose Tank --</option>
                  {tanks.map((t) => (
                    <option key={t.uuid} value={t.uuid}>
                      {t.name} ({t.fuel_type})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="dipDateInput" className="text-xs font-bold text-ink-muted">Date</Label>
                  <Input
                    id="dipDateInput"
                    type="date"
                    value={dipDate}
                    onChange={(e) => setDipDate(e.target.value)}
                    className="bg-surface-2 border-hairline text-xs text-ink h-10"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-ink-muted">Entry Mode</Label>
                  <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#D1D5DB] p-0.5 bg-[#F5F6F8]">
                    <button
                      type="button"
                      onClick={() => setDipEntryMode("CM")}
                      className={`h-9 rounded-md text-xs font-bold cursor-pointer ${dipEntryMode === "CM" ? "bg-[#C2410C] text-white" : "text-[#4B5563]"
                        }`}
                    >
                      Dip (cm)
                    </button>
                    <button
                      type="button"
                      onClick={() => setDipEntryMode("LITERS")}
                      className={`h-9 rounded-md text-xs font-bold cursor-pointer ${dipEntryMode === "LITERS" ? "bg-[#C2410C] text-white" : "text-[#4B5563]"
                        }`}
                    >
                      Litres (L)
                    </button>
                  </div>
                </div>
              </div>

              {dipEntryMode === "CM" && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="openingDipCmInput" className="text-xs font-bold text-ink-muted">
                      Opening Dip (cm)
                    </Label>
                    <Input
                      id="openingDipCmInput"
                      type="number"
                      step="0.1"
                      placeholder="cm"
                      value={openingDipCm}
                      onChange={(e) => {
                        const v = e.target.value;
                        setOpeningDipCm(v);
                        setOpeningDip(convertCmToLiters(v, activeDipTank));
                      }}
                      className="bg-surface-2 border-hairline text-xs text-ink h-10"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="closingDipCmInput" className="text-xs font-bold text-ink-muted">
                      Closing Dip (cm)
                    </Label>
                    <Input
                      id="closingDipCmInput"
                      type="number"
                      step="0.1"
                      placeholder="cm"
                      value={closingDipCm}
                      onChange={(e) => {
                        const v = e.target.value;
                        setClosingDipCm(v);
                        setClosingDip(convertCmToLiters(v, activeDipTank));
                      }}
                      className="bg-surface-2 border-hairline text-xs text-ink h-10"
                    />
                  </div>
                  {activeDipTank && (
                    <p className="col-span-2 text-[11px] text-[#4B5563]">
                      {dipChartsMap[activeDipTank.uuid]?.points?.length
                        ? `Using calibration chart (${dipChartsMap[activeDipTank.uuid].points.length} points) to convert cm to Litres.`
                        : "Chart missing — using cylindrical tank estimate (use Chart Edit to enter your calibration table)."}
                    </p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="openingDipInput" className="text-xs font-bold text-ink-muted">Opening Dip (L)</Label>
                  <Input
                    id="openingDipInput"
                    type="number"
                    step="0.01"
                    placeholder="Liters"
                    value={openingDip}
                    onChange={(e) => setOpeningDip(e.target.value)}
                    className="bg-surface-2 border-hairline text-xs text-ink h-10 font-bold tabular-nums"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="closingDipInput" className="text-xs font-bold text-ink-muted">Closing Dip (L)</Label>
                  <Input
                    id="closingDipInput"
                    type="number"
                    step="0.01"
                    placeholder="Liters"
                    value={closingDip}
                    onChange={(e) => setClosingDip(e.target.value)}
                    className="bg-surface-2 border-hairline text-xs text-ink h-10 font-bold tabular-nums"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="waterDipInput" className="text-xs font-bold text-ink-muted flex items-center gap-1">
                  <Droplets size={13} className="text-[#1D4ED8]" /> Water Dip (mm) — Check Clear (0 mm)
                </Label>
                <Input
                  id="waterDipInput"
                  type="number"
                  step="0.5"
                  min="0"
                  value={waterDipMm}
                  onChange={(e) => setWaterDipMm(e.target.value)}
                  className="bg-surface-2 border-hairline text-xs text-ink h-10 tabular-nums"
                />
              </div>

              {Number(waterDipMm || 0) > 0 && (
                <StatusBanner
                  tone="problem"
                  title={`Water detected (${waterDipMm} mm)!`}
                  description="Drain water from tank and verify deliveries/sales."
                />
              )}

              {activeDipTank && Number(closingDip || 0) > Number(activeDipTank.capacity_liters ?? 0) && (
                <StatusBanner
                  tone="problem"
                  title="Dip exceeds tank capacity — entry blocked"
                  description={`Max capacity is ${Number(activeDipTank.capacity_liters).toLocaleString("en-IN")} L.`}
                />
              )}

              <Button
                type="submit"
                disabled={postDipReadingMutation.isPending}
                className="w-full min-h-[48px] rounded-[12px] bg-[#C2410C] hover:bg-[#9A3412] text-white font-bold text-sm cursor-pointer"
              >
                {postDipReadingMutation.isPending ? "Saving..." : "Save Dip Reading"}
              </Button>
            </form>
          </Card>
        )}

        {/* Reconciliation Log Table */}
        <div className={isAdminOrManager && tanks && tanks.length > 0 ? "lg:col-span-2" : "col-span-full"}>
          <Card className="glass border-hairline">
            <CardHeader className="pb-3 border-b border-hairline">
              <div className="flex items-center gap-2">
                <History size={16} className="text-fuel-amber" />
                <div>
                  <CardTitle className="text-sm font-bold text-ink">Reconciliation & Variance Log</CardTitle>
                  <CardDescription className="text-[11px] text-ink-subtle">
                    Historical audit log comparing sales against physical tank drop volumes.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {dipsLoading ? (
                <div className="p-6 text-center text-xs text-ink-subtle">Loading reconciliation logs...</div>
              ) : dipsError ? (
                <div className="p-12 text-center space-y-3">
                  <div className="flex items-center justify-center gap-2 text-fuel-amber">
                    <AlertTriangle size={16} />
                    <p className="text-xs font-semibold">Couldn't load reconciliation logs.</p>
                  </div>
                  <p className="text-[11px] text-ink-subtle max-w-md mx-auto">
                    {(dipsErrorObj as any)?.response?.data?.detail ||
                      "The server rejected this request. This is a loading error, not a missing setup."}
                  </p>
                  <button
                    type="button"
                    onClick={() => refetchDips()}
                    className="bg-fuel-amber hover:bg-fuel-amber/90 text-canvas font-semibold text-xs px-3 py-1.5 rounded cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              ) : dips && dips.length > 0 ? (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-b border-hairline hover:bg-transparent">
                        <TableHead className="px-5 text-[10px] font-mono uppercase tracking-wider text-ink-subtle">
                          Date
                        </TableHead>
                        <TableHead className="text-[10px] font-mono uppercase tracking-wider text-ink-subtle">
                          Tank (Type)
                        </TableHead>
                        <TableHead className="text-[10px] font-mono uppercase tracking-wider text-ink-subtle">
                          Opening/Closing Dips
                        </TableHead>
                        <TableHead className="text-[10px] font-mono uppercase tracking-wider text-ink-subtle text-right">
                          Dip Drop (Actual Sales)
                        </TableHead>
                        <TableHead className="text-[10px] font-mono uppercase tracking-wider text-ink-subtle text-right">
                          Calculated Sales
                        </TableHead>
                        <TableHead className="text-[10px] font-mono uppercase tracking-wider text-ink-subtle text-right">
                          Variance (L)
                        </TableHead>
                        <TableHead className="px-5 text-[10px] font-mono uppercase tracking-wider text-ink-subtle text-right">
                          Status
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {dips.map((dip) => {
                        const tank = tanks?.find((t) => t.id === dip.tank_id);
                        const tankNameStr = tank ? tank.name : `Tank #${dip.tank_id}`;
                        const fuelTypeStr = tank ? tank.fuel_type : "";

                        const actualSales = Math.max(0, dip.opening_dip_liters - dip.closing_dip_liters);
                        const variance = Number(dip.variance_liters ?? 0);
                        const refStock = Math.max(
                          Number(dip.closing_dip_liters ?? 0),
                          Number(actualSales ?? 0),
                          1
                        );
                        const rowAssess = classifyDipVariance(
                          variance,
                          refStock,
                          fuelTypeStr || tankNameStr,
                          varianceSummary?.threshold_percent ?? 0.5
                        );

                        const statusBadge =
                          rowAssess.severity === "TURANT" ? (
                            <Badge className="text-[10px] px-2 py-0.5 bg-[#FEE2E2] text-[#B91C1C] border border-[#B91C1C]/30 font-bold">
                              {rowAssess.badgeText}
                            </Badge>
                          ) : rowAssess.severity === "DHYAAN" ? (
                            <Badge className="text-[10px] px-2 py-0.5 bg-[#FEF3C7] text-[#92400E] border border-[#92400E]/30 font-bold">
                              {rowAssess.badgeText}
                            </Badge>
                          ) : (
                            <Badge className="text-[10px] px-2 py-0.5 bg-[#DCFCE7] text-[#15803D] border border-[#15803D]/30 font-bold">
                              {rowAssess.badgeText}
                            </Badge>
                          );

                        return (
                          <TableRow key={dip.uuid} className="border-b border-hairline pl-row font-mono">
                            <TableCell className="px-5 text-xs text-ink-muted">
                              {new Date(dip.reading_date).toLocaleDateString("en-IN", { dateStyle: "medium" })}
                            </TableCell>
                            <TableCell className="text-xs font-bold text-ink">
                              {tankNameStr} {fuelTypeStr && (
                                <Badge className="text-[8px] px-1 py-0 ml-1.5 bg-fuel-amber/10 text-fuel-amber border-transparent">
                                  {fuelTypeStr}
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-xs text-ink-muted pl-numeric">
                              {Number(dip.opening_dip_liters ?? 0).toFixed(1)} L → {Number(dip.closing_dip_liters ?? 0).toFixed(1)} L
                            </TableCell>
                            <TableCell className="text-xs text-ink font-semibold text-right pl-numeric">
                              {Number(actualSales ?? 0).toFixed(1)} L
                            </TableCell>
                            <TableCell className="text-xs text-ink-muted text-right pl-numeric">
                              {Number(dip.actual_sales_from_vouchers ?? 0).toFixed(1)} L
                            </TableCell>
                            <TableCell className={`text-xs text-right font-bold pl-numeric ${variance < 0 ? "text-red-500" : "text-blue-500"}`}>
                              {variance > 0 ? "+" : variance < 0 ? "" : " "}{Number(variance ?? 0).toFixed(2)} L
                            </TableCell>
                            <TableCell className="px-5 text-right">
                              {statusBadge}
                            </TableCell>
                          </TableRow>

                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <div className="p-12 text-center text-xs text-ink-subtle italic">
                  No physical dip readings reconciliation logs recorded yet.
                </div>
              )}

            </CardContent>
          </Card>


          {/* Recent Tanker Deliveries (Reversible) */}
          {deliveries.length > 0 && (
            <Card className="glass border-hairline overflow-hidden mt-6">
              <CardHeader className="bg-surface-2/60 border-b border-hairline py-4">
                <CardTitle className="text-sm font-bold text-ink">
                  Recent Tanker Deliveries (Stock & Bank Synced)
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0 overflow-x-auto">
                <Table>
                  <TableHeader className="bg-surface-2/40">
                    <TableRow className="border-hairline">
                      <TableHead className="text-[10px] font-mono uppercase">Date</TableHead>
                      <TableHead className="text-[10px] font-mono uppercase">Invoice</TableHead>
                      <TableHead className="text-[10px] font-mono uppercase text-right">Qty (L)</TableHead>
                      <TableHead className="text-[10px] font-mono uppercase">Mode</TableHead>
                      {isAdminOrManager && (
                        <TableHead className="text-[10px] font-mono uppercase text-right">Action</TableHead>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {deliveries.slice(0, 10).map((d) => (
                      <TableRow key={d.uuid} className="border-hairline text-xs">
                        <TableCell>{d.delivery_date}</TableCell>
                        <TableCell className="font-mono">{d.invoice_number || "—"}</TableCell>
                        <TableCell className="text-right font-mono font-bold">
                          +{Number(d.quantity_liters).toLocaleString("en-IN")} L
                        </TableCell>
                        <TableCell>{d.payment_mode}</TableCell>
                        {isAdminOrManager && (
                          <TableCell className="text-right">
                            <button
                              type="button"
                              disabled={deleteDeliveryMutation.isPending}
                              onClick={() => setReverseDeliveryUuid(d.uuid)}
                              className="text-xs font-semibold text-rose-500 hover:underline cursor-pointer"
                            >
                              Reverse
                            </button>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}

          {/* Inter-Tank Transfers & Decanting Log Card */}
          <Card className="glass border-hairline overflow-hidden mt-6">

            <CardHeader className="bg-surface-2/60 border-b border-hairline py-4">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-sm font-bold text-ink flex items-center gap-2">
                    <ArrowRightLeft size={16} className="text-fuel-amber" /> Inter-Tank Transfers & Decanting Log
                  </CardTitle>
                  <CardDescription className="text-xs text-ink-subtle mt-0.5">
                    History of internal fuel stock transfers between underground storage tanks
                  </CardDescription>
                </div>
                {isAdminOrManager && (
                  <Button
                    onClick={() => {
                      if (!tanks || tanks.length < 2) {
                        toast.error("At least 2 fuel tanks are required to perform an inter-tank transfer.");
                        return;
                      }
                      setTransferSourceUuid(tanks[0].uuid);
                      setTransferDestUuid(tanks[1]?.uuid || "");
                      setTransferDialogOpen(true);
                    }}
                    size="sm"
                    variant="outline"
                    className="border-hairline text-xs font-bold text-ink hover:bg-surface-3 cursor-pointer"
                  >
                    <Plus size={14} className="mr-1" /> New Transfer
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {transfers && transfers.length > 0 ? (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-b border-hairline hover:bg-transparent">
                        <TableHead className="px-5 text-[10px] font-mono uppercase tracking-wider text-ink-subtle">Date</TableHead>
                        <TableHead className="text-[10px] font-mono uppercase tracking-wider text-ink-subtle">Source Tank</TableHead>
                        <TableHead className="text-[10px] font-mono uppercase tracking-wider text-ink-subtle">Destination Tank</TableHead>
                        <TableHead className="text-[10px] font-mono uppercase tracking-wider text-ink-subtle text-right">Volume (L)</TableHead>
                        <TableHead className="text-[10px] font-mono uppercase tracking-wider text-ink-subtle">Reason / Category</TableHead>
                        <TableHead className="px-5 text-[10px] font-mono uppercase tracking-wider text-ink-subtle text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {transfers.map((tr) => (
                        <TableRow key={tr.uuid} className="border-b border-hairline hover:bg-surface-3/35">
                          <TableCell className="px-5 text-xs text-ink-muted">
                            {new Date(tr.transfer_date).toLocaleDateString("en-IN", { dateStyle: "medium" })}
                          </TableCell>
                          <TableCell className="text-xs font-bold text-ink">
                            {tr.source_tank_name}
                          </TableCell>
                          <TableCell className="text-xs font-bold text-ink">
                            {tr.destination_tank_name}
                          </TableCell>
                          <TableCell className="text-xs font-bold text-fuel-amber text-right pl-numeric">
                            {tr.quantity_liters.toLocaleString(undefined, { minimumFractionDigits: 1 })} L
                          </TableCell>
                          <TableCell className="text-xs text-ink-muted">
                            <Badge className="text-[9px] bg-surface-2 text-ink-muted border-hairline">
                              {tr.reason}
                            </Badge>
                            {tr.remarks && <span className="block text-[10px] text-ink-subtle mt-0.5">{tr.remarks}</span>}
                          </TableCell>
                          <TableCell className="px-5 text-right">
                            {isAdminOrManager && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  if (confirm(`Revert transfer of ${tr.quantity_liters}L from ${tr.source_tank_name} to ${tr.destination_tank_name}?`)) {
                                    deleteTransferMutation.mutate(tr.uuid);
                                  }
                                }}
                                disabled={deleteTransferMutation.isPending}
                                className="h-7 text-xs text-red-500 hover:text-red-600 hover:bg-red-500/10 cursor-pointer"
                                title="Revert transfer and restore original stock levels"
                              >
                                Revert
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <div className="p-8 text-center text-xs text-ink-subtle italic">
                  No internal fuel transfers or decanting logs recorded yet.
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Inter-Tank Transfer Dialog */}
      <Dialog open={transferDialogOpen} onOpenChange={setTransferDialogOpen}>
        <DialogContent className="glass border border-hairline sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold tracking-tight text-ink flex items-center gap-2">
              <ArrowRightLeft size={18} className="text-fuel-amber" /> Inter-Tank Fuel Transfer
            </DialogTitle>
            <DialogDescription className="text-xs text-ink-subtle">
              Transfer fuel between underground tanks for decanting, cleaning, or stock balancing without revenue impact.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!transferSourceUuid || !transferDestUuid) {
                toast.error("Please select both source and destination tanks.");
                return;
              }
              if (transferSourceUuid === transferDestUuid) {
                toast.error("Source and destination tanks cannot be the same.");
                return;
              }
              const qty = parseFloat(transferQty);
              if (isNaN(qty) || qty <= 0) {
                toast.error("Please enter a valid transfer volume.");
                return;
              }
              createTransferMutation.mutate({
                source_tank_uuid: transferSourceUuid,
                destination_tank_uuid: transferDestUuid,
                transfer_date: transferDate,
                quantity_liters: qty,
                reason: transferReason,
                remarks: transferRemarks.trim() || undefined,
                ignore_capacity: transferIgnoreCapacity,
              });
            }}
            className="space-y-4 py-2"
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-ink-muted">Source Tank (From)</Label>
                <select
                  value={transferSourceUuid}
                  onChange={(e) => setTransferSourceUuid(e.target.value)}
                  className="w-full bg-surface-2 border border-hairline rounded-md px-3 py-2 text-xs text-ink outline-none"
                  required
                >
                  {tanks?.map((t) => (
                    <option key={t.uuid} value={t.uuid}>
                      {t.name} ({t.fuel_type}) — {Number(t.current_stock_liters ?? 0).toFixed(0)}L available
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-ink-muted">Destination Tank (To)</Label>
                <select
                  value={transferDestUuid}
                  onChange={(e) => setTransferDestUuid(e.target.value)}
                  className="w-full bg-surface-2 border border-hairline rounded-md px-3 py-2 text-xs text-ink outline-none"
                  required
                >
                  {tanks?.map((t) => (
                    <option key={t.uuid} value={t.uuid}>
                      {t.name} ({t.fuel_type}) — Cap: {Number(t.capacity_liters ?? 0).toFixed(0)}L
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-ink-muted">Transfer Date</Label>
                <Input
                  type="date"
                  value={transferDate}
                  onChange={(e) => setTransferDate(e.target.value)}
                  className="bg-surface-2 border-hairline text-xs text-ink"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-ink-muted">Volume (Liters)</Label>
                <Input
                  type="number"
                  step="0.1"
                  placeholder="e.g. 1000.0"
                  value={transferQty}
                  onChange={(e) => setTransferQty(e.target.value)}
                  className="bg-surface-2 border-hairline text-xs text-ink font-semibold"
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-ink-muted">Transfer Reason / Category</Label>
              <select
                value={transferReason}
                onChange={(e) => setTransferReason(e.target.value)}
                className="w-full bg-surface-2 border border-hairline rounded-md px-3 py-2 text-xs text-ink outline-none"
              >
                <option value="Tank Cleaning & Decanting">Tank Cleaning & Decanting</option>
                <option value="Bay Stock Balancing">Bay Stock Balancing</option>
                <option value="Suction Pump Maintenance">Suction Pump Maintenance</option>
                <option value="Delivery Pre-Decanting">Delivery Pre-Decanting</option>
                <option value="General Internal Transfer">General Internal Transfer</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-ink-muted">Remarks <span className="font-normal text-ink-subtle">(optional)</span></Label>
              <Input
                placeholder="e.g. Cleared bottom sludge before new tanker drop"
                value={transferRemarks}
                onChange={(e) => setTransferRemarks(e.target.value)}
                className="bg-surface-2 border-hairline text-xs text-ink"
              />
            </div>

            {/* Live Transfer Stock Impact Preview */}
            {transferSourceUuid && transferDestUuid && parseFloat(transferQty) > 0 && (
              <div className="bg-surface-2/80 border border-hairline p-3 rounded-lg text-xs space-y-1 font-mono">
                <p className="font-bold text-ink text-[11px] uppercase tracking-wider mb-1">Stock Movement Preview:</p>
                {(() => {
                  const srcTank = tanks?.find((t) => t.uuid === transferSourceUuid);
                  const dstTank = tanks?.find((t) => t.uuid === transferDestUuid);
                  const qty = parseFloat(transferQty) || 0;
                  if (!srcTank || !dstTank) return null;
                  const srcStock = Number(srcTank.current_stock_liters ?? 0);
                  const dstStock = Number(dstTank.current_stock_liters ?? 0);
                  const newSrc = srcStock - qty;
                  const newDst = dstStock + qty;
                  return (
                    <>
                      <div className="flex justify-between text-ink-muted">
                        <span>{srcTank.name}:</span>
                        <span>{srcStock.toFixed(1)}L → <strong className={newSrc < 0 ? "text-red-500" : "text-ink"}>{newSrc.toFixed(1)}L</strong></span>
                      </div>
                      <div className="flex justify-between text-ink-muted">
                        <span>{dstTank.name}:</span>
                        <span>{dstStock.toFixed(1)}L → <strong className={newDst > Number(dstTank.capacity_liters ?? 0) ? "text-amber-500" : "text-fuel-amber"}>{newDst.toFixed(1)}L</strong></span>
                      </div>
                    </>
                  );
                })()}
              </div>
            )}

            <DialogFooter className="pt-3 border-t border-hairline">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setTransferDialogOpen(false)}
                className="text-xs h-9 cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={createTransferMutation.isPending}
                className="bg-fuel-amber hover:bg-fuel-amber/90 text-canvas font-bold text-xs h-9 cursor-pointer"
              >
                {createTransferMutation.isPending ? "Recording..." : "Record Transfer"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create Fuel Tank Dialog */}
      <Dialog open={tankDialogOpen} onOpenChange={setTankDialogOpen}>

        <DialogContent className="glass border border-hairline sm:max-w-[450px]">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold tracking-tight text-ink flex items-center gap-2">
              <Fuel size={18} className="text-fuel-amber" /> Create Fuel Tank
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateTank} className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="tankNameInput" className="text-xs font-bold text-ink-muted">Tank Name</Label>
              <Input
                id="tankNameInput"
                placeholder="e.g. Tank A - Diesel Main"
                value={tankName}
                onChange={(e) => setTankName(e.target.value)}
                className="bg-surface-2 border-hairline text-xs text-ink"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="tankFuelTypeSelect" className="text-xs font-bold text-ink-muted">Fuel Type</Label>
                <select
                  id="tankFuelTypeSelect"
                  value={tankFuelType}
                  onChange={(e) => setTankFuelType(e.target.value as FuelType)}
                  className="w-full bg-surface-2 border border-hairline rounded-lg outline-none text-sm text-ink px-3 h-10 transition-colors focus:border-fuel-amber"
                  required
                >
                  <option value="PETROL">PETROL</option>
                  <option value="SPEED">SPEED</option>
                  <option value="DIESEL">DIESEL</option>
                  <option value="LUBRICANT">LUBRICANT</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tankCapacityInput" className="text-xs font-bold text-ink-muted">Capacity (Liters)</Label>
                <Input
                  id="tankCapacityInput"
                  type="number"
                  placeholder="e.g. 20000"
                  value={tankCapacity}
                  onChange={(e) => setTankCapacity(e.target.value)}
                  className="bg-surface-2 border-hairline text-xs text-ink"
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tankInitialStockInput" className="text-xs font-bold text-ink-muted">Initial Stock (Liters)</Label>
              <Input
                id="tankInitialStockInput"
                type="number"
                placeholder="e.g. 15000"
                value={tankInitialStock}
                onChange={(e) => setTankInitialStock(e.target.value)}
                className="bg-surface-2 border-hairline text-xs text-ink"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tankTallyGodownInput" className="text-xs font-bold text-ink-muted">Tally Godown Name <span className="font-normal text-ink-subtle">(optional)</span></Label>
              <Input
                id="tankTallyGodownInput"
                placeholder="e.g. Underground Tank 1"
                value={tallyGodownName}
                onChange={(e) => setTallyGodownName(e.target.value)}
                className="bg-surface-2 border-hairline text-xs text-ink"
              />
            </div>

            <DialogFooter className="pt-3 border-t border-hairline">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setTankDialogOpen(false)}
                className="text-xs h-9 cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={createTankMutation.isPending}
                className="bg-fuel-amber hover:bg-fuel-amber/90 text-canvas font-bold text-xs h-9 cursor-pointer"
              >
                {createTankMutation.isPending ? "Creating..." : "Create Fuel Tank"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MDG 2024 Guided Tanker Checklist & Delivery Modal */}
      <TankerChecklistModal
        open={addStockOpen}
        onOpenChange={setAddStockOpen}
        tanks={tanks ?? []}
        initialTankUuid={stockTank?.uuid}
        loading={createDeliveryMutation.isPending}
        onSubmit={(payload) => {
          const base = {
            delivery_date: payload.deliveryDate,
            invoice_number: payload.invoiceNumber || undefined,
            supplier_name: payload.supplierName || undefined,
            density: payload.observedDensity15c,
            payment_mode: payload.paymentMode,
            bank_account_uuid: payload.bankAccountUuid,
            ignore_capacity: payload.ignoreCapacity,
          };
          if (payload.splits && payload.splits.length > 1) {
            const totalL = payload.splits.reduce((sum, s) => sum + s.quantityLiters, 0);
            createDeliveryMutation.mutate(
              payload.splits.map((s, idx) => ({
                ...base,
                tank_uuid: s.tankUuid,
                quantity_liters: s.quantityLiters,
                procurement_rate: s.procurementRate,
                remarks: `[Split ${idx + 1}/${payload.splits!.length}: ${s.quantityLiters}L of ${totalL}L] ${payload.remarks || ""}`.trim(),
              }))
            );
          } else {
            createDeliveryMutation.mutate([
              {
                ...base,
                tank_uuid: payload.tankUuid,
                quantity_liters: payload.quantityLiters,
                procurement_rate: payload.procurementRate,
                remarks: payload.remarks || undefined,
                dip_before_liters: payload.dipBeforeLiters,
                dip_after_liters: payload.dipAfterLiters,
              },
            ]);
          }
        }}
      />

      {/* Tank Calibration Chart Editor Modal */}
      <Dialog open={chartDialogOpen} onOpenChange={setChartDialogOpen}>
        <DialogContent className="bg-white border border-[#D1D5DB] rounded-[16px] sm:max-w-[460px] p-5">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#111827] flex items-center gap-2">
              <Ruler size={18} className="text-[#C2410C]" />
              Calibration Chart {activeDipTank ? `— ${activeDipTank.name}` : ""}
            </DialogTitle>
            <DialogDescription className="text-xs text-[#4B5563]">
              Enter one <code>cm:liters</code> pair per line (e.g. <code>50:3900</code>). Dip (cm) will convert to Litres automatically.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveCalibrationChart} className="space-y-3">
            <div>
              <Label className="text-xs font-bold text-[#4B5563]">Tank Diameter (cm)</Label>
              <Input
                type="number"
                value={chartDiameterCm}
                onChange={(e) => setChartDiameterCm(e.target.value)}
                className="mt-1 bg-white border-[#D1D5DB] text-sm"
              />
            </div>
            <div>
              <Label className="text-xs font-bold text-[#4B5563]">Dip Table (cm:liters per line)</Label>
              <textarea
                rows={7}
                value={chartText}
                onChange={(e) => setChartText(e.target.value)}
                className="mt-1 w-full rounded-[10px] border border-[#D1D5DB] bg-[#F5F6F8] p-2.5 font-mono text-xs text-[#111827]"
              />
            </div>
            <DialogFooter className="gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setChartDialogOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={saveChartMutation.isPending}
                className="bg-[#C2410C] hover:bg-[#9A3412] text-white font-bold"
              >
                {saveChartMutation.isPending ? "Saving..." : "Save Chart"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Fuel Tank Dialog */}
      <Dialog open={editTankDialogOpen} onOpenChange={setEditTankDialogOpen}>
        <DialogContent className="glass border border-hairline sm:max-w-[450px]">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold tracking-tight text-ink flex items-center gap-2">
              <Fuel size={18} className="text-fuel-amber" /> Edit Fuel Tank
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleUpdateTank} className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="editTankNameInput" className="text-xs font-bold text-ink-muted">Tank Name</Label>
              <Input
                id="editTankNameInput"
                placeholder="e.g. Tank A - Diesel Main"
                value={editTankName}
                onChange={(e) => setEditTankName(e.target.value)}
                className="bg-surface-2 border-hairline text-xs text-ink"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="editTankFuelTypeSelect" className="text-xs font-bold text-ink-muted">Fuel Type</Label>
                <select
                  id="editTankFuelTypeSelect"
                  value={editTankFuelType}
                  onChange={(e) => setEditTankFuelType(e.target.value as FuelType)}
                  className="w-full bg-surface-2 border border-hairline rounded-lg outline-none text-sm text-ink px-3 h-10 transition-colors focus:border-fuel-amber"
                  required
                >
                  <option value="PETROL">PETROL</option>
                  <option value="SPEED">SPEED</option>
                  <option value="DIESEL">DIESEL</option>
                  <option value="LUBRICANT">LUBRICANT</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="editTankCapacityInput" className="text-xs font-bold text-ink-muted">Capacity (Liters)</Label>
                <Input
                  id="editTankCapacityInput"
                  type="number"
                  placeholder="e.g. 20000"
                  value={editTankCapacity}
                  onChange={(e) => setEditTankCapacity(e.target.value)}
                  className="bg-surface-2 border-hairline text-xs text-ink"
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="editTankCurrentStockInput" className="text-xs font-bold text-ink-muted">Current Stock (Liters)</Label>
              <Input
                id="editTankCurrentStockInput"
                type="number"
                placeholder="e.g. 15000"
                value={editTankCurrentStock}
                onChange={(e) => setEditTankCurrentStock(e.target.value)}
                className="bg-surface-2 border-hairline text-xs text-ink"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="editTankTallyGodownInput" className="text-xs font-bold text-ink-muted">Tally Godown Name <span className="font-normal text-ink-subtle">(optional)</span></Label>
              <Input
                id="editTankTallyGodownInput"
                placeholder="e.g. Underground Tank 1"
                value={editTallyGodownName}
                onChange={(e) => setEditTallyGodownName(e.target.value)}
                className="bg-surface-2 border-hairline text-xs text-ink"
              />
            </div>

            {parseFloat(editTankCapacity) < parseFloat(editTankCurrentStock) && (
              <div className="bg-red-500/10 border border-red-500/20 text-red-500 p-2.5 rounded-lg text-[11px] flex items-start gap-2 mt-2">
                <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Capacity Warning</p>
                  <p className="opacity-90">The new capacity is below the current stock level. Please check the stock or verify the ignore checkbox below.</p>
                  <label className="flex items-center gap-1.5 mt-2 font-bold cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={editIgnoreCapacity}
                      onChange={(e) => setEditIgnoreCapacity(e.target.checked)}
                      className="rounded accent-red-500 h-3.5 w-3.5"
                    />
                    Ignore capacity validation (Force save)
                  </label>
                </div>
              </div>
            )}

            <DialogFooter className="pt-3 border-t border-hairline">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setEditTankDialogOpen(false)}
                className="text-xs h-9 cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={updateTankMutation.isPending}
                className="bg-fuel-amber hover:bg-fuel-amber/90 text-canvas font-bold text-xs h-9 cursor-pointer"
              >
                {updateTankMutation.isPending ? "Saving..." : "Save Changes"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Fuel Tank Confirm Dialog */}
      <Dialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <DialogContent className="glass border border-hairline sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-ink flex items-center gap-2">
              <AlertTriangle className="text-red-500" size={16} /> Confirm Deletion
            </DialogTitle>
          </DialogHeader>
          <div className="py-2 text-xs text-ink-muted leading-relaxed">
            Are you sure you want to delete the fuel tank <strong className="text-ink">"{deletingTank?.name}"</strong>?
            <p className="mt-2 text-[11px] text-red-500/90 bg-red-500/5 p-2 rounded border border-red-500/10">
              <strong>Important:</strong> This will disassociate referencing nozzles. Historical delivery and physical dip records will be preserved for audits.
            </p>
          </div>
          <DialogFooter className="pt-3 border-t border-hairline">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setDeleteConfirmOpen(false)}
              className="text-xs h-9 cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleDeleteTank}
              disabled={deleteTankMutation.isPending}
              className="bg-red-500 hover:bg-red-600 text-canvas font-bold text-xs h-9 cursor-pointer"
            >
              {deleteTankMutation.isPending ? "Deleting..." : "Delete Tank"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(reverseDeliveryUuid)}
        onOpenChange={(open) => {
          if (!open) setReverseDeliveryUuid(null);
        }}
        title="Reverse Tanker Delivery"
        description="Reverse this delivery? Tank stock, procurement expense, and any linked bank debit will be rolled back."
        confirmLabel="Reverse Delivery"
        loading={deleteDeliveryMutation.isPending}
        onConfirm={() => {
          if (reverseDeliveryUuid) {
            deleteDeliveryMutation.mutate(reverseDeliveryUuid);
            setReverseDeliveryUuid(null);
          }
        }}
      />
    </div>
  );
}
