import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  Fuel,
  Landmark,
  Lock,
  MessageCircle,
  Minus,
  Plus,
  ReceiptText,
  ShieldCheck,
  Unlock,
} from "lucide-react";

import LoadingState from "@/components/common/LoadingState";
import BankAccountSelect from "@/components/common/BankAccountSelect";
import {
  BigButton,
  ConfirmSheet,
  MoneyText,
  StatusBanner,
} from "@/components/common";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import api from "@/api/client";
import inventoryService from "@/features/inventory/services/inventoryService";
import { pipelineService } from "@/features/pipeline/services/pipelineService";
import voucherService from "@/features/vouchers/services/voucherService";
import { formatWholeCurrency, getTodayDateString } from "@/lib/utils";
import { getWhatsAppShareUrl } from "@/lib/whatsapp";
import dayClosingService from "./services/dayClosingService";

const STEPS = [
  { id: 1, title: "Meter & Dip", icon: Fuel },
  { id: 2, title: "Credit & Slips", icon: ReceiptText },
  { id: 3, title: "UPI, Card & Bank", icon: Landmark },
  { id: 4, title: "Cash Ginti", icon: Banknote },
  { id: 5, title: "Check & Band", icon: ShieldCheck },
] as const;

interface ClosingLocalDraft {
  step?: number;
  nozzleInputs?: Record<string, string>;
  nozzleTesting?: Record<string, string>;
  nozzleInterim6am?: Record<string, string>;
  nozzleRollover?: Record<string, boolean>;
  tankDips?: Record<string, string>;
  skippedSlipsReason?: string;
  upiMachineTotal?: string;
  cardMachineTotal?: string;
  settlementBankUuid?: string;
  cashDepositedToBank?: string;
  notes500?: number;
  notes200?: number;
  notes100?: number;
  notes50?: number;
  notes20?: number;
  notes10?: number;
  coins?: number;
  cashToNextDay?: string;
  closingNotes?: string;
  cashCountSaved?: boolean;
}

function draftStorageKey(pumpUuid: string | null | undefined, dateStr: string): string {
  return `pumpledger_closing_draft_${pumpUuid || "default"}_${dateStr}`;
}

function readLocalDraft(key: string): ClosingLocalDraft {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as ClosingLocalDraft) : {};
  } catch {
    return {};
  }
}

export default function CloseDayWizardPage() {
  const queryClient = useQueryClient();
  const { activePump, hasRole } = useCurrentUser();
  const isAdmin = hasRole("ADMIN");

  const [selectedDate, setSelectedDate] = useState(getTodayDateString());
  const storageKey = draftStorageKey(activePump?.uuid, selectedDate);
  const initialLocal = useMemo(() => readLocalDraft(storageKey), [storageKey]);

  const [step, setStep] = useState<number>(initialLocal.step ?? 1);

  // Step 1: Meters & Dips
  const [nozzleInputs, setNozzleInputs] = useState<Record<string, string>>(
    initialLocal.nozzleInputs ?? {}
  );
  const [nozzleTesting, setNozzleTesting] = useState<Record<string, string>>(
    initialLocal.nozzleTesting ?? {}
  );
  const [nozzleInterim6am, setNozzleInterim6am] = useState<Record<string, string>>(
    initialLocal.nozzleInterim6am ?? {}
  );
  const [nozzleRollover, setNozzleRollover] = useState<Record<string, boolean>>(
    initialLocal.nozzleRollover ?? {}
  );
  const [tankDips, setTankDips] = useState<Record<string, string>>(
    initialLocal.tankDips ?? {}
  );

  // Step 2: Unread slips skip reason
  const [skippedSlipsReason, setSkippedSlipsReason] = useState<string>(
    initialLocal.skippedSlipsReason ?? ""
  );

  // Step 3: UPI / Card machine settlements & Bank deposit
  const [upiMachineTotal, setUpiMachineTotal] = useState<string>(
    initialLocal.upiMachineTotal ?? ""
  );
  const [cardMachineTotal, setCardMachineTotal] = useState<string>(
    initialLocal.cardMachineTotal ?? ""
  );
  const [settlementBankUuid, setSettlementBankUuid] = useState<string>(
    initialLocal.settlementBankUuid ?? ""
  );
  const [cashDepositedToBank, setCashDepositedToBank] = useState<string>(
    initialLocal.cashDepositedToBank ?? "0"
  );

  // Step 4: Blind Cash Ginti
  const [notes500, setNotes500] = useState<number>(initialLocal.notes500 ?? 0);
  const [notes200, setNotes200] = useState<number>(initialLocal.notes200 ?? 0);
  const [notes100, setNotes100] = useState<number>(initialLocal.notes100 ?? 0);
  const [notes50, setNotes50] = useState<number>(initialLocal.notes50 ?? 0);
  const [notes20, setNotes20] = useState<number>(initialLocal.notes20 ?? 0);
  const [notes10, setNotes10] = useState<number>(initialLocal.notes10 ?? 0);
  const [coins, setCoins] = useState<number>(initialLocal.coins ?? 0);
  const [cashToNextDay, setCashToNextDay] = useState<string>(
    initialLocal.cashToNextDay ?? "0"
  );
  const [cashCountSaved, setCashCountSaved] = useState<boolean>(
    initialLocal.cashCountSaved ?? false
  );
  const [closingNotes, setClosingNotes] = useState<string>(
    initialLocal.closingNotes ?? ""
  );

  // Confirmation sheets
  const [confirmLockOpen, setConfirmLockOpen] = useState(false);
  const [confirmReopenOpen, setConfirmReopenOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState("");

  // Restore resumable local draft when switching dates/pumps
  useEffect(() => {
    const restored = readLocalDraft(storageKey);
    setStep(restored.step ?? 1);
    setNozzleInputs(restored.nozzleInputs ?? {});
    setNozzleTesting(restored.nozzleTesting ?? {});
    setNozzleInterim6am(restored.nozzleInterim6am ?? {});
    setNozzleRollover(restored.nozzleRollover ?? {});
    setTankDips(restored.tankDips ?? {});
    setSkippedSlipsReason(restored.skippedSlipsReason ?? "");
    setUpiMachineTotal(restored.upiMachineTotal ?? "");
    setCardMachineTotal(restored.cardMachineTotal ?? "");
    setSettlementBankUuid(restored.settlementBankUuid ?? "");
    setCashDepositedToBank(restored.cashDepositedToBank ?? "0");
    setNotes500(restored.notes500 ?? 0);
    setNotes200(restored.notes200 ?? 0);
    setNotes100(restored.notes100 ?? 0);
    setNotes50(restored.notes50 ?? 0);
    setNotes20(restored.notes20 ?? 0);
    setNotes10(restored.notes10 ?? 0);
    setCoins(restored.coins ?? 0);
    setCashToNextDay(restored.cashToNextDay ?? "0");
    setClosingNotes(restored.closingNotes ?? "");
    setCashCountSaved(restored.cashCountSaved ?? false);
  }, [storageKey]);

  // Save resumable local draft after every edit
  useEffect(() => {
    try {
      const payload: ClosingLocalDraft = {
        step,
        nozzleInputs,
        nozzleTesting,
        nozzleInterim6am,
        nozzleRollover,
        tankDips,
        skippedSlipsReason,
        upiMachineTotal,
        cardMachineTotal,
        settlementBankUuid,
        cashDepositedToBank,
        notes500,
        notes200,
        notes100,
        notes50,
        notes20,
        notes10,
        coins,
        cashToNextDay,
        closingNotes,
        cashCountSaved,
      };
      localStorage.setItem(storageKey, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [
    storageKey,
    step,
    nozzleInputs,
    nozzleTesting,
    nozzleInterim6am,
    nozzleRollover,
    tankDips,
    skippedSlipsReason,
    upiMachineTotal,
    cardMachineTotal,
    settlementBankUuid,
    cashDepositedToBank,
    notes500,
    notes200,
    notes100,
    notes50,
    notes20,
    notes10,
    coins,
    cashToNextDay,
    closingNotes,
    cashCountSaved,
  ]);

  const { data: draft, isLoading: draftLoading, isError: draftError, refetch: refetchDraft } = useQuery({
    queryKey: ["day-closing-draft", selectedDate],
    queryFn: () => dayClosingService.getDraft(selectedDate),
  });

  const { data: snapshot } = useQuery({
    queryKey: ["daily-snapshot", selectedDate],
    queryFn: () => pipelineService.getSnapshot(selectedDate),
  });

  const { data: dayVouchers } = useQuery({
    queryKey: ["closing-day-vouchers", selectedDate],
    queryFn: () =>
      voucherService.getVouchers({
        from_date: selectedDate,
        to_date: selectedDate,
        page_size: 100,
      }),
  });

  const { data: rateAlert } = useQuery({
    queryKey: ["price-6am-alert", selectedDate],
    queryFn: async () => {
      try {
        const res = await api.get<{ has_6am_change?: boolean }>("/v1/price-schedules/6am-alert", {
          params: { target_date: selectedDate },
        });
        return res.data;
      } catch {
        return { has_6am_change: false };
      }
    },
  });

  const rateChangedToday = Boolean(rateAlert?.has_6am_change);

  // Pre-fill server tank dips if not set in local draft
  useEffect(() => {
    if (!draft) return;
    setTankDips((prev) => {
      const next = { ...prev };
      for (const td of draft.tank_dips) {
        if (next[td.tank_uuid] === undefined) {
          next[td.tank_uuid] =
            td.physical_dip !== null
              ? String(td.physical_dip)
              : String(Math.round(td.book_stock));
        }
      }
      return next;
    });
  }, [draft]);

  // Pre-fill denominations from server snapshot only when local count has not started yet
  useEffect(() => {
    if (!snapshot || cashCountSaved) return;
    const d = snapshot.cash_proof.denominations;
    const serverTotal =
      (d?.notes_500 || 0) +
      (d?.notes_200 || 0) +
      (d?.notes_100 || 0) +
      (d?.notes_50 || 0) +
      (d?.notes_20 || 0) +
      (d?.notes_10 || 0) +
      (d?.coins || 0);
    const localSum =
      notes500 + notes200 + notes100 + notes50 + notes20 + notes10 + coins;
    if (d && serverTotal > 0 && localSum === 0) {
      setNotes500(d.notes_500);
      setNotes200(d.notes_200);
      setNotes100(d.notes_100);
      setNotes50(d.notes_50);
      setNotes20(d.notes_20);
      setNotes10(d.notes_10);
      setCoins(d.coins);
      setCashCountSaved(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot]);

  const countedCash = useMemo(
    () =>
      notes500 * 500 +
      notes200 * 200 +
      notes100 * 100 +
      notes50 * 50 +
      notes20 * 20 +
      notes10 * 10 +
      coins,
    [notes500, notes200, notes100, notes50, notes20, notes10, coins]
  );

  const { data: preLock } = useQuery({
    queryKey: ["pre-lock-check", selectedDate, countedCash, cashToNextDay, closingNotes, skippedSlipsReason],
    queryFn: () =>
      pipelineService.getPreLockCheck({
        target_date: selectedDate,
        physical_cash_counted: countedCash,
        cash_to_next_day: Number(cashToNextDay) || 0,
        notes: [closingNotes, skippedSlipsReason ? `Slips later: ${skippedSlipsReason}` : ""]
          .filter(Boolean)
          .join(" | ") || undefined,
      }),
    enabled: step === 5,
  });

  // Live nozzle validation + calculation for Step 1
  const nozzleComputations = useMemo(() => {
    if (!draft) return [];
    return draft.nozzle_lines.map((n) => {
      if (!n.missing_reading && n.closing_reading !== null) {
        return {
          ...n,
          enteredClose: String(n.closing_reading),
          liveLiters: n.sales_liters,
          liveAmount: n.amount,
          blockingError: null as string | null,
        };
      }
      const closeRaw = nozzleInputs[n.nozzle_uuid] ?? "";
      const testVal = Number(nozzleTesting[n.nozzle_uuid] || 0);
      const isRoll = Boolean(nozzleRollover[n.nozzle_uuid]);
      if (closeRaw === "") {
        return {
          ...n,
          enteredClose: "",
          liveLiters: 0,
          liveAmount: 0,
          blockingError: null as string | null,
        };
      }
      const closeNum = Number(closeRaw);
      let blockingError: string | null = null;
      let gross = closeNum - n.opening_reading;
      if (Number.isNaN(closeNum)) {
        blockingError = "Enter a number";
        gross = 0;
      } else if (closeNum < n.opening_reading && !isRoll) {
        blockingError = "⛔ Closing < Opening — check reading or tick Rollover";
      } else if (isRoll && closeNum < n.opening_reading) {
        gross = 1000000 - n.opening_reading + closeNum;
      }
      if (!blockingError && (Number.isNaN(testVal) || testVal < 0)) {
        blockingError = "Testing litres negative nahi ho sakte";
      } else if (!blockingError && testVal > gross) {
        blockingError = "Testing litres total sales se zyada nahi ho sakte";
      }
      const net = blockingError ? 0 : gross - testVal;
      const amt = blockingError ? 0 : net * Number(n.rate || 0);
      return {
        ...n,
        enteredClose: closeRaw,
        liveLiters: net,
        liveAmount: amt,
        blockingError,
      };
    });
  }, [draft, nozzleInputs, nozzleTesting, nozzleRollover]);

  const hasMeterBlockingError = nozzleComputations.some((n) => Boolean(n.blockingError));

  const saveMissingMetersMutation = useMutation({
    mutationFn: async () => {
      if (!draft) return;
      if (hasMeterBlockingError) {
        throw new Error("Fix invalid meter readings before saving.");
      }
      const toSave = nozzleComputations
        .filter((n) => n.missing_reading && n.enteredClose !== "")
        .map((n) => ({
          nozzle_uuid: n.nozzle_uuid,
          opening_reading: n.opening_reading,
          closing_reading: Number(n.enteredClose),
          interim_6am_reading:
            rateChangedToday && nozzleInterim6am[n.nozzle_uuid]
              ? Number(nozzleInterim6am[n.nozzle_uuid])
              : null,
          testing_liters: Number(nozzleTesting[n.nozzle_uuid] || 0),
          is_rollover: Boolean(nozzleRollover[n.nozzle_uuid]),
          return_testing_to_storage: true,
        }));
      if (toSave.length === 0) {
        toast.info("Enter closing reading for at least one nozzle.");
        return;
      }
      await inventoryService.postBulkReadings({
        reading_date: selectedDate,
        readings: toSave,
      });
      toast.success(`${toSave.length} nozzle reading(s) server par save ho gayi!`);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["day-closing-draft", selectedDate] });
      void queryClient.invalidateQueries({ queryKey: ["daily-snapshot", selectedDate] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail || err?.message || "Meters save nahi hue"),
  });

  const lockDayMutation = useMutation({
    mutationFn: async () => {
      const dipMap: Record<string, number> = {};
      for (const [uuid, val] of Object.entries(tankDips)) {
        const num = Number(val);
        if (Number.isFinite(num)) dipMap[uuid] = num;
      }
      const combinedNotes = [
        closingNotes.trim(),
        skippedSlipsReason.trim() ? `Unchecked slips note: ${skippedSlipsReason.trim()}` : "",
      ]
        .filter(Boolean)
        .join(" | ");

      return dayClosingService.closeDay({
        closing_date: selectedDate,
        opening_float: draft?.opening_float ?? 0,
        physical_cash_counted: countedCash,
        cash_to_next_day: Number(cashToNextDay) || 0,
        notes_500: notes500,
        notes_200: notes200,
        notes_100: notes100,
        notes_50: notes50,
        notes_20: notes20,
        notes_10: notes10,
        coins,
        tank_dips: dipMap,
        settlement_bank_account_uuid: settlementBankUuid || null,
        cash_deposited_to_bank: Number(cashDepositedToBank) || 0,
        notes: combinedNotes || null,
      });
    },
    onSuccess: () => {
      setConfirmLockOpen(false);
      try {
        localStorage.removeItem(storageKey);
      } catch {
        // ignore
      }
      toast.success("✓ Aaj ka hisaab band aur lock ho gaya!");
      void queryClient.invalidateQueries({ queryKey: ["day-closing-draft", selectedDate] });
      void queryClient.invalidateQueries({ queryKey: ["daily-snapshot", selectedDate] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail || "Could not lock day closing"),
  });

  const reopenMutation = useMutation({
    mutationFn: async () => {
      if (!draft?.existing_closing_uuid) return;
      if (!reopenReason.trim()) {
        throw new Error("Reopen karne ka reason likhna zaroori hai.");
      }
      return dayClosingService.reopenClosing(draft.existing_closing_uuid, reopenReason.trim());
    },
    onSuccess: () => {
      setConfirmReopenOpen(false);
      setReopenReason("");
      toast.success("Day closing reopened — you can now edit entries.");
      void queryClient.invalidateQueries({ queryKey: ["day-closing-draft", selectedDate] });
      void queryClient.invalidateQueries({ queryKey: ["daily-snapshot", selectedDate] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail || err?.message || "Reopen fail hua"),
  });

  if (draftError) {
    return (
      <div className="max-w-3xl mx-auto space-y-4">
        <StatusBanner
          tone="problem"
          title="Unable to load closing data. Check your server connection."
          action={
            <button
              type="button"
              onClick={() => refetchDraft()}
              className="rounded-lg bg-white border border-[#B91C1C]/35 px-3 py-1.5 text-xs font-bold text-[#B91C1C] cursor-pointer"
            >
              Retry
            </button>
          }
        />
      </div>
    );
  }

  if (draftLoading || !draft) {
    return <LoadingState />;
  }

  const missingCount = draft.nozzle_lines.filter((n) => n.missing_reading).length;

  // Backend single-source expected drawer cash (no independent frontend drift)
  const expectedCashFromBackend =
    snapshot?.cash_proof.expected_drawer_cash !== undefined
      ? snapshot.cash_proof.expected_drawer_cash +
        (snapshot.cash_proof.cash_to_next_day - (Number(cashToNextDay) || 0))
      : null;

  const drawerVariance =
    expectedCashFromBackend !== null ? countedCash - expectedCashFromBackend : null;

  // Step 2 slips: unchecked (PENDING) first
  const dayVouchersList = [...(dayVouchers?.items ?? [])].sort((a, b) => {
    const aPend = a.verification_status === "PENDING" ? 0 : 1;
    const bPend = b.verification_status === "PENDING" ? 0 : 1;
    return aPend - bPend;
  });
  const pendingSlipsCount = dayVouchersList.filter(
    (v) => v.verification_status === "PENDING"
  ).length;
  const step2Blocked = pendingSlipsCount > 0 && !skippedSlipsReason.trim();

  // Plain-language WhatsApp Summary share
  const totalLitersToday = snapshot?.meters.total_liters ?? nozzleComputations.reduce((s, n) => s + n.liveLiters, 0);
  const whatsAppSummaryText = [
    `*${activePump?.name || "PumpLedgerAI"} — Daily Closing (${selectedDate})*`,
    `• Total Sales (Meters): ₹${Math.round(draft.gross_meter_sales).toLocaleString("en-IN")} (${Number(totalLitersToday).toFixed(1)} L)`,
    `• Credit Sales: ₹${Math.round(draft.credit_sales).toLocaleString("en-IN")} (${draft.credit_count} slips)`,
    `• UPI + Card + Bank: ₹${Math.round(draft.upi_sales + draft.card_sales + draft.bank_sales).toLocaleString("en-IN")}`,
    `• Cash Expenses: ₹${Math.round(draft.cash_expenses).toLocaleString("en-IN")}`,
    `• Cash Counted: ₹${Math.round(countedCash).toLocaleString("en-IN")}`,
    expectedCashFromBackend !== null
      ? `• Expected Cash: ₹${Math.round(expectedCashFromBackend).toLocaleString("en-IN")} (Difference: ₹${Math.round(countedCash - expectedCashFromBackend).toLocaleString("en-IN")})`
      : "",
    `Status: ${draft.already_closed ? "CLOSED & LOCKED" : "IN PROGRESS"}`,
  ]
    .filter(Boolean)
    .join("\n");

  const whatsappUrl = getWhatsAppShareUrl(null, whatsAppSummaryText);

  return (
    <div className="space-y-4 max-w-4xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-[#4B5563]">
          Step-by-step closing: Meter, Slips, Digital, Cash Count, Lock
        </p>
        <Input
          type="date"
          value={selectedDate}
          onChange={(e) => setSelectedDate(e.target.value)}
          className="w-40 bg-white"
        />
      </div>

      {/* Draft phone-only indicator */}
      {!draft.already_closed && (
        <StatusBanner
          tone="warning"
          title="Draft saved on this phone only"
          description="Entries stay on this device until you save meters and lock the day on the server."
        />
      )}

      {/* Locked State Banner + WhatsApp Share + Admin-Only Reopen */}
      {draft.already_closed && (
        <div className="rounded-[14px] border border-[#15803D]/35 bg-[#DCFCE7]/40 p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#15803D] text-white">
              <Lock size={20} />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#111827]">
                ✓ {selectedDate} ka hisaab lock hai
              </h2>
              <p className="text-sm text-[#4B5563]">
                Meter Bikri: {formatWholeCurrency(draft.gross_meter_sales)} · Slips:{" "}
                {formatWholeCurrency(draft.total_voucher_sales)}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#15803D] px-4 text-sm font-bold text-white hover:bg-[#166534]"
            >
              <MessageCircle size={16} />
              WhatsApp Share
            </a>
            {isAdmin && draft.existing_closing_uuid && (
              <button
                type="button"
                onClick={() => setConfirmReopenOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#D1D5DB] bg-white px-4 text-sm font-bold text-[#111827] hover:bg-[#F5F6F8] cursor-pointer"
              >
                <Unlock size={15} />
                Reopen (Admin)
              </button>
            )}
          </div>
        </div>
      )}

      {/* 5-Step Progress Bar */}
      <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-3">
        <div className="grid grid-cols-5 gap-1.5">
          {STEPS.map((s) => {
            const Icon = s.icon;
            const active = step === s.id;
            const completed = step > s.id || draft.already_closed;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                className={`flex flex-col sm:flex-row items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-bold transition cursor-pointer min-h-[44px] ${
                  active
                    ? "bg-[#C2410C] text-white"
                    : completed
                      ? "bg-[#DCFCE7] text-[#15803D]"
                      : "bg-[#F5F6F8] text-[#4B5563] hover:text-[#111827]"
                }`}
              >
                <Icon size={15} className="shrink-0" />
                <span className="hidden md:inline truncate">
                  {s.id}. {s.title}
                </span>
                <span className="md:hidden">{s.id}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Step Card */}
      <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-4 sm:p-6 space-y-5">
        {/* STEP 1: METER & DIP */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[20px] font-bold text-[#111827]">1. Meter aur Tank Dip</h2>
                <p className="text-sm text-[#4B5563]">
                  {missingCount === 0
                    ? "Sabhi nozzles ki reading aaj save ho chuki hai."
                    : `${missingCount} nozzle(s) still need a closing reading.`}
                </p>
              </div>
              {missingCount > 0 && (
                <BigButton
                  size="md"
                  loading={saveMissingMetersMutation.isPending}
                  disabled={hasMeterBlockingError}
                  onClick={() => saveMissingMetersMutation.mutate()}
                >
                  Meters Save Karein
                </BigButton>
              )}
            </div>

            {rateChangedToday && (
              <StatusBanner
                tone="info"
                title="Aaj subah 6 baje rate badla tha"
                description="Enter the 6 AM reading for each nozzle so both old and new rate sales are calculated accurately."
              />
            )}

            {hasMeterBlockingError && (
              <StatusBanner
                tone="problem"
                title="Closing reading opening se kam nahi ho sakti."
                description="Recheck reading, or tick Rollover if the meter rolled over."
              />
            )}

            {/* Nozzle Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {nozzleComputations.map((n) => (
                <div
                  key={n.nozzle_uuid}
                  className={`rounded-[14px] border p-4 space-y-3 ${
                    n.blockingError
                      ? "border-[#B91C1C] bg-[#FEE2E2]/40"
                      : "border-[#D1D5DB] bg-[#F9FAFB]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-base font-bold text-[#111827]">{n.nozzle_name}</p>
                      <p className="text-xs text-[#4B5563]">
                        {n.fuel_type} · Rate: ₹{Number(n.rate).toFixed(2)}/L
                      </p>
                    </div>
                    <div className="text-right">
                      <MoneyText value={n.liveLiters} unit="L" size="sm" />
                      <div className="font-bold text-[#111827]">
                        <MoneyText value={n.liveAmount} size="md" />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 text-sm">
                    <div>
                      <Label className="text-xs text-[#4B5563]">Opening (Locked)</Label>
                      <div className="mt-1 h-11 rounded-xl border border-[#D1D5DB] bg-[#F3F4F6] px-3 flex items-center font-bold tabular-nums text-[#111827]">
                        {n.opening_reading.toLocaleString("en-IN")}
                      </div>
                    </div>
                    <div>
                      <Label className="text-xs text-[#111827]">Closing *</Label>
                      {n.missing_reading ? (
                        <Input
                          type="number"
                          step="0.01"
                          placeholder="Enter closing reading"
                          value={n.enteredClose}
                          onChange={(e) =>
                            setNozzleInputs((prev) => ({
                              ...prev,
                              [n.nozzle_uuid]: e.target.value,
                            }))
                          }
                          className="mt-1 h-11 font-bold tabular-nums bg-white"
                        />
                      ) : (
                        <div className="mt-1 h-11 rounded-xl border border-[#15803D]/35 bg-[#DCFCE7]/50 px-3 flex items-center font-bold tabular-nums text-[#15803D]">
                          ✓ {n.closing_reading?.toLocaleString("en-IN")}
                        </div>
                      )}
                    </div>
                  </div>

                  {n.missing_reading && (
                    <div className="grid grid-cols-2 gap-2.5 items-end">
                      <div>
                        <Label className="text-xs text-[#4B5563]">Testing Tel (L)</Label>
                        <Input
                          type="number"
                          step="0.1"
                          min={0}
                          placeholder="0"
                          value={nozzleTesting[n.nozzle_uuid] ?? ""}
                          onChange={(e) =>
                            setNozzleTesting((prev) => ({
                              ...prev,
                              [n.nozzle_uuid]: e.target.value,
                            }))
                          }
                          className="mt-1 h-10 bg-white tabular-nums"
                        />
                      </div>

                      {rateChangedToday ? (
                        <div>
                          <Label className="text-xs text-[#C2410C]">6 AM Reading</Label>
                          <Input
                            type="number"
                            step="0.01"
                            placeholder="6 AM meter"
                            value={nozzleInterim6am[n.nozzle_uuid] ?? ""}
                            onChange={(e) =>
                              setNozzleInterim6am((prev) => ({
                                ...prev,
                                [n.nozzle_uuid]: e.target.value,
                              }))
                            }
                            className="mt-1 h-10 bg-white tabular-nums"
                          />
                        </div>
                      ) : (
                        <label className="flex items-center gap-2 text-xs font-semibold text-[#4B5563] pb-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(nozzleRollover[n.nozzle_uuid])}
                            onChange={(e) =>
                              setNozzleRollover((prev) => ({
                                ...prev,
                                [n.nozzle_uuid]: e.target.checked,
                              }))
                            }
                            className="h-4 w-4 accent-[#C2410C]"
                          />
                          <span>Meter Rollover / Badla</span>
                        </label>
                      )}
                    </div>
                  )}

                  {n.blockingError && (
                    <p className="text-xs font-bold text-[#B91C1C]">{n.blockingError}</p>
                  )}
                </div>
              ))}
            </div>

            {/* Tank Dips */}
            <div className="space-y-2 pt-2 border-t border-[#E5E7EB]">
              <h3 className="text-sm font-bold text-[#111827]">Tank dip (litres)</h3>
              {draft.tank_dips.length === 0 ? (
                <div className="rounded-xl border border-[#D1D5DB] bg-white p-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-[#4B5563]">
                    No fuel tanks configured yet.
                  </p>
                  <Link
                    to="/dashboard/inventory"
                    className="inline-flex min-h-[44px] items-center rounded-xl border border-[#D1D5DB] bg-white px-3.5 text-sm font-semibold text-[#111827] hover:bg-[#F5F6F8]"
                  >
                    Set up tanks
                  </Link>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {draft.tank_dips.map((td) => (
                    <div
                      key={td.tank_uuid}
                      className="rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-[#111827]">{td.tank_name}</span>
                        <span className="text-[#4B5563] tabular-nums">
                          Book: {Math.round(td.book_stock).toLocaleString("en-IN")} L
                        </span>
                      </div>
                      <Input
                        type="number"
                        value={tankDips[td.tank_uuid] ?? ""}
                        onChange={(e) =>
                          setTankDips((prev) => ({ ...prev, [td.tank_uuid]: e.target.value }))
                        }
                        placeholder="Physical Dip (L)"
                        className="h-10 bg-white tabular-nums"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* STEP 2: UDHAAR & SLIPS */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[20px] font-bold text-[#111827]">2. Credit &amp; Slips Check</h2>
                <p className="text-sm text-[#4B5563]">
                  Unchecked slips appear first. Verify all slips or enter a &quot;Review Later&quot; reason.
                </p>
              </div>
              <Link to="/dashboard/slips?tab=list">
                <BigButton variant="secondary" size="md">
                  Open Slips
                </BigButton>
              </Link>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] p-3">
                <p className="text-xs text-[#4B5563]">Total Meter Bikri</p>
                <MoneyText value={draft.gross_meter_sales} size="kpi" />
              </div>
              <div className="rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] p-3">
                <p className="text-xs text-[#4B5563]">Credit Sales</p>
                <MoneyText value={draft.credit_sales} size="kpi" />
                <p className="text-xs text-[#4B5563]">{draft.credit_count} slips</p>
              </div>
              <div className="rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] p-3">
                <p className="text-xs text-[#4B5563]">Digital Slips (UPI/Card)</p>
                <MoneyText value={draft.upi_sales + draft.card_sales + draft.bank_sales} size="kpi" />
                <p className="text-xs text-[#4B5563]">{draft.upi_count + draft.card_count} slips</p>
              </div>
              <div className="rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] p-3">
                <p className="text-xs text-[#4B5563]">Unchecked Slips</p>
                <p
                  className={`text-[28px] font-bold tabular-nums ${
                    pendingSlipsCount > 0 ? "text-[#92400E]" : "text-[#15803D]"
                  }`}
                >
                  {pendingSlipsCount}
                </p>
              </div>
            </div>

            {pendingSlipsCount > 0 && (
              <div className="rounded-[14px] border border-[#92400E]/35 bg-[#FEF3C7] p-4 space-y-2.5">
                <p className="text-sm font-bold text-[#92400E]">
                  ⚠ {pendingSlipsCount} slip(s) abhi check nahi hui hain
                </p>
                <p className="text-xs text-[#92400E]">
                  To proceed, verify these in Slips or enter a &quot;Review Later&quot; reason:
                </p>
                <Input
                  value={skippedSlipsReason}
                  onChange={(e) => setSkippedSlipsReason(e.target.value)}
                  placeholder="Baad mein check karne ka reason likhein (e.g. Owner kal verify karega)"
                  className="bg-white h-11"
                />
              </div>
            )}

            <div className="divide-y divide-[#E5E7EB] rounded-xl border border-[#D1D5DB] overflow-hidden">
              {dayVouchersList.length === 0 ? (
                <p className="p-4 text-sm text-[#4B5563]">Aaj ki koi slip entry nahi mili.</p>
              ) : (
                dayVouchersList.slice(0, 12).map((v) => {
                  const isPending = v.verification_status === "PENDING";
                  return (
                    <div
                      key={v.uuid}
                      className={`px-4 py-3 flex items-center justify-between gap-3 ${
                        isPending ? "bg-[#FEF3C7]/45" : "bg-white"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#111827] truncate">
                          {v.customer_name || v.vehicle_number || v.invoice_number}
                        </p>
                        <p className="text-xs text-[#4B5563]">
                          {v.payment_mode} · {Number(v.quantity_liters).toFixed(1)} L
                        </p>
                      </div>
                      <div className="text-right shrink-0 flex items-center gap-2.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                            isPending
                              ? "bg-[#FEF3C7] text-[#92400E]"
                              : "bg-[#DCFCE7] text-[#15803D]"
                          }`}
                        >
                          {isPending ? "⚠ Please Check" : "✓ Checked"}
                        </span>
                        <MoneyText value={v.total_amount} size="md" />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* STEP 3: UPI, CARD & EXPENSES */}
        {step === 3 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-[20px] font-bold text-[#111827]">3. UPI, Card, Kharcha aur Bank</h2>
              <p className="text-sm text-[#4B5563]">
                Enter machine settlement totals and check any difference.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-[14px] border border-[#D1D5DB] bg-[#F9FAFB] p-4 space-y-2">
                {(() => {
                  const hasUpi =
                    draft.upi_sales !== null &&
                    draft.upi_sales !== undefined &&
                    Number.isFinite(Number(draft.upi_sales));
                  const upiVal = hasUpi ? Number(draft.upi_sales) : null;
                  return (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-[#111827]">UPI Entries</span>
                        <MoneyText value={upiVal} size="md" />
                      </div>
                      {!hasUpi && (
                        <p className="text-xs text-[#4B5563]">
                          UPI entries total not available yet.
                        </p>
                      )}
                      <Label className="text-xs text-[#4B5563]">Machine / QR Settlement Total (₹)</Label>
                      <Input
                        type="number"
                        placeholder={upiVal !== null ? String(Math.round(upiVal)) : "Enter UPI settlement total"}
                        value={upiMachineTotal}
                        onChange={(e) => setUpiMachineTotal(e.target.value)}
                        className="bg-white h-11 tabular-nums font-bold"
                      />
                      {upiVal !== null && upiMachineTotal !== "" && (
                        <p className="text-xs font-semibold text-[#92400E] tabular-nums">
                          Machine Difference: {formatWholeCurrency(Number(upiMachineTotal) - upiVal)}
                        </p>
                      )}
                    </>
                  );
                })()}
              </div>

              <div className="rounded-[14px] border border-[#D1D5DB] bg-[#F9FAFB] p-4 space-y-2">
                {(() => {
                  const hasCard =
                    draft.card_sales !== null &&
                    draft.card_sales !== undefined &&
                    Number.isFinite(Number(draft.card_sales));
                  const hasBank =
                    draft.bank_sales !== null &&
                    draft.bank_sales !== undefined &&
                    Number.isFinite(Number(draft.bank_sales));
                  const hasCardOrBank = hasCard || hasBank;
                  const cardBankVal = hasCardOrBank
                    ? (hasCard ? Number(draft.card_sales) : 0) + (hasBank ? Number(draft.bank_sales) : 0)
                    : null;
                  return (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-[#111827]">Card / Bank Entries</span>
                        <MoneyText value={cardBankVal} size="md" />
                      </div>
                      {!hasCardOrBank && (
                        <p className="text-xs text-[#4B5563]">
                          Card / bank entries total not available yet.
                        </p>
                      )}
                      <Label className="text-xs text-[#4B5563]">EDC Swipe Batch Total (₹)</Label>
                      <Input
                        type="number"
                        placeholder={cardBankVal !== null ? String(Math.round(cardBankVal)) : "Enter EDC swipe total"}
                        value={cardMachineTotal}
                        onChange={(e) => setCardMachineTotal(e.target.value)}
                        className="bg-white h-11 tabular-nums font-bold"
                      />
                      {cardBankVal !== null && cardMachineTotal !== "" && (
                        <p className="text-xs font-semibold text-[#92400E] tabular-nums">
                          Machine Difference:{" "}
                          {formatWholeCurrency(Number(cardMachineTotal) - cardBankVal)}
                        </p>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-xl border border-[#D1D5DB] bg-white p-3">
                <p className="text-xs text-[#4B5563]">Cash Kharcha (Expenses)</p>
                <MoneyText value={draft.cash_expenses} size="kpi" />
              </div>
              <div className="space-y-1.5">
                <Label>Bank Account (Deposit / UPI Sync)</Label>
                <BankAccountSelect
                  value={settlementBankUuid}
                  onChange={setSettlementBankUuid}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Bank mein Cash Jama (₹)</Label>
                <Input
                  type="number"
                  min={0}
                  value={cashDepositedToBank}
                  onChange={(e) => setCashDepositedToBank(e.target.value)}
                  className="h-11 bg-white tabular-nums"
                />
              </div>
            </div>
          </div>
        )}

        {/* STEP 4: BLIND CASH GINTI */}
        {step === 4 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[20px] font-bold text-[#111827]">4. Cash Ginti (Blind Count)</h2>
                <p className="text-sm text-[#4B5563]">
                  Count notes and coins first. Expected cash is revealed only after saving the count.
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs font-semibold text-[#4B5563]">Abhi Tak Ginti</p>
                <MoneyText value={countedCash} size="closing" />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {[
                { label: "₹500 Note", val: notes500, set: setNotes500, mult: 500 },
                { label: "₹200 Note", val: notes200, set: setNotes200, mult: 200 },
                { label: "₹100 Note", val: notes100, set: setNotes100, mult: 100 },
                { label: "₹50 Note", val: notes50, set: setNotes50, mult: 50 },
                { label: "₹20 Note", val: notes20, set: setNotes20, mult: 20 },
                { label: "₹10 Note", val: notes10, set: setNotes10, mult: 10 },
                { label: "Coins / Chhutta (₹)", val: coins, set: setCoins, mult: 1 },
              ].map((d) => (
                <div
                  key={d.label}
                  className="rounded-[14px] border border-[#D1D5DB] bg-[#F9FAFB] p-3 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <Label className="text-sm font-bold text-[#111827]">{d.label}</Label>
                    <span className="text-xs font-bold text-[#4B5563] tabular-nums">
                      = {formatWholeCurrency(d.val * d.mult)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={cashCountSaved}
                      onClick={() => d.set(Math.max(0, d.val - 1))}
                      aria-label={`Decrease ${d.label}`}
                      className="h-11 w-11 rounded-xl border border-[#D1D5DB] bg-white flex items-center justify-center cursor-pointer disabled:opacity-40"
                    >
                      <Minus size={16} />
                    </button>
                    <Input
                      type="number"
                      min={0}
                      disabled={cashCountSaved}
                      aria-label={d.label}
                      value={d.val}
                      onChange={(e) => d.set(Math.max(0, Number(e.target.value) || 0))}
                      className="h-11 text-center text-base font-bold bg-white tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={cashCountSaved}
                      onClick={() => d.set(d.val + 1)}
                      aria-label={`Increase ${d.label}`}
                      className="h-11 w-11 rounded-xl border border-[#D1D5DB] bg-white flex items-center justify-center cursor-pointer disabled:opacity-40"
                    >
                      <Plus size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end pt-2">
              <div className="space-y-1.5">
                <Label>Kal ke liye Drawer Float (₹)</Label>
                <Input
                  type="number"
                  min={0}
                  disabled={cashCountSaved}
                  value={cashToNextDay}
                  onChange={(e) => setCashToNextDay(e.target.value)}
                  className="h-12 bg-white text-base font-bold tabular-nums"
                />
              </div>

              <div className="flex gap-2">
                {!cashCountSaved ? (
                  <BigButton
                    variant="primary"
                    fullWidth
                    onClick={() => setCashCountSaved(true)}
                  >
                    Save Cash Count
                  </BigButton>
                ) : (
                  <BigButton
                    variant="secondary"
                    fullWidth
                    onClick={() => setCashCountSaved(false)}
                  >
                    Recount Cash
                  </BigButton>
                )}
              </div>
            </div>

            {/* Expected cash & variance revealed ONLY after saving blind count */}
            {cashCountSaved && expectedCashFromBackend !== null && (
              <div className="space-y-3 pt-2">
                <div className="grid grid-cols-3 gap-3 rounded-[14px] border border-[#D1D5DB] bg-[#F5F6F8] p-4">
                  <div>
                    <p className="text-xs text-[#4B5563]">Expected Cash</p>
                    <MoneyText value={expectedCashFromBackend} size="kpi" />
                  </div>
                  <div>
                    <p className="text-xs text-[#4B5563]">Counted</p>
                    <MoneyText value={countedCash} size="kpi" />
                  </div>
                  <div>
                    <p className="text-xs text-[#4B5563]">Difference</p>
                    <MoneyText value={drawerVariance} size="kpi" colorBySign />
                  </div>
                </div>

                {draft?.staff_cash_summary && draft.staff_cash_summary.length > 0 && (
                  <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-3 space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wide text-[#4B5563]">
                      Attendant Cash Check
                    </p>
                    <div className="divide-y divide-[#E5E7EB]">
                      {draft.staff_cash_summary.map((s) => (
                        <div key={s.employee_uuid} className="py-2 flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#111827] truncate">{s.full_name}</span>
                          <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
                            <span className="text-[#4B5563]">
                              Exp: <strong className="text-[#111827]">{formatWholeCurrency(s.expected_cash)}</strong>
                            </span>
                            <span className="text-[#4B5563]">
                              Counted:{" "}
                              <strong className="text-[#111827]">
                                {s.counted_cash !== null ? formatWholeCurrency(s.counted_cash) : "Pending"}
                              </strong>
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {drawerVariance !== null && Math.abs(drawerVariance) <= 50 ? (
                  <StatusBanner tone="good" title="Cash count matches expected cash." />
                ) : (
                  <div className="space-y-2">
                    <StatusBanner
                      tone={drawerVariance !== null && drawerVariance < 0 ? "problem" : "warning"}
                      title={
                        drawerVariance !== null && drawerVariance < 0
                          ? `${formatWholeCurrency(Math.abs(drawerVariance))} short. Recount or enter a reason.`
                          : `${formatWholeCurrency(Math.abs(drawerVariance ?? 0))} excess. Recount or enter a reason.`
                      }
                    />
                    <Input
                      value={closingNotes}
                      onChange={(e) => setClosingNotes(e.target.value)}
                      placeholder="Enter reason / staff note (never auto-assigned to staff)..."
                      className="h-11 bg-white"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* STEP 5: PRE-LOCK CHECK, WATERFALL SUMMARY, LOCK & WHATSAPP */}
        {step === 5 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-[20px] font-bold text-[#111827]">5. Final Check &amp; Close Day</h2>
              <p className="text-sm text-[#4B5563]">
                Verify the server calculation and lock the day.
              </p>
            </div>

            {/* Backend Cash Waterfall */}
            {snapshot && (
              <div className="rounded-[14px] border border-[#D1D5DB] bg-[#F9FAFB] p-4 space-y-2 text-sm">
                <h3 className="font-bold text-[#111827] mb-2">Expected Cash Equation (Backend)</h3>
                {[
                  { label: "+ Opening Float", val: snapshot.cash_proof.opening_float },
                  { label: "+ Cash Fuel + Unbilled Meter Sales", val: snapshot.cash_proof.cash_fuel_sales },
                  { label: "+ Other Cash Income", val: snapshot.cash_proof.cash_other_income },
                  { label: "+ Credit Collections (Cash only)", val: snapshot.cash_proof.cash_payments_received },
                  { label: "− Cash Expenses", val: -snapshot.cash_proof.cash_expenses },
                  { label: "− Cash Deposited to Bank", val: -snapshot.cash_proof.cash_bank_deposits },
                  { label: "− Float for Tomorrow", val: -(Number(cashToNextDay) || 0) },
                ].map((row) => (
                  <div key={row.label} className="flex items-center justify-between">
                    <span className="text-[#4B5563]">{row.label}</span>
                    <span className="font-semibold tabular-nums text-[#111827]">
                      {formatWholeCurrency(row.val)}
                    </span>
                  </div>
                ))}
                <div className="border-t border-[#D1D5DB] pt-2 mt-2 flex items-center justify-between text-base font-bold">
                  <span>= Expected Drawer Cash</span>
                  <MoneyText value={expectedCashFromBackend} size="kpi" />
                </div>
                <p className="text-xs text-[#4B5563] pt-1">
                  Note: UPI + Card dues recovery ({formatWholeCurrency(snapshot.digital_collections.credit_payments_digital)}) goes directly to bank and is not subtracted twice.
                </p>
              </div>
            )}

            {/* /pipeline/pre-lock-check gates */}
            <div className="space-y-2">
              {(preLock?.checkpoints ?? []).map((cp) => (
                <StatusBanner
                  key={cp.id}
                  tone={cp.passed ? "good" : "problem"}
                  title={cp.title}
                  description={cp.detail}
                />
              ))}
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <BigButton
                variant="good"
                fullWidth
                disabled={draft.already_closed || lockDayMutation.isPending}
                onClick={() => setConfirmLockOpen(true)}
                icon={<Lock size={20} />}
              >
                {draft.already_closed ? "Day Locked" : "Close & Lock Day"}
              </BigButton>

              <a
                href={whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="sm:w-64"
              >
                <BigButton variant="secondary" fullWidth icon={<MessageCircle size={20} />}>
                  WhatsApp Share
                </BigButton>
              </a>
            </div>
          </div>
        )}

        {/* Footer Nav */}
        <div className="flex items-center justify-between pt-4 border-t border-[#E5E7EB]">
          <BigButton
            variant="secondary"
            size="md"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            icon={<ArrowLeft size={16} />}
            className="whitespace-nowrap shrink-0"
          >
            Previous
          </BigButton>
          <span className="text-sm font-semibold text-[#4B5563] whitespace-nowrap">
            Step {step} / {STEPS.length}
          </span>
          <BigButton
            variant="primary"
            size="md"
            disabled={
              step === STEPS.length ||
              (step === 1 && hasMeterBlockingError) ||
              (step === 2 && step2Blocked) ||
              (step === 4 && !cashCountSaved)
            }
            onClick={() => setStep((s) => Math.min(STEPS.length, s + 1))}
            className="whitespace-nowrap shrink-0"
          >
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span>Next</span>
              <ArrowRight size={16} />
            </span>
          </BigButton>
        </div>
      </div>

      {/* Confirm Lock Sheet */}
      <ConfirmSheet
        open={confirmLockOpen}
        onOpenChange={setConfirmLockOpen}
        title="Close and lock the day?"
        description={`Tarikh ${selectedDate}: Ginti ${formatWholeCurrency(countedCash)}${
          expectedCashFromBackend !== null
            ? ` · Expected ${formatWholeCurrency(expectedCashFromBackend)}`
            : ""
        }`}
        consequenceNote="Lock karne ke baad is tarikh ki nayi entry band ho jayegi. Dubara kholna sirf Admin reason dekar kar sakta hai."
        tone={drawerVariance !== null && Math.abs(drawerVariance) > 50 ? "warning" : "good"}
        confirmLabel="Close & Lock Day"
        loading={lockDayMutation.isPending}
        onConfirm={() => lockDayMutation.mutate()}
      />

      {/* Admin-Only Reopen Sheet */}
      <ConfirmSheet
        open={confirmReopenOpen}
        onOpenChange={setConfirmReopenOpen}
        title="Reopen closed day (Admin)?"
        description="Bank sync and auto-cash entries will be reversed so you can make corrections."
        consequenceNote="Be sure to verify next day's opening float and meter readings."
        tone="warning"
        confirmLabel="Reopen Karein"
        loading={reopenMutation.isPending}
        onConfirm={() => reopenMutation.mutate()}
      >
        <div className="pt-1 space-y-1.5">
          <Label>Reopen ka Reason *</Label>
          <Input
            value={reopenReason}
            onChange={(e) => setReopenReason(e.target.value)}
            placeholder="e.g. Missed credit slip / meter correction"
            className="h-11 bg-white"
          />
        </div>
      </ConfirmSheet>
    </div>
  );
}
