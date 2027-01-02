import React, { useState, useEffect, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import BankAccountSelect from "@/components/common/BankAccountSelect";
import UpiCollectionBreakdown from "@/components/common/UpiCollectionBreakdown";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  BookOpen,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Image as ImageIcon,
  Lock,
  Maximize2,
  MessageCircle,
  Minimize2,
  MoreVertical,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  RotateCw,
  Save,
  Sparkles,
  Trash2,
  TrendingUp,
  Unlock,
} from "lucide-react";
import { useLanguage } from "@/i18n/LanguageContext";
import { useWorkingDate } from "@/lib/workingDate";
import { toast } from "sonner";
import { pipelineService } from "@/features/pipeline/services/pipelineService";
import { useVoucherList } from "@/features/vouchers/hooks/useVoucherList";
import voucherService from "@/features/vouchers/services/voucherService";
import customerService from "@/features/customers/services/customerService";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import inventoryService from "@/features/inventory/services/inventoryService";
import paymentService from "@/features/payments/services/paymentService";
import incomeService from "@/features/income/services/incomeService";
import dayClosingService from "@/features/day-closing/services/dayClosingService";
import bankAccountService from "@/features/admin/services/bankAccountService";
import staffService from "@/features/staff/services/staffService";
import ledgerService from "@/features/ledger/services/ledgerService";
import type { FuelType, PaymentMode as VoucherPaymentMode, Voucher } from "@/types/voucher";
import VoucherDialog from "@/features/vouchers/components/VoucherDialog";
import InvoiceImageDialog from "@/features/vouchers/components/InvoiceImageDialog";
import { invoiceImageUrl } from "@/features/vouchers/utils/invoiceImage";
import { formatCurrency } from "@/lib/utils";
import { getWhatsAppShareUrl } from "@/lib/whatsapp";
import { ResponsiveSheet } from "@/components/common/ResponsiveSheet";
import { StatusBadge } from "@/components/common/StatusBadge";
import api from "@/api/client";

const DENOMINATIONS = [
  { value: 500, key: "n500" },
  { value: 200, key: "n200" },
  { value: 100, key: "n100" },
  { value: 50, key: "n50" },
  { value: 20, key: "n20" },
  { value: 10, key: "n10" },
] as const;

type LeftEntryMode =
  | "CREDIT"
  | "CASH"
  | "INC_CASH"
  | "UPI"
  | "CARD"
  | "BANK"
  | "BPCL"
  | "FUEL_EXP"
  | "EXP_CASH"
  | "EXP_BANK"
  | "LEND_CASH";

const DEFAULT_FUEL_TESTING: Record<"DIESEL" | "PETROL" | "SPEED", number> = {
  DIESEL: 20,
  PETROL: 30,
  SPEED: 20,
};

type RightEntryMode = "INCOME" | "LEND_CASH";

function formatLedgerAmount(val: number): string {
  const safeVal = Number(val) || 0;
  const base = Math.floor(safeVal);
  const paise = Math.round((safeVal - base) * 100);
  const paiseStr = paise === 0 ? "00" : paise.toString().padStart(2, "0");
  return `${base.toLocaleString("en-IN")}=${paiseStr}`;
}

function fmtTrim(n: number): string {
  return Number(n.toFixed(2)).toString();
}

interface NozzleDraftItem {
  opening: string;
  openingEdited?: boolean;
  closing: string;
  net: string;
  interim6am: string;
  testing: string;
}

export default function RegisterPage() {
  const { user, activePump, hasRole } = useCurrentUser();
  const { t } = useLanguage();
  const isAdmin = hasRole("ADMIN");
  const canManageSlips = hasRole("ADMIN", "MANAGER");
  const isOperator = user?.role === "OPERATOR";
  const [editingVoucher, setEditingVoucher] = useState<Voucher | null>(null);
  const [imageVoucher, setImageVoucher] = useState<Voucher | null>(null);
  const [upiSheetOpen, setUpiSheetOpen] = useState(false);
  const [newUpiEntryDesc, setNewUpiEntryDesc] = useState("");
  const [newUpiEntryAmt, setNewUpiEntryAmt] = useState("");
  const [newUpiEntryAccountUuid, setNewUpiEntryAccountUuid] = useState("");
  const [directUpiDrafts, setDirectUpiDrafts] = useState<
    Record<string, { qty: string; amt: string }>
  >({});
  const posDefaultBankKey = `pos_default_bank_${activePump?.uuid || "default"}`;
  const [leftDirectBankUuid, setLeftDirectBankUuid] = useState(() => {
    try {
      return localStorage.getItem(`pos_default_bank_${activePump?.uuid || "default"}`) || "";
    } catch {
      return "";
    }
  });
  const selectPosBank = (uuid: string) => {
    setLeftDirectBankUuid(uuid);
    try {
      if (uuid) localStorage.setItem(posDefaultBankKey, uuid);
      else localStorage.removeItem(posDefaultBankKey);
    } catch {
      // ignore
    }
  };
  const [directBankDraft, setDirectBankDraft] = useState({
    label: "",
    qty: "",
    amt: "",
  });
  const [leftFuelExpEmpUuid, setLeftFuelExpEmpUuid] = useState("");
  const [leftVehicle, setLeftVehicle] = useState("");
  const [newUpiAccName, setNewUpiAccName] = useState("");
  const [newUpiAccProvider, setNewUpiAccProvider] = useState("PHONEPE");
  const [newUpiAccId, setNewUpiAccId] = useState("");
  const [newUpiAccBankUuid, setNewUpiAccBankUuid] = useState("");
  const [newUpiPayCustUuid, setNewUpiPayCustUuid] = useState("");
  const [newUpiPayAmt, setNewUpiPayAmt] = useState("");
  const [newUpiPayHandleUuid, setNewUpiPayHandleUuid] = useState("");
  const queryClient = useQueryClient();
  const stationName = activePump?.name || "Shree Petroleum";

  const [date, setDate] = useWorkingDate();
  const [isFlipping, setIsFlipping] = useState(false);
  const [flipDirection, setFlipDirection] = useState<"next" | "prev" | null>(null);
  const [mobileBookView, setMobileBookView] = useState<"cards" | "right" | "left" | "book">("book");
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [isBookFullscreen, setIsBookFullscreen] = useState(false);
  const [isRegisterMinimized, setIsRegisterMinimized] = useState(false);
  const [isRotatedLandscape, setIsRotatedLandscape] = useState(false);
  const [fitToScreen, setFitToScreen] = useState(true);
  const bookShellRef = useRef<HTMLDivElement | null>(null);
  const [fsViewport, setFsViewport] = useState(() => ({
    w: typeof window !== "undefined" ? window.innerWidth : 1024,
    h: typeof window !== "undefined" ? window.innerHeight : 768,
  }));
  const [showStructuredForm, setShowStructuredForm] = useState(true);
  const [structuredTab, setStructuredTab] = useState<"meters" | "entries" | "cash">("meters");
  const [mobileStep, setMobileStep] = useState<1 | 2 | 3>(1);
  const [mobileCloseSheetOpen, setMobileCloseSheetOpen] = useState(false);
  const [isCompactViewport, setIsCompactViewport] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 1024 : false
  );

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1023px)");
    const onChange = () => setIsCompactViewport(mq.matches);
    const onResize = () =>
      setFsViewport({ w: window.innerWidth, h: window.innerHeight });
    onChange();
    mq.addEventListener("change", onChange);
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    return () => {
      mq.removeEventListener("change", onChange);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
    };
  }, []);

  const toggleFullscreenBook = () => {
    setIsBookFullscreen((prev) => {
      const next = !prev;
      setIsRotatedLandscape(false);
      if (next) {
        setFitToScreen(true);
        setIsRegisterMinimized(false);
      }
      return next;
    });
  };

  useEffect(() => {
    if (!isBookFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setIsBookFullscreen(false);
        setIsRotatedLandscape(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [isBookFullscreen]);

  useEffect(() => {
    const onTourView = (e: Event) => {
      const view = (e as CustomEvent).detail;
      if (view === "cards" || view === "left" || view === "right" || view === "book") {
        setMobileBookView((prev) => (prev === "book" ? "book" : view));
      }
    };
    window.addEventListener("pumpledger:tour-register-view", onTourView);
    return () => window.removeEventListener("pumpledger:tour-register-view", onTourView);
  }, []);

  // Nozzle inline editing + Enter navigation across Opening / Closing / Net rows
  const [nozzleDrafts, setNozzleDrafts] = useState<Record<string, NozzleDraftItem>>({});
  const [hasUnsavedReadings, setHasUnsavedReadings] = useState(false);
  const [rateChanged6am, setRateChanged6am] = useState(false);
  const openingInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const closingInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const netInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const focusAndScroll = (el: HTMLInputElement | null, selectText = false) => {
    if (!el) return;
    el.focus({ preventScroll: true });
    if (selectText) el.select();
    // Scroll the horizontal Register Book container directly (more reliable than scrollIntoView alone).
    const scroller = containerRef.current;
    if (scroller && scroller.contains(el) && scroller.scrollWidth > scroller.clientWidth) {
      const sRect = scroller.getBoundingClientRect();
      const eRect = el.getBoundingClientRect();
      const delta = eRect.left - sRect.left - sRect.width / 2 + eRect.width / 2;
      scroller.scrollBy({ left: delta, behavior: "smooth" });
    } else {
      el.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  };
  const onDenomEnter = (group: string, idx: number) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const next = document.querySelector<HTMLInputElement>(`input[data-denom-group="${group}"][data-denom-idx="${idx + 1}"]`);
    focusAndScroll(next, true);
  };
  const blockInvalidNetKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (["-", "+", "e", "E"].includes(e.key)) {
      e.preventDefault();
    }
  };

  const onNozzleEnter =
    (row: "open" | "close" | "interim" | "net", idx: number, saveAtEnd: boolean) =>
      (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (row === "net" && ["-", "+", "e", "E"].includes(e.key)) {
          e.preventDefault();
          return;
        }
        if (e.key !== "Enter") return;
        e.preventDefault();
        const next = document.querySelector<HTMLInputElement>(
          `input[data-nozzle-row="${row}"][data-nozzle-idx="${idx + 1}"]:not(:disabled)`
        );
        if (next) {
          focusAndScroll(next, true);
        } else if (saveAtEnd && !isLocked && !saveReadingsMutation.isPending) {
          saveReadingsMutation.mutate();
        }
      };

  // Left Page inline entry: Qty -> Particulars (+ Mode / UPI / Fuel) -> Amount -> Save
  const [leftQty, setLeftQty] = useState("");
  const [leftParticulars, setLeftParticulars] = useState("");
  const [leftCustomerUuid, setLeftCustomerUuid] = useState<string | null>(null);
  const [leftCustomerSuggestOpen, setLeftCustomerSuggestOpen] = useState(false);
  const [customerSearchTerm, setCustomerSearchTerm] = useState("");
  const [setupDismissed, setSetupDismissed] = useState(
    () => typeof window !== "undefined" && localStorage.getItem("pl_setup_banner_dismissed") === "1"
  );
  const [leftAmt, setLeftAmt] = useState("");
  const [leftMode, setLeftMode] = useState<LeftEntryMode>("CREDIT");
  const [leftFuel, setLeftFuel] = useState<FuelType>("DIESEL");
  const [leftUpiUuid, setLeftUpiUuid] = useState("");
  const [leftUpiBankUuid, setLeftUpiBankUuid] = useState("");
  const leftQtyRef = useRef<HTMLInputElement | null>(null);
  const leftParticularsRef = useRef<HTMLInputElement | null>(null);
  const leftAmtRef = useRef<HTMLInputElement | null>(null);

  // Dead-simple Left Page Quick Expense row (Name -> ₹ Amount -> Save)
  const [quickExpName, setQuickExpName] = useState("");
  const [quickExpAmt, setQuickExpAmt] = useState("");
  const quickExpNameRef = useRef<HTMLInputElement | null>(null);

  // Fast Bulk Expenses Sheet (type many rows with Enter, Save All in 1 click)
  type BulkExpRow = { id: number; name: string; amount: string; mode: "CASH" | "BANK" };
  const makeBlankExpRows = (startId: number, count = 5): BulkExpRow[] =>
    Array.from({ length: count }, (_, i) => ({
      id: startId + i,
      name: "",
      amount: "",
      mode: "CASH" as const,
    }));
  const [expenseSheetOpen, setExpenseSheetOpen] = useState(false);
  const [bulkExpRows, setBulkExpRows] = useState<BulkExpRow[]>(() => makeBlankExpRows(1, 5));
  const bulkExpNextId = useRef(6);
  const bulkExpInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Left Page Cash Deposit to Bank sheet
  const [depositSheetOpen, setDepositSheetOpen] = useState(false);
  const [depositBankUuid, setDepositBankUuid] = useState("");
  const [depositAmountInput, setDepositAmountInput] = useState("");
  const [depositRef, setDepositRef] = useState("");
  const [depositRemarks, setDepositRemarks] = useState("");
  const [depositDateInput, setDepositDateInput] = useState("");
  const [editingDepositUuid, setEditingDepositUuid] = useState<string | null>(null);
  const [editCashOpen, setEditCashOpen] = useState(false);
  const [editCashAmount, setEditCashAmount] = useState("");
  const [editCashReason, setEditCashReason] = useState("");
  const [cashBreakdownOpen, setCashBreakdownOpen] = useState(false);

  // Right Page inline Cash Income / Money Lended entry
  const [rightMode, setRightMode] = useState<RightEntryMode>("INCOME");
  const [rightDesc, setRightDesc] = useState("");
  const [rightAmt, setRightAmt] = useState("");
  const rightDescRef = useRef<HTMLInputElement | null>(null);
  const rightAmtRef = useRef<HTMLInputElement | null>(null);

  // Tank Dip & Closing controls
  const [showDips, setShowDips] = useState(false);
  const [tankDips, setTankDips] = useState<Record<string, string>>({});
  const [cashToNextDay, setCashToNextDay] = useState("2000");
  const [settlementBankUuid, setSettlementBankUuid] = useState("");

  const cacheKey = `ledger_denominations_${date}`;
  const nozzleDraftKey = `register_nozzle_draft_${activePump?.uuid || "default"}_${date}`;

  const [notes, setNotes] = useState(() => ({
    n500: 0,
    n200: 0,
    n100: 0,
    n50: 0,
    n20: 0,
    n10: 0,
  }));
  const [cashHome, setCashHome] = useState(0);
  const [prevDeposit, setPrevDeposit] = useState(0);
  const [ledgerInterest, setLedgerInterest] = useState(0);

  const cashSheetQuery = useQuery({
    queryKey: ["dailyCashSheet", date],
    queryFn: async () => {
      const res = await api.get("/v1/income/cash-sheet", { params: { on_date: date } });
      return res.data;
    },
    enabled: !isOperator,
  });

  useEffect(() => {
    if (cashSheetQuery.data) {
      const d = cashSheetQuery.data;
      setNotes({
        n500: d.notes_500 || 0,
        n200: d.notes_200 || 0,
        n100: d.notes_100 || 0,
        n50: d.notes_50 || 0,
        n20: d.notes_20 || 0,
        n10: d.notes_10 || 0,
      });
      setCashHome(Number(d.cash_sent_home) || 0);
      setPrevDeposit(Number(d.prev_deposit) || 0);
      setLedgerInterest(Number(d.ledger_interest) || 0);
    } else if (cashSheetQuery.isFetched && !cashSheetQuery.data) {
      const saved = localStorage.getItem(cacheKey);
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          setNotes(parsed.notes || { n500: 0, n200: 0, n100: 0, n50: 0, n20: 0, n10: 0 });
          setCashHome(parsed.cashHome ?? 0);
          setPrevDeposit(parsed.prevDeposit ?? 0);
          setLedgerInterest(parsed.ledgerInterest ?? 0);
        } catch (e) {
          console.error("Failed to parse denominations", e);
        }
      } else {
        setNotes({ n500: 0, n200: 0, n100: 0, n50: 0, n20: 0, n10: 0 });
        setCashHome(0);
        setPrevDeposit(0);
        setLedgerInterest(0);
      }
    }
  }, [cashSheetQuery.data, cashSheetQuery.isFetched, cacheKey]);

  const cashSheetReqRef = useRef(0);

  const saveDenominations = (
    updatedNotes: typeof notes,
    updatedHome = cashHome,
    updatedDeposit = prevDeposit,
    updatedInterest = ledgerInterest
  ) => {
    const sheetDate = date;
    const reqId = ++cashSheetReqRef.current;

    localStorage.setItem(
      cacheKey,
      JSON.stringify({
        notes: updatedNotes,
        cashHome: updatedHome,
        prevDeposit: updatedDeposit,
        ledgerInterest: updatedInterest,
      })
    );

    api
      .post("/v1/income/cash-sheet", {
        sheet_date: sheetDate,
        notes_500: updatedNotes.n500,
        notes_200: updatedNotes.n200,
        notes_100: updatedNotes.n100,
        notes_50: updatedNotes.n50,
        notes_20: updatedNotes.n20,
        notes_10: updatedNotes.n10,
        cash_sent_home: updatedHome,
        prev_deposit: updatedDeposit,
        ledger_interest: updatedInterest,
      })
      .then((res) => {
        if (reqId === cashSheetReqRef.current) {
          queryClient.setQueryData(["dailyCashSheet", sheetDate], res.data);
        }
      })
      .catch((err) => {
        console.error("Failed to sync cash sheet to backend:", err);
        toast.error(
          err?.response?.data?.detail || "Could not save cash sheet (is this day locked?)",
          { id: "cash-sheet-save-err" }
        );
      });
  };

  const { data: vouchersData, refetch: refetchVouchers } = useVoucherList({
    from_date: date,
    to_date: date,
    page_size: 200,
    sort_by: "created_at",
    sort_order: "asc",
  });

  const { data: nozzleData, refetch: refetchNozzles } = useQuery({
    queryKey: ["nozzleReadingsBulkForm", date],
    queryFn: () => inventoryService.getBulkReadingsForm(date),
    enabled: !isOperator,
  });

  const { data: paymentsData } = useQuery({
    queryKey: ["registerPayments", date],
    queryFn: () => paymentService.getPayments({ payment_date: date, page_size: 100 }),
    enabled: !isOperator,
  });

  const { data: dailyAdjustments = [] } = useQuery({
    queryKey: ["registerLedgerAdjustments", date],
    queryFn: () => ledgerService.getDailyAdjustments(date),
    enabled: !isOperator,
  });
  const debitAdjustments = dailyAdjustments.filter((a) => a.entry_type === "DEBIT_ADJUSTMENT");
  const creditAdjustments = dailyAdjustments.filter((a) => a.entry_type === "CREDIT_ADJUSTMENT");
  const debitAdjustmentsTotal = debitAdjustments.reduce((s, a) => s + Number(a.amount ?? 0), 0);
  const creditAdjustmentsTotal = creditAdjustments.reduce((s, a) => s + Number(a.amount ?? 0), 0);

  const { data: incomesData } = useQuery({
    queryKey: ["incomes", date],
    queryFn: () => incomeService.getIncomes({ income_date: date, page_size: 100 }),
    enabled: !isOperator,
  });

  const { data: pipelineSnapshot, refetch: refetchSnapshot } = useQuery({
    queryKey: ["daily-snapshot", date],
    queryFn: () => pipelineService.getSnapshot(date),
    enabled: !isOperator,
  });

  const { data: closingDraft } = useQuery({
    queryKey: ["dayClosingDraft", date],
    queryFn: () => dayClosingService.getDraft(date),
    enabled: !isOperator,
  });

  const { data: bankAccounts } = useQuery({
    queryKey: ["bank-accounts"],
    queryFn: () => bankAccountService.getBankAccounts(),
    enabled: !isOperator,
  });

  const { data: liquidSummary } = useQuery({
    queryKey: ["bank-accounts-summary", date],
    queryFn: () => bankAccountService.getLiquidFundsSummary(date),
    enabled: !isOperator,
  });

  const { data: cashBreakdown, isFetching: cashBreakdownLoading } = useQuery({
    queryKey: ["cash-breakdown", date],
    queryFn: () => bankAccountService.getCashBreakdown(date),
    enabled: !isOperator && cashBreakdownOpen,
  });

  const adjustCashMutation = useMutation({
    mutationFn: () =>
      bankAccountService.adjustCashAvailable(
        Number(editCashAmount),
        editCashReason,
        date
      ),
    onSuccess: (updatedSummary) => {
      toast.success(`Cash balance updated for ${date.split("-").reverse().join("-")}`);
      queryClient.setQueryData(["bank-accounts-summary", date], updatedSummary);
      setEditCashOpen(false);
      invalidateAll();
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || err?.message || "Could not update cash balance");
    },
  });

  const { data: bankTransactions } = useQuery({
    queryKey: ["bank-transactions", date],
    queryFn: () => bankAccountService.getTransactions(200, date),
    enabled: !isOperator,
  });

  const { data: upiAccounts } = useQuery({
    queryKey: ["upi-accounts"],
    queryFn: () => bankAccountService.getUpiAccounts(),
    enabled: !isOperator,
  });

  const { data: upiCustomersData } = useQuery({
    queryKey: ["customers", "upi-picker"],
    queryFn: () => customerService.getCustomers({ page_size: 100 }),
    enabled: !isOperator && upiSheetOpen,
  });

  const addCustomerUpiPaymentMutation = useMutation({
    mutationFn: async () => {
      const amt = Number(newUpiPayAmt);
      if (!newUpiPayCustUuid) throw new Error("Select a customer.");
      if (!amt || amt <= 0) throw new Error("Enter a valid positive amount.");
      const handle = upiAccounts?.find((u) => u.uuid === newUpiPayHandleUuid);
      return paymentService.createPayment({
        customer_uuid: newUpiPayCustUuid,
        amount: amt,
        payment_mode: "UPI",
        payment_date: date,
        bank_account_uuid: handle?.bank_account_uuid || settlementBankUuid || undefined,
        reference_number: handle ? `${handle.provider}:${handle.name}` : undefined,
        remarks: handle ? `Received on ${handle.name}` : "Received via UPI",
      });
    },
    onSuccess: () => {
      toast.success("Customer UPI payment recorded!");
      setNewUpiPayAmt("");
      setNewUpiPayCustUuid("");
      queryClient.invalidateQueries({ queryKey: ["registerPayments", date] });
      queryClient.invalidateQueries({ queryKey: ["upi-collection-summary", date] });
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      invalidateAll();
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || err?.message || "Could not record UPI payment");
    },
  });

  const { data: upiSummaryData } = useQuery({
    queryKey: ["upi-collection-summary", date],
    queryFn: () => bankAccountService.getUpiCollectionSummary(date),
    enabled: !isOperator,
  });

  const { data: activeStaff = [] } = useQuery({
    queryKey: ["employees", "active"],
    queryFn: () => staffService.listEmployees("active"),
  });

  const priceSchedulesQuery = useQuery({
    queryKey: ["priceSchedules"],
    queryFn: () => inventoryService.getPriceSchedules(),
    enabled: !isOperator,
  });

  useEffect(() => {
    const id = window.setTimeout(() => setCustomerSearchTerm(leftParticulars.trim()), 200);
    return () => window.clearTimeout(id);
  }, [leftParticulars]);

  const { data: customerSuggestData } = useQuery({
    queryKey: ["register-customer-search", customerSearchTerm],
    queryFn: () =>
      customerService.getCustomers({
        search: customerSearchTerm,
        page: 1,
        page_size: 5,
      }),
    enabled:
      !isOperator &&
      (leftMode === "CREDIT" || leftMode === "LEND_CASH") &&
      customerSearchTerm.length >= 2,
    staleTime: 30_000,
  });
  const customerMatches = customerSuggestData?.items ?? [];

  useEffect(() => {
    if (bankAccounts && bankAccounts.length > 0 && !settlementBankUuid) {
      setSettlementBankUuid(bankAccounts[0].uuid);
    }
    if (bankAccounts && bankAccounts.length > 0) {
      try {
        const saved = localStorage.getItem(posDefaultBankKey) || "";
        if (saved && bankAccounts.some((b) => b.uuid === saved)) {
          setLeftDirectBankUuid(saved);
        } else if (leftDirectBankUuid && !bankAccounts.some((b) => b.uuid === leftDirectBankUuid)) {
          setLeftDirectBankUuid("");
        }
      } catch {
        // ignore
      }
    }
  }, [bankAccounts, settlementBankUuid, posDefaultBankKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (upiAccounts && upiAccounts.length > 0 && !leftUpiUuid) {
      setLeftUpiUuid(upiAccounts[0].uuid);
      setLeftUpiBankUuid(upiAccounts[0].bank_account_uuid || "");
    }
  }, [upiAccounts, leftUpiUuid]);

  // Seed nozzle drafts (Opening, Closing, Net, 6AM, Testing)
  useEffect(() => {
    if (!nozzleData?.items) return;
    let savedDraft: Record<string, Partial<NozzleDraftItem>> = {};
    let hadSavedDraft = false;
    try {
      const raw = localStorage.getItem(nozzleDraftKey);
      if (raw) {
        savedDraft = JSON.parse(raw);
        hadSavedDraft = Object.keys(savedDraft).length > 0;
      }
    } catch {
      // ignore
    }

    const next: Record<string, NozzleDraftItem> = {};
    let has6am = false;
    const fuelHasState = new Set<string>();
    const fuelDefaultApplied = new Set<string>();
    for (const item of nozzleData.items) {
      const fKey = normalizeFuelType(item.fuel_type);
      const local = savedDraft[item.nozzle_uuid];
      if (
        item.closing_reading != null ||
        (item.testing != null && Number(item.testing) > 0) ||
        local?.testing !== undefined
      ) {
        fuelHasState.add(fKey);
      }
    }
    for (const item of nozzleData.items) {
      const fKey = normalizeFuelType(item.fuel_type);
      const local = savedDraft[item.nozzle_uuid];
      const openStr = local?.openingEdited && local?.opening !== undefined
        ? local.opening
        : String(Number(item.opening_reading) || 0);
      const closeStr =
        local?.closing ??
        (item.closing_reading != null ? String(item.closing_reading) : "");
      let testStr = local?.testing ?? (item.testing != null ? String(item.testing) : "0");
      if (
        !fuelHasState.has(fKey) &&
        !fuelDefaultApplied.has(fKey) &&
        (fKey === "DIESEL" || fKey === "PETROL" || fKey === "SPEED")
      ) {
        testStr = String(DEFAULT_FUEL_TESTING[fKey]);
        fuelDefaultApplied.add(fKey);
      }
      const interimVal =
        local?.interim6am ??
        (item.interim_6am_reading != null ? String(item.interim_6am_reading) : "");
      if (interimVal) has6am = true;

      let netStr = local?.net ?? "";
      if (closeStr !== "" && !Number.isNaN(Number(closeStr))) {
        const o = Number(openStr) || 0;
        const c = Number(closeStr);
        netStr = fmtTrim(c - o);
      } else if (netStr.startsWith("-")) {
        netStr = netStr.replace(/^-+/, "");
      }

      next[item.nozzle_uuid] = {
        opening: openStr,
        openingEdited: Boolean(local?.openingEdited),
        closing: closeStr,
        net: netStr,
        interim6am: interimVal,
        testing: testStr,
      };
    }
    setNozzleDrafts(next);
    setHasUnsavedReadings(hadSavedDraft);
    if (has6am) setRateChanged6am(true);
  }, [nozzleData, nozzleDraftKey]);

  useEffect(() => {
    if (!closingDraft?.tank_dips) return;
    const next: Record<string, string> = {};
    let hasAny = false;
    for (const td of closingDraft.tank_dips) {
      if (td.physical_dip != null) {
        next[td.tank_uuid] = String(td.physical_dip);
        hasAny = true;
      } else {
        next[td.tank_uuid] = "";
      }
    }
    setTankDips(next);
    if (hasAny) setShowDips(true);
  }, [closingDraft?.closing_date, closingDraft?.tank_dips]);

  useEffect(() => {
    if (pipelineSnapshot?.cash_proof?.cash_to_next_day && pipelineSnapshot.cash_proof.cash_to_next_day > 0) {
      setCashToNextDay(String(pipelineSnapshot.cash_proof.cash_to_next_day));
    }
  }, [pipelineSnapshot?.date, pipelineSnapshot?.cash_proof?.cash_to_next_day]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["daily-snapshot"] });
    queryClient.invalidateQueries({ queryKey: ["dayClosingDraft"] });
    queryClient.invalidateQueries({ queryKey: ["nozzleReadingsBulkForm"] });
    queryClient.invalidateQueries({ queryKey: ["incomes"] });
    queryClient.invalidateQueries({ queryKey: ["tanks"] });
    queryClient.invalidateQueries({ queryKey: ["bank-accounts"] });
    queryClient.invalidateQueries({ queryKey: ["bank-accounts-summary"] });
    queryClient.invalidateQueries({ queryKey: ["bank-transactions"] });
    queryClient.invalidateQueries({ queryKey: ["upi-collection-summary"] });
    queryClient.invalidateQueries({ queryKey: ["report-pnl"] });
    queryClient.invalidateQueries({ queryKey: ["vouchers"] });
    queryClient.invalidateQueries({ queryKey: ["customers"] });
  };

  const persistNozzleDrafts = (updated: Record<string, NozzleDraftItem>) => {
    try {
      localStorage.setItem(nozzleDraftKey, JSON.stringify(updated));
    } catch {
      // ignore
    }
    setHasUnsavedReadings(true);
  };

  // Bidirectional nozzle field updater (Opening / Closing <-> Net)
  const handleNozzleFieldChange = (
    nozzleUuid: string,
    field: "opening" | "closing" | "net" | "interim6am",
    value: string,
    defaultOpening: number,
    _meterCapacity: number
  ) => {
    setNozzleDrafts((prev) => {
      const cur = prev[nozzleUuid] ?? {
        opening: String(defaultOpening),
        closing: "",
        net: "",
        interim6am: "",
        testing: "0",
      };
      const sanitizedValue = field === "net" ? value.replace(/^-+/, "") : value;
      const nextItem: NozzleDraftItem = {
        ...cur,
        [field]: sanitizedValue,
        ...(field === "opening" ? { openingEdited: true } : {}),
      };
      const o = Number(field === "opening" ? sanitizedValue : cur.opening) || 0;

      if (field === "opening") {
        // Keep Net L unchanged when correcting Opening — shift Closing by the same delta.
        if (cur.net !== "" && !Number.isNaN(Number(cur.net))) {
          nextItem.closing = fmtTrim(o + Number(cur.net));
        } else if (cur.closing !== "" && !Number.isNaN(Number(cur.closing))) {
          nextItem.net = fmtTrim(Number(cur.closing) - o);
        }
      } else if (field === "closing") {
        if (sanitizedValue !== "" && !Number.isNaN(Number(sanitizedValue))) {
          nextItem.net = fmtTrim(Number(sanitizedValue) - o);
        } else {
          nextItem.net = "";
        }
      } else if (field === "net") {
        if (sanitizedValue !== "" && !Number.isNaN(Number(sanitizedValue))) {
          const netVal = Number(sanitizedValue);
          nextItem.closing = fmtTrim(o + netVal);
        } else {
          nextItem.closing = "";
        }
      }

      const updated = { ...prev, [nozzleUuid]: nextItem };
      persistNozzleDrafts(updated);
      return updated;
    });
  };

  const buildReadingsPayload = (allowEmpty = false) => {
    if (!nozzleData?.items) return [];
    const prepared = nozzleData.items
      .map((item) => {
        const d = nozzleDrafts[item.nozzle_uuid];
        const openNum = d?.opening !== "" && d?.opening !== undefined ? Number(d.opening) : Number(item.opening_reading) || 0;
        const testNum = Number(d?.testing || 0);
        let closingNum: number | null =
          d?.closing !== "" && d?.closing !== undefined && !Number.isNaN(Number(d.closing))
            ? Number(d.closing)
            : null;

        // If user typed Net without Closing, auto-compute Closing from Opening + Net (gross meter sale)
        if (closingNum === null && d?.net !== "" && d?.net !== undefined && !Number.isNaN(Number(d.net))) {
          const netTyped = Number(d.net);
          if (netTyped < 0) {
            throw new Error(`Net litres cannot be negative for ${item.nozzle_name}.`);
          }
          closingNum = openNum + netTyped;
        }

        if (closingNum === null) return null;

        if (closingNum < openNum) {
          throw new Error(
            `Closing reading (${closingNum}) cannot be less than opening (${openNum}) for ${item.nozzle_name}. Check the reading or use Meter Readings tab for a flagged rollover/replacement.`
          );
        }
        if (testNum < 0) {
          throw new Error(`Testing litres cannot be negative for ${item.nozzle_name}.`);
        }

        const interimNum =
          rateChanged6am && d?.interim6am !== "" && d?.interim6am !== undefined && !Number.isNaN(Number(d.interim6am))
            ? Number(d.interim6am)
            : null;

        return {
          fuel_key: normalizeFuelType(item.fuel_type),
          gross: closingNum - openNum,
          draft_testing: testNum,
          nozzle_uuid: item.nozzle_uuid,
          opening_reading: openNum,
          closing_reading: closingNum,
          interim_6am_reading: interimNum,
          testing_liters: 0,
          return_testing_to_storage: true,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    if (prepared.length === 0) {
      if (allowEmpty) return [];
      throw new Error("Enter closing reading or net liters for at least one nozzle.");
    }

    // Allocate each fuel's total testing across its nozzles with available gross sales
    // so the paper register never subtracts testing from an individual nozzle cell.
    for (const fuelKey of ["DIESEL", "PETROL", "SPEED"] as const) {
      const fuelRows = prepared.filter((r) => r.fuel_key === fuelKey);
      if (fuelRows.length === 0) continue;
      const totalTest = (nozzleData.items ?? []).reduce((sum, item) => {
        if (normalizeFuelType(item.fuel_type) !== fuelKey) return sum;
        const d = nozzleDrafts[item.nozzle_uuid];
        return sum + Math.max(0, Number(d?.testing ?? item.testing ?? 0) || 0);
      }, 0);
      let remaining = totalTest;
      for (const r of [...fuelRows].sort((a, b) => b.gross - a.gross)) {
        const take = Math.min(r.gross, remaining);
        r.testing_liters = Number(take.toFixed(3));
        remaining = Math.max(0, remaining - take);
      }
      if (remaining > 0.001) {
        const totalGross = fuelRows.reduce((s, r) => s + r.gross, 0);
        throw new Error(
          `Total ${fuelKey} testing (${totalTest} L) exceeds total meter sales (${totalGross.toFixed(2)} L).`
        );
      }
    }

    return prepared.map(({ fuel_key: _fk, gross: _g, draft_testing: _dt, ...payload }) => payload);
  };

  const saveReadingsMutation = useMutation({
    mutationFn: async () => {
      if (!nozzleData?.items) return;
      const readings = buildReadingsPayload(false);
      return inventoryService.postBulkReadings({
        reading_date: date,
        readings,
      });
    },
    onSuccess: () => {
      try {
        localStorage.removeItem(nozzleDraftKey);
      } catch {
        // ignore
      }
      setHasUnsavedReadings(false);
      toast.success("Meter readings saved — Tank stock & profit updated!");
      invalidateAll();
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || err?.message || "Failed to save readings");
    },
  });

  const normalizeFuelType = (ft: string): "DIESEL" | "PETROL" | "SPEED" => {
    if (!ft) return "PETROL";
    const upper = ft.toUpperCase();
    if (upper.includes("DIESEL") || upper.includes("HSD")) return "DIESEL";
    if (upper.includes("SPEED")) return "SPEED";
    return "PETROL";
  };

  const getDynamicFuelRate = (fuelType: "DIESEL" | "PETROL" | "SPEED", fallback: number): number => {
    if (!priceSchedulesQuery.data || priceSchedulesQuery.data.length === 0) return fallback;
    const match = priceSchedulesQuery.data.find(
      (s) => normalizeFuelType(s.fuel_type) === fuelType && s.is_applied
    );
    return match ? Number(match.rate) || fallback : fallback;
  };

  const hsdRate = getDynamicFuelRate("DIESEL", 90.0);
  const msRate = getDynamicFuelRate("PETROL", 96.5);
  const msRate2 = getDynamicFuelRate("SPEED", 103.0);


  // Save Left Page entry (Voucher OR Expense OR Money Lended) and auto-advance sheet if full
  const saveLeftBookEntryMutation = useMutation({
    mutationFn: async () => {
      const desc = leftParticulars.trim();
      const activeFuelRate =
        leftFuel === "DIESEL" ? hsdRate : leftFuel === "SPEED" ? msRate2 : msRate;

      if (leftMode === "FUEL_EXP") {
        const typedQty = leftQty !== "" && !Number.isNaN(Number(leftQty)) && Number(leftQty) > 0 ? Number(leftQty) : 0;
        const typedAmt = leftAmt !== "" && !Number.isNaN(Number(leftAmt)) && Number(leftAmt) > 0 ? Number(leftAmt) : 0;
        if (typedQty <= 0 && typedAmt <= 0) {
          throw new Error("Enter either litres (Qty) or amount (₹) for fuel expense.");
        }
        const qtyNum = typedQty > 0 ? typedQty : Number((typedAmt / activeFuelRate).toFixed(3));
        const amtNum = typedAmt > 0 ? typedAmt : Number((typedQty * activeFuelRate).toFixed(2));
        const rateNum = qtyNum > 0 ? Number((amtNum / qtyNum).toFixed(6)) : activeFuelRate;
        const selectedEmp = activeStaff.find((s) => s.uuid === leftFuelExpEmpUuid);
        const whoLabel = selectedEmp?.full_name || desc || "Owner";
        const veh = leftVehicle.trim();
        const fullDesc = `Fuel Exp — ${whoLabel}${veh ? ` (${veh})` : ""}`;
        return incomeService.createIncome({
          kind: "EXPENSE",
          income_date: date,
          description: fullDesc,
          amount: amtNum,
          category: "Fuel Expense",
          payment_mode: "CASH",
          fuel_type: leftFuel,
          quantity_liters: qtyNum,
          rate_per_liter: rateNum,
          employee_uuid: selectedEmp?.uuid || null,
        });
      }

      const amt = Number(leftAmt);
      if (!amt || amt <= 0) {
        throw new Error("Enter a valid positive amount.");
      }

      if (leftMode === "INC_CASH") {
        if (!desc) {
          throw new Error("Enter description for cash income.");
        }
        return incomeService.createIncome({
          kind: "INCOME",
          income_date: date,
          description: desc,
          amount: amt,
          category: "Other Income",
          payment_mode: "CASH",
        });
      }

      if (leftMode === "EXP_CASH" || leftMode === "EXP_BANK" || leftMode === "LEND_CASH") {
        if (!desc) {
          throw new Error(
            leftMode === "LEND_CASH"
              ? "Enter customer name for money lended."
              : "Enter expense description."
          );
        }
        return incomeService.createIncome({
          kind: "EXPENSE",
          income_date: date,
          description: leftMode === "LEND_CASH" ? `Loan to ${desc}` : desc,
          amount: amt,
          category: leftMode === "LEND_CASH" ? "Customer Loan" : "Daily Expense",
          payment_mode: leftMode === "EXP_BANK" ? "BANK" : "CASH",
          bank_account_uuid: leftMode === "EXP_BANK" ? settlementBankUuid || null : null,
          customer_name: leftMode === "LEND_CASH" ? desc : undefined,
        });
      }

      // Voucher entry (CREDIT, CASH, UPI, CARD)
      if (leftMode === "CREDIT" && !desc) {
        throw new Error("Enter customer name for a Credit slip.");
      }

      const qtyNum =
        leftQty !== "" && !Number.isNaN(Number(leftQty)) && Number(leftQty) > 0
          ? Number(leftQty)
          : Number((amt / activeFuelRate).toFixed(3));
      const ratePerLiter =
        qtyNum > 0 ? Number((amt / qtyNum).toFixed(6)) : activeFuelRate;

      const selectedUpi = upiAccounts?.find((u) => u.uuid === leftUpiUuid);
      const bankForVoucher =
        leftMode === "UPI"
          ? leftUpiBankUuid || selectedUpi?.bank_account_uuid || settlementBankUuid || undefined
          : leftMode === "BANK"
            ? leftDirectBankUuid || settlementBankUuid || bankAccounts?.[0]?.uuid || undefined
            : leftMode === "CARD"
              ? settlementBankUuid || undefined
              : undefined;

      const voucherCustomerName =
        desc ||
        (leftMode === "UPI" && selectedUpi
          ? `${selectedUpi.name} (${selectedUpi.provider})`
          : leftMode === "BANK"
            ? "POS Machine"
            : leftMode === "BPCL"
              ? "BPCL Card Sale"
              : leftMode === "CARD"
                ? "Card EDC Sale"
                : "Cash Sale");

      return voucherService.createVoucher({
        invoice_number: `REG-${date.replace(/-/g, "")}-${Date.now().toString().slice(-5)}`,
        invoice_date: date,
        customer_name: voucherCustomerName,
        customer_uuid: leftMode === "CREDIT" ? leftCustomerUuid ?? undefined : undefined,
        fuel_type: leftFuel,
        quantity_liters: qtyNum,
        rate_per_liter: ratePerLiter,
        total_amount: amt,
        payment_mode: leftMode as VoucherPaymentMode,
        bank_account_uuid: bankForVoucher,
        remarks:
          leftMode === "UPI" && selectedUpi
            ? `${selectedUpi.provider}:${selectedUpi.name}`
            : leftMode === "BANK"
              ? "POS / Direct Bank"
              : undefined,
      });
    },
    onSuccess: () => {
      if (leftMode === "INC_CASH" || leftMode === "CASH") {
        toast.success("Added to Cash Income below nozzle readings on Right Page!");
      } else {
        toast.success("Entry added to register!");
      }
      setLeftQty("");
      setLeftParticulars("");
      setLeftVehicle("");
      setLeftCustomerUuid(null);
      setLeftCustomerSuggestOpen(false);
      setLeftAmt("");
      invalidateAll();
      setTimeout(() => focusAndScroll(leftQtyRef.current), 40);
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || err?.message || "Could not save entry");
    },
  });

  // Save Right Page entry (Cash Income OR Money Lended)
  const saveRightBookEntryMutation = useMutation({
    mutationFn: async () => {
      const amt = Number(rightAmt);
      const desc = rightDesc.trim();
      if (!desc || !amt || amt <= 0) {
        throw new Error("Enter name/description and positive amount.");
      }
      if (rightMode === "LEND_CASH") {
        return incomeService.createIncome({
          kind: "EXPENSE",
          income_date: date,
          description: `Loan to ${desc}`,
          amount: amt,
          category: "Customer Loan",
          payment_mode: "CASH",
          customer_name: desc,
        });
      }
      return incomeService.createIncome({
        kind: "INCOME",
        income_date: date,
        description: desc,
        amount: amt,
        category: "Other Income",
        payment_mode: "CASH",
      });
    },
    onSuccess: () => {
      toast.success(
        rightMode === "LEND_CASH"
          ? "Money lended saved to Customer Ledger & Register!"
          : "Cash income added to register!"
      );
      setRightDesc("");
      setRightAmt("");
      invalidateAll();
      setTimeout(() => focusAndScroll(rightDescRef.current), 40);
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || err?.message || "Could not save entry");
    },
  });

  const deleteIncomeMutation = useMutation({
    mutationFn: (uuid: string) => incomeService.deleteIncome(uuid),
    onSuccess: () => {
      toast.success("Entry deleted");
      invalidateAll();
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || "Could not delete entry");
    },
  });

  const deleteVoucherMutation = useMutation({
    mutationFn: (uuid: string) => voucherService.deleteVoucher(uuid),
    onSuccess: () => {
      toast.success("Slip removed");
      invalidateAll();
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || "Could not remove slip");
    },
  });

  const saveQuickExpenseMutation = useMutation({
    mutationFn: async () => {
      const desc = quickExpName.trim();
      const amt = Number(quickExpAmt);
      if (!desc) throw new Error("Enter expense name.");
      if (!amt || amt <= 0) throw new Error("Enter a valid positive amount.");
      return incomeService.createIncome({
        kind: "EXPENSE",
        income_date: date,
        description: desc,
        amount: amt,
        category: "Daily Expense",
        payment_mode: "CASH",
      });
    },
    onSuccess: () => {
      toast.success("Expense added!");
      setQuickExpName("");
      setQuickExpAmt("");
      invalidateAll();
      setTimeout(() => quickExpNameRef.current?.focus(), 30);
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || err?.message || "Could not add expense");
    },
  });

  const openDepositSheet = () => {
    setDepositBankUuid(settlementBankUuid || bankAccounts?.[0]?.uuid || "");
    setEditingDepositUuid(null);
    setDepositDateInput(date);
    setDepositAmountInput("");
    setDepositRef("");
    setDepositRemarks("");
    setDepositSheetOpen(true);
  };

  const openEditDeposit = (tx: NonNullable<typeof bankTransactions>[number]) => {
    setEditingDepositUuid(tx.uuid);
    setDepositBankUuid(tx.bank_account_uuid || "");
    setDepositDateInput(String(tx.transaction_date).slice(0, 10));
    setDepositAmountInput(String(tx.amount ?? ""));
    setDepositRef(tx.reference_number || "");
    setDepositRemarks(tx.remarks || "");
    setDepositSheetOpen(true);
  };

  const filledBulkExpRows = bulkExpRows.filter(
    (r) => r.name.trim() !== "" && Number(r.amount) > 0
  );
  const bulkExpTotal = filledBulkExpRows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

  const saveBulkExpensesMutation = useMutation({
    mutationFn: async () => {
      const partial = bulkExpRows.find(
        (r) =>
          (r.name.trim() !== "" && !(Number(r.amount) > 0)) ||
          (r.name.trim() === "" && Number(r.amount) > 0)
      );
      if (partial) {
        throw new Error("Complete both Name and Amount for every started row.");
      }
      if (filledBulkExpRows.length === 0) {
        throw new Error("Enter at least one expense row.");
      }
      const savedIds: number[] = [];
      let firstError: any = null;
      for (const row of filledBulkExpRows) {
        try {
          await incomeService.createIncome({
            kind: "EXPENSE",
            income_date: date,
            description: row.name.trim(),
            amount: Number(row.amount),
            category: "Daily Expense",
            payment_mode: row.mode,
            bank_account_uuid: row.mode === "BANK" ? settlementBankUuid || null : null,
          });
          savedIds.push(row.id);
        } catch (err) {
          firstError = err;
          break;
        }
      }
      return { savedIds, firstError };
    },
    onSuccess: ({ savedIds, firstError }) => {
      if (savedIds.length > 0) {
        invalidateAll();
      }
      if (firstError) {
        if (savedIds.length > 0) {
          setBulkExpRows((prev) => prev.filter((r) => !savedIds.includes(r.id)));
        }
        toast.error(
          `${savedIds.length > 0 ? `Saved ${savedIds.length}, stopped: ` : ""}${firstError?.response?.data?.detail || firstError?.message || "Could not save expense"
          }`
        );
        return;
      }
      toast.success(`Added ${savedIds.length} expense${savedIds.length === 1 ? "" : "s"}!`);
      const start = bulkExpNextId.current;
      bulkExpNextId.current += 5;
      setBulkExpRows(makeBlankExpRows(start, 5));
      setExpenseSheetOpen(false);
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || err?.message || "Could not save expenses");
    },
  });

  const recordBankDepositMutation = useMutation({
    mutationFn: async () => {
      const amt = Number(depositAmountInput);
      const effDate = depositDateInput || date;
      if (!depositBankUuid) throw new Error("Select a bank account.");
      if (!amt || amt <= 0) throw new Error("Enter a valid positive deposit amount.");
      if (editingDepositUuid) {
        await bankAccountService.updateCashDeposit(editingDepositUuid, {
          bank_account_uuid: depositBankUuid,
          amount: amt,
          deposit_date: effDate,
          reference_number: depositRef.trim(),
          remarks: depositRemarks.trim(),
        });
        return { amt, isEdit: true };
      }
      await bankAccountService.depositCashToBank({
        bank_account_uuid: depositBankUuid,
        amount: amt,
        deposit_date: effDate,
        reference_number: depositRef.trim() || undefined,
        remarks: depositRemarks.trim() || `Cash deposited from register (${effDate})`,
      });
      return { amt, isEdit: false };
    },
    onSuccess: ({ amt, isEdit }) => {
      toast.success(isEdit ? `Deposit updated to ${formatCurrency(amt)}!` : `Deposited ${formatCurrency(amt)} to bank!`);
      setEditingDepositUuid(null);
      setDepositSheetOpen(false);
      invalidateAll();
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || err?.message || "Could not save deposit");
    },
  });

  const deleteDepositMutation = useMutation({
    mutationFn: async (txnUuid: string) => {
      await bankAccountService.reverseTransaction(txnUuid);
    },
    onSuccess: () => {
      toast.success("Cash deposit deleted & balances updated.");
      setEditingDepositUuid(null);
      setDepositSheetOpen(false);
      invalidateAll();
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || err?.message || "Could not delete deposit");
    },
  });

  const saveDirectUpiMutation = useMutation({
    mutationFn: async ({ upiUuid, qtyStr, amtStr }: { upiUuid: string; qtyStr: string; amtStr: string }) => {
      const amt = Number(amtStr);
      if (!amt || amt <= 0) throw new Error("Enter a valid positive amount.");
      const selectedUpi = upiAccounts?.find((u) => u.uuid === upiUuid);
      if (!selectedUpi) throw new Error("UPI account not found.");
      const activeRate = leftFuel === "DIESEL" ? hsdRate : leftFuel === "SPEED" ? msRate2 : msRate;
      const typedQty = qtyStr.trim() ? Number(qtyStr) : 0;
      const qtyNum = typedQty > 0 ? typedQty : Number((amt / activeRate).toFixed(3));
      const rateNum = typedQty > 0 ? Number((amt / typedQty).toFixed(6)) : activeRate;
      return voucherService.createVoucher({
        invoice_number: `REG-${date.replace(/-/g, "")}-${Date.now().toString().slice(-5)}`,
        invoice_date: date,
        customer_name: `${selectedUpi.name} (${selectedUpi.provider})`,
        fuel_type: leftFuel,
        quantity_liters: qtyNum,
        rate_per_liter: rateNum,
        total_amount: amt,
        payment_mode: "UPI",
        bank_account_uuid: selectedUpi.bank_account_uuid || settlementBankUuid || undefined,
        remarks: `${selectedUpi.provider}:${selectedUpi.name}`,
      });
    },
    onSuccess: (_, vars) => {
      toast.success("UPI entry saved!");
      setDirectUpiDrafts((prev) => ({ ...prev, [vars.upiUuid]: { qty: "", amt: "" } }));
      invalidateAll();
    },
    onError: (err: any) => {
      const detail = err?.response?.data?.detail;
      const msg = Array.isArray(detail)
        ? detail.map((d: any) => d?.msg || JSON.stringify(d)).join("; ")
        : detail || err?.message || "Could not save UPI entry";
      toast.error(msg);
    },
  });

  const saveDirectBankMutation = useMutation({
    mutationFn: async () => {
      const amt = Number(directBankDraft.amt);
      if (!amt || amt <= 0) throw new Error("Enter a valid positive amount.");
      const bankUuid =
        leftDirectBankUuid || settlementBankUuid || bankAccounts?.[0]?.uuid || "";
      if (!bankUuid) throw new Error("Select a bank account first.");
      const activeRate = leftFuel === "DIESEL" ? hsdRate : leftFuel === "SPEED" ? msRate2 : msRate;
      const typedQty = directBankDraft.qty.trim() ? Number(directBankDraft.qty) : 0;
      const qtyNum = typedQty > 0 ? typedQty : Number((amt / activeRate).toFixed(3));
      const rateNum = typedQty > 0 ? Number((amt / typedQty).toFixed(6)) : activeRate;
      return voucherService.createVoucher({
        invoice_number: `REG-${date.replace(/-/g, "")}-${Date.now().toString().slice(-5)}`,
        invoice_date: date,
        customer_name: directBankDraft.label.trim() || "POS Machine",
        fuel_type: leftFuel,
        quantity_liters: qtyNum,
        rate_per_liter: rateNum,
        total_amount: amt,
        payment_mode: "BANK",
        bank_account_uuid: bankUuid,
        remarks: "POS / Direct Bank",
      });
    },
    onSuccess: () => {
      toast.success("POS / Direct Bank entry saved!");
      setDirectBankDraft({ label: "", qty: "", amt: "" });
      invalidateAll();
    },
    onError: (err: any) => {
      const detail = err?.response?.data?.detail;
      const msg = Array.isArray(detail)
        ? detail.map((d: any) => d?.msg || JSON.stringify(d)).join("; ")
        : detail || err?.message || "Could not save POS / Direct Bank entry";
      toast.error(msg);
    },
  });

  const addQuickUpiEntryMutation = useMutation({
    mutationFn: async () => {
      const amt = Number(newUpiEntryAmt);
      if (!amt || amt <= 0) throw new Error("Enter a valid positive UPI amount.");
      const selectedUpi = upiAccounts?.find((u) => u.uuid === newUpiEntryAccountUuid);
      const bankUuid =
        selectedUpi?.bank_account_uuid || settlementBankUuid || undefined;
      return voucherService.createVoucher({
        invoice_number: `REG-${date.replace(/-/g, "")}-${Date.now().toString().slice(-5)}`,
        invoice_date: date,
        customer_name:
          newUpiEntryDesc.trim() ||
          (selectedUpi ? `${selectedUpi.name} (${selectedUpi.provider})` : "UPI Collection"),
        fuel_type: leftFuel,
        quantity_liters: Number((amt / (leftFuel === "DIESEL" ? hsdRate : leftFuel === "SPEED" ? msRate2 : msRate)).toFixed(2)),
        rate_per_liter: leftFuel === "DIESEL" ? hsdRate : leftFuel === "SPEED" ? msRate2 : msRate,
        total_amount: amt,
        payment_mode: "UPI",
        bank_account_uuid: bankUuid,
        remarks: selectedUpi ? `${selectedUpi.provider}:${selectedUpi.name}` : undefined,
      });
    },
    onSuccess: () => {
      toast.success("UPI entry added!");
      setNewUpiEntryDesc("");
      setNewUpiEntryAmt("");
      invalidateAll();
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || err?.message || "Could not add UPI entry");
    },
  });

  const createUpiAccountMutation = useMutation({
    mutationFn: async () => {
      const name = newUpiAccName.trim();
      const bankUuid = newUpiAccBankUuid || bankAccounts?.[0]?.uuid || "";
      if (!name) throw new Error("Enter a UPI label / handle name.");
      if (!bankUuid) throw new Error("Select a linked bank account first.");
      return bankAccountService.createUpiAccount({
        name,
        provider: newUpiAccProvider,
        upi_id: newUpiAccId.trim() || undefined,
        bank_account_uuid: bankUuid,
      });
    },
    onSuccess: (created) => {
      toast.success(`Added UPI handle "${created.name}"`);
      setNewUpiAccName("");
      setNewUpiAccId("");
      setNewUpiEntryAccountUuid(created.uuid);
      queryClient.invalidateQueries({ queryKey: ["upi-accounts"] });
      queryClient.invalidateQueries({ queryKey: ["upi-collection-summary", date] });
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || err?.message || "Could not create UPI handle");
    },
  });

  const updateFuelTesting = (fuelKey: "DIESEL" | "PETROL" | "SPEED", valStr: string) => {
    const matchNozzle = nozzleData?.items?.find((n) => normalizeFuelType(n.fuel_type) === fuelKey);
    if (!matchNozzle) {
      toast.error(`No ${fuelKey} nozzle configured yet.`);
      return;
    }
    const tankTest = getTankStorageTestingFor(fuelKey);
    const totalNum = Math.max(0, Number(valStr) || 0);
    const nozzleTest = Math.max(0, totalNum - tankTest);
    setNozzleDrafts((prev) => {
      const next = { ...prev };
      for (const item of nozzleData?.items ?? []) {
        if (normalizeFuelType(item.fuel_type) === fuelKey) {
          const cur = next[item.nozzle_uuid] ?? {
            opening: String(Number(item.opening_reading) || 0),
            closing: item.closing_reading != null ? String(item.closing_reading) : "",
            net: "",
            interim6am: item.interim_6am_reading != null ? String(item.interim_6am_reading) : "",
            testing: "0",
          };
          const updatedTest = item.nozzle_uuid === matchNozzle.nozzle_uuid ? String(nozzleTest) : "0";
          next[item.nozzle_uuid] = { ...cur, testing: updatedTest };
        }
      }
      persistNozzleDrafts(next);
      return next;
    });
  };

  const parsedTankDips = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(tankDips)) {
      if (v !== "" && !Number.isNaN(Number(v))) {
        out[k] = Number(v);
      }
    }
    return out;
  }, [tankDips]);

  const saveDipsMutation = useMutation({
    mutationFn: async () => {
      const dips = Object.entries(parsedTankDips).map(([tank_uuid, physical_dip]) => ({
        tank_uuid,
        physical_dip,
      }));
      if (dips.length === 0) {
        throw new Error("Enter at least one physical tank dip reading.");
      }
      return dayClosingService.recordDips(date, dips);
    },
    onSuccess: () => {
      toast.success("Tank dips saved & stock variance updated!");
      invalidateAll();
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || err?.message || "Failed to save tank dips");
    },
  });

  const totalCashCounted = DENOMINATIONS.reduce((sum, d) => sum + notes[d.key] * d.value, 0);

  const closeDayMutation = useMutation({
    mutationFn: async () => {
      // Save any local draft meter readings to the server FIRST so locking never drops readings on other devices.
      const readings = buildReadingsPayload(true);
      if (readings.length > 0 && hasUnsavedReadings) {
        await inventoryService.postBulkReadings({
          reading_date: date,
          readings,
        });
      }
      return dayClosingService.closeDay({
        closing_date: date,
        notes_500: notes.n500,
        notes_200: notes.n200,
        notes_100: notes.n100,
        notes_50: notes.n50,
        notes_20: notes.n20,
        notes_10: notes.n10,
        coins: 0,
        physical_cash_counted: totalCashCounted,
        cash_to_next_day: Number(cashToNextDay) || 0,
        // Only send manual prevDeposit; bankDepositsTotal is already recorded in BankTransaction.
        cash_deposited_to_bank: bankDepositsTotal > 0 ? 0 : Number(prevDeposit) || 0,
        settlement_bank_account_uuid: settlementBankUuid || null,
        tank_dips: parsedTankDips,
        auto_balance_cash: true,
      });
    },
    onSuccess: () => {
      try {
        localStorage.removeItem(nozzleDraftKey);
      } catch {
        // ignore
      }
      setHasUnsavedReadings(false);
      toast.success("Meters saved & day locked! Cash, Bank balances & Profit are updated.");
      invalidateAll();
    },
    onError: (err: any) => {
      const detail = err?.response?.data?.detail;
      const msg = Array.isArray(detail)
        ? detail.map((d: any) => d?.msg || JSON.stringify(d)).join("; ")
        : detail || err?.message || "Failed to lock day";
      toast.error(msg);
    },
  });

  const reopenMutation = useMutation({
    mutationFn: async () => {
      if (!pipelineSnapshot?.closing_uuid) return;
      return dayClosingService.reopenClosing(pipelineSnapshot.closing_uuid);
    },
    onSuccess: () => {
      toast.success("Day reopened for editing");
      invalidateAll();
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || "Only Admin can reopen a locked day");
    },
  });

  const handleLockDay = () => {
    if (isLocked || closeDayMutation.isPending) return;
    if (
      !window.confirm(
        `Save meter readings and lock ${date}? You can reopen this day later as Admin if you need to make changes.`
      )
    ) {
      return;
    }
    closeDayMutation.mutate();
  };

  const handleReopenDay = () => {
    if (!isLocked || !isAdmin || reopenMutation.isPending) return;
    if (
      !window.confirm(
        `Reopen ${date} for editing? Any bank deposit sync for this closing will be reversed until you lock it again.`
      )
    ) {
      return;
    }
    reopenMutation.mutate();
  };

  const handleAutoFillFromShift = () => {
    if (!pipelineSnapshot) return;
    if (pipelineSnapshot.is_locked) {
      toast.error("This business day is locked in Day Closing.");
      return;
    }
    const d = pipelineSnapshot.cash_proof.denominations;
    const nextNotes = {
      n500: d.notes_500 || 0,
      n200: d.notes_200 || 0,
      n100: d.notes_100 || 0,
      n50: d.notes_50 || 0,
      n20: d.notes_20 || 0,
      n10: d.notes_10 || 0,
    };
    setNotes(nextNotes);
    saveDenominations(nextNotes);
    toast.success(`Synced note counts (${pipelineSnapshot.cash_proof.denom_source}).`);
  };

  // Drag-pan container state
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef(false);
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const startScrollLeftRef = useRef(0);
  const startScrollTopRef = useRef(0);
  const [isGrabbing, setIsGrabbing] = useState(false);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || window.innerWidth < 1024) return;
    const target = e.target as HTMLElement;
    if (
      target.tagName === "INPUT" ||
      target.tagName === "BUTTON" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT" ||
      target.closest("button") ||
      target.closest("input") ||
      target.closest("select") ||
      target.closest("a")
    ) {
      return;
    }
    isDraggingRef.current = true;
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    if (containerRef.current) {
      startScrollLeftRef.current = containerRef.current.scrollLeft;
    }
    const mainEl = containerRef.current?.closest("main") || document.documentElement;
    if (mainEl) {
      startScrollTopRef.current = mainEl.scrollTop;
    }
    setIsGrabbing(true);
  };

  useEffect(() => {
    const handleGlobalMouseMove = (e: MouseEvent) => {
      if (!isDraggingRef.current) return;
      const deltaX = e.clientX - startXRef.current;
      const deltaY = e.clientY - startYRef.current;
      if (containerRef.current) {
        containerRef.current.scrollLeft = startScrollLeftRef.current - deltaX;
      }
      const mainEl = containerRef.current?.closest("main") || document.documentElement;
      if (mainEl) {
        mainEl.scrollTop = startScrollTopRef.current - deltaY;
      }
    };
    const handleGlobalMouseUp = () => {
      if (isDraggingRef.current) {
        isDraggingRef.current = false;
        setIsGrabbing(false);
      }
    };
    window.addEventListener("mousemove", handleGlobalMouseMove);
    window.addEventListener("mouseup", handleGlobalMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleGlobalMouseMove);
      window.removeEventListener("mouseup", handleGlobalMouseUp);
    };
  }, []);

  if (isOperator) {
    return (
      <div className="space-y-6 max-w-2xl mx-auto">
        <div>
          <h1 className="text-xl font-bold text-ink">Forecourt Slips</h1>
          <p className="text-sm text-ink-muted mt-1">
            Snap a credit slip or record a quick fuel entry.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Link
            to="/dashboard/slips"
            className="rounded-xl border border-fuel-amber/40 bg-fuel-amber/10 p-5 flex items-center gap-4 hover:bg-fuel-amber/20 transition"
          >
            <Camera className="h-8 w-8 text-fuel-amber shrink-0" />
            <div>
              <div className="font-bold text-ink">Scan or Add Slip</div>
              <div className="text-xs text-ink-muted mt-0.5">
                Upload bill photo with OCR or enter manually
              </div>
            </div>
          </Link>
          <Link
            to="/dashboard/slips?tab=list"
            className="rounded-xl border border-hairline bg-surface-1 p-5 flex items-center gap-4 hover:bg-surface-2 transition"
          >
            <BookOpen className="h-8 w-8 text-emerald-500 shrink-0" />
            <div>
              <div className="font-bold text-ink">View Today&apos;s Slips</div>
              <div className="text-xs text-ink-muted mt-0.5">
                Check slips already recorded today
              </div>
            </div>
          </Link>
        </div>
      </div>
    );
  }

  const isLocked = Boolean(pipelineSnapshot?.is_locked);
  const dateObject = new Date(date);
  const formattedDateHeader = dateObject
    .toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    })
    .replace(/\//g, "-");

  const cashPaymentsForDate = (paymentsData?.items ?? [])
    .map((p) => {
      const cashPart =
        p.payment_mode === "CASH"
          ? Number(p.amount ?? 0)
          : p.payment_mode === "SPLIT"
            ? Number(p.cash_amount ?? 0)
            : 0;
      return {
        uuid: p.uuid,
        customer_name: p.customer_name,
        amount: cashPart,
      };
    })
    .filter((p) => p.amount > 0);

  const totalCashPayments = cashPaymentsForDate.reduce((sum, p) => sum + p.amount, 0);

  const upiPaymentsForDate = (paymentsData?.items ?? [])
    .map((p) => {
      const upiPart =
        p.payment_mode === "UPI"
          ? Number(p.amount ?? 0)
          : p.payment_mode === "SPLIT"
            ? Number(p.bank_amount ?? 0)
            : 0;
      const ref = (p.reference_number || "").trim();
      const handleLabel = ref.includes(":") ? ref.split(":").slice(1).join(":") : ref || "UPI";
      return {
        uuid: p.uuid,
        kind: "UPI_PAYMENT" as const,
        typeLabel: "UPI",
        quantity_liters: 0,
        customer_name: `Jama: ${p.customer_name} [${handleLabel}]`,
        amount: upiPart,
        isLoan: false,
        handleLabel,
      };
    })
    .filter((p) => p.amount > 0);

  // Keep exact insertion sequence (income API defaults to id DESC, so reverse as fallback when created_at is absent).
  const rawIncomesChrono = [...(incomesData?.items ?? [])].reverse().sort((a, b) => {
    if (a.created_at && b.created_at) {
      return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    }
    return 0;
  });

  const realExpenses = rawIncomesChrono
    .filter(
      (item) =>
        item.kind === "EXPENSE" &&
        (item.category || "").toLowerCase() !== "procurement" &&
        (item.category || "").toLowerCase() !== "cash adjustment" &&
        !(item.description || "").startsWith("Procurement of ")
    )
    .map((item) => {
      const isFuelExp = (item.category || "").toLowerCase() === "fuel expense";
      const isLoan = Boolean(item.customer_uuid || item.category === "Customer Loan");
      return {
        uuid: item.uuid,
        kind: "EXPENSE" as const,
        typeLabel: isFuelExp ? "Fuel" : isLoan ? "Loan" : "Exp",
        quantity_liters: Number(item.quantity_liters ?? 0),
        customer_name: isFuelExp
          ? `${item.description}${item.fuel_type ? ` [${item.fuel_type}]` : ""}`
          : item.customer_name
            ? `${item.description} (${item.customer_name})`
            : `${item.description} (${item.payment_mode})`,
        amount: Number(item.amount ?? 0),
        isLoan,
        createdAtMs: item.created_at ? new Date(item.created_at).getTime() : null,
      };
    });

  const extractInterestCustomer = (item: { category?: string | null; description?: string | null }): string | null => {
    if ((item.category || "").toLowerCase() !== "interest income") return null;
    const desc = (item.description || "").trim();
    const match = desc.match(/^Interest received\s+[—-]\s+(.+?)(?:\s+\(Ref:.*\))?$/i);
    return match ? match[1].trim().toLowerCase() : null;
  };

  const realCashOtherIncomes = rawIncomesChrono
    .filter(
      (item) =>
        item.kind === "INCOME" &&
        item.payment_mode === "CASH" &&
        (item.category || "").toLowerCase() !== "cash adjustment"
    )
    .map((item) => ({
      uuid: item.uuid,
      customer_name: `${item.description} [CASH]`,
      interestFor: extractInterestCustomer(item),
      amount: Number(item.amount ?? 0),
    }));

  const matchedCashInterestUuids = new Set<string>();
  const cashInterestByPaymentUuid = new Map<string, typeof realCashOtherIncomes>();
  for (const p of cashPaymentsForDate) {
    const key = p.customer_name.trim().toLowerCase();
    const matches = realCashOtherIncomes.filter(
      (inc) => inc.interestFor === key && !matchedCashInterestUuids.has(inc.uuid)
    );
    if (matches.length > 0) {
      matches.forEach((m) => matchedCashInterestUuids.add(m.uuid));
      cashInterestByPaymentUuid.set(p.uuid, matches);
    }
  }
  const unpairedCashOtherIncomes = realCashOtherIncomes.filter(
    (inc) => !matchedCashInterestUuids.has(inc.uuid)
  );

  const realUpiOtherIncomes = rawIncomesChrono
    .filter(
      (item) =>
        item.kind === "INCOME" &&
        item.payment_mode !== "CASH" &&
        (item.category || "").toLowerCase() !== "cash adjustment"
    )
    .map((item) => {
      const mode = item.payment_mode || "UPI";
      const intCust = extractInterestCustomer(item);
      return {
        uuid: item.uuid,
        kind: "UPI_INCOME" as const,
        typeLabel: intCust ? "Int" : `${mode}+`,
        modeLabel: mode,
        quantity_liters: 0,
        interestFor: intCust,
        customer_name: intCust
          ? `${item.description.replace(/^Interest received\s+[—-]\s+/i, "")} — Interest [${mode}]`
          : `${item.description} [${mode}]`,
        amount: Number(item.amount ?? 0),
        isLoan: false,
      };
    });

  const matchedUpiInterestUuids = new Set<string>();
  const interleavedUpiPaymentRows: (
    | (typeof upiPaymentsForDate)[number]
    | (typeof realUpiOtherIncomes)[number]
  )[] = [];
  for (const p of upiPaymentsForDate) {
    interleavedUpiPaymentRows.push(p);
    const rawCust = p.customer_name.replace(/^Jama:\s*/i, "").replace(/\s*\[.*\]$/, "").trim().toLowerCase();
    for (const inc of realUpiOtherIncomes) {
      if (inc.interestFor === rawCust && !matchedUpiInterestUuids.has(inc.uuid)) {
        matchedUpiInterestUuids.add(inc.uuid);
        interleavedUpiPaymentRows.push(inc);
      }
    }
  }
  const unpairedUpiOtherIncomes = realUpiOtherIncomes.filter(
    (inc) => !matchedUpiInterestUuids.has(inc.uuid)
  );

  const totalExpensesAmount = realExpenses.reduce((s, e) => s + e.amount, 0);

  const activeVouchers = vouchersData?.items?.length
    ? vouchersData.items.map((v) => ({
      uuid: v.uuid,
      kind: "VOUCHER" as const,
      paymentMode: v.payment_mode,
      typeLabel:
        v.payment_mode === "CREDIT"
          ? "Credit"
          : v.payment_mode === "BPCL"
            ? "BPCL"
            : v.payment_mode === "BANK"
              ? "Bank"
              : v.payment_mode === "CARD"
                ? "Card"
                : v.payment_mode === "UPI"
                  ? "UPI"
                  : "Cash",
      quantity_liters: Number(v.quantity_liters ?? 0),
      customer_name:
        (v.customer_name || "Cash Customer") +
        (v.vehicle_number ? ` (${v.vehicle_number})` : ""),
      amount: Number(v.total_amount ?? 0),
      isLoan: false,
      voucher: v,
      createdAtMs: v.created_at ? new Date(v.created_at).getTime() : null,
    }))
    : [];

  // Auto-grouped per-UPI-account rows (always show configured handles after slip records)
  const autoUpiRows = (upiSummaryData?.items ?? [])
    .filter((u) => u.upi_uuid !== "unassigned" || Number(u.amount ?? 0) > 0)
    .map((u) => ({
      uuid: `upi-sum-${u.upi_uuid}`,
      kind: "UPI_SUMMARY" as const,
      typeLabel: "UPI",
      quantity_liters: Number(u.quantity_liters ?? 0),
      customer_name: `${u.name}${u.provider && u.provider !== "UPI" ? ` (${u.provider})` : ""}${u.txn_count ? ` [${u.txn_count}]` : ""}`,
      amount: Number(u.amount ?? 0),
      isLoan: false,
    }));

  const nonUpiVouchers = activeVouchers.filter(
    (v) => v.paymentMode !== "UPI" && v.paymentMode !== "CASH" && v.paymentMode !== "BANK"
  );
  const posBankVouchers = activeVouchers.filter((v) => v.paymentMode === "BANK");
  const totalPosBankAmount = posBankVouchers.reduce((sum, item) => sum + item.amount, 0);
  const totalPosBankQty = posBankVouchers.reduce((sum, item) => sum + item.quantity_liters, 0);
  const posSummaryRow = {
    uuid: "pos-bank-sum",
    kind: "POS_SUMMARY" as const,
    typeLabel: "POS",
    quantity_liters: totalPosBankQty,
    customer_name: `POS / Direct Bank${posBankVouchers.length ? ` [${posBankVouchers.length}]` : ""}`,
    amount: totalPosBankAmount,
    isLoan: false,
  };
  const totalNonUpiVouchers = nonUpiVouchers.reduce((sum, item) => sum + item.amount, 0);
  const totalAutoUpiAmount = autoUpiRows.reduce((sum, item) => sum + item.amount, 0);
  const totalVouchersAndUpi =
    totalNonUpiVouchers + totalAutoUpiAmount + totalPosBankAmount + debitAdjustmentsTotal;

  // Link cash deposits recorded in Cash & Bank for this business date.
  const bankDepositsForDate = (bankTransactions ?? [])
    .filter(
      (t) =>
        t.transaction_type === "DEPOSIT" &&
        String(t.transaction_date).slice(0, 10) === date
    )
    .map((t) => ({
      uuid: `bank-dep-${t.uuid}`,
      txn: t,
      kind: "BANK_DEPOSIT" as const,
      typeLabel: "Dep",
      quantity_liters: 0,
      customer_name: `${t.bank_account_name || "Bank"}${t.reference_number ? ` · Ref: ${t.reference_number}` : ""}`,
      amount: Number(t.amount ?? 0),
      isLoan: false,
    }));
  const bankDepositsTotal = bankDepositsForDate.reduce((sum, d) => sum + d.amount, 0);
  // Automatically use linked Cash & Bank deposits when present; otherwise use manual prevDeposit.
  const effectiveDeposit = bankDepositsTotal > 0 ? bankDepositsTotal : prevDeposit;

  // All Left-Page rows stay on one expandable sheet (no Sheet 1/2 pagination).
  // Grouped cleanly: Slips & Credit | UPI & POS Accounts | Expenses & Loans | Bank Deposits.
  // Note: realUpiOtherIncomes and upiPaymentsForDate are display-only detail lines (already counted in autoUpiRows).
  const combinedLeftRows = [
    ...nonUpiVouchers,
    ...realExpenses,
    ...autoUpiRows,
    posSummaryRow,
    ...unpairedUpiOtherIncomes,
    ...interleavedUpiPaymentRows,
    ...bankDepositsForDate,
  ];
  const visibleLeftRows = [
    ...(nonUpiVouchers.length > 0
      ? [
        {
          uuid: "sec-slips",
          kind: "SECTION" as const,
          label: "Slips & Credit",
          total: totalNonUpiVouchers,
          tone: "blue" as const,
        },
        ...nonUpiVouchers,
      ]
      : []),
    {
      uuid: "sec-upi",
      kind: "SECTION" as const,
      label: "UPI & POS Accounts",
      total: totalAutoUpiAmount + totalPosBankAmount,
      tone: "emerald" as const,
    },
    ...autoUpiRows,
    posSummaryRow,
    ...unpairedUpiOtherIncomes,
    ...interleavedUpiPaymentRows,
    ...(realExpenses.length > 0
      ? [
        {
          uuid: "sec-exp",
          kind: "SECTION" as const,
          label: "Expenses & Loans",
          total: totalExpensesAmount,
          tone: "red" as const,
        },
        ...realExpenses,
      ]
      : []),
    ...(bankDepositsForDate.length > 0
      ? [
        {
          uuid: "sec-dep",
          kind: "SECTION" as const,
          label: "Cash Deposits (Cash & Bank)",
          total: bankDepositsTotal,
          tone: "teal" as const,
        },
        ...bankDepositsForDate,
      ]
      : []),
  ];

  function triggerPageTurn(dir: "next" | "prev") {
    if (isFlipping) return;
    setIsFlipping(true);
    setFlipDirection(dir);

    setTimeout(() => {
      const [y, m, dayVal] = date.split("-").map(Number);
      const d = new Date(y, m - 1, dayVal + (dir === "next" ? 1 : -1));
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const dd = String(d.getDate()).padStart(2, "0");
      setDate(`${yyyy}-${mm}-${dd}`);
    }, 350);

    setTimeout(() => {
      setIsFlipping(false);
      setFlipDirection(null);
    }, 700);
  }

  const grandTotalLeft =
    totalCashCounted + totalVouchersAndUpi + totalExpensesAmount + cashHome + effectiveDeposit;

  // Map Nozzles using live editable drafts (Opening, Closing, Net)
  // For SardarJi And Sons (SAS), match the physical paper-register face order:
  //   MPD 1 | MPD 2 → N1 N2 | N2 N1   then   N3 N4 | N4 N3
  //   MPD 3 | MPD 4 → N3 N4 | A1 B1   then   N1 N2 | A2 B2
  const isSardarJiPump =
    (activePump?.code || "").toUpperCase() === "SAS" ||
    (activePump?.name || "").toLowerCase().includes("sardar");
  const sardarJiOrder: Record<string, string[]> = {
    MPD1: ["N1", "N2", "N3", "N4"],
    MPD2: ["N2", "N1", "N4", "N3"],
    MPD3: ["N3", "N4", "N1", "N2"],
    MPD4: ["A1", "B1", "A2", "B2"],
  };
  const compareNozzlesForDisp = (dispName: string, aName: string, bName: string): number => {
    if (isSardarJiPump) {
      const dKey = dispName.toUpperCase().replace(/[^A-Z0-9]/g, "");
      const seq = sardarJiOrder[dKey];
      if (seq) {
        const normNoz = (n: string) =>
          n.toUpperCase().replace(/\s+/g, "").replace(/^(N|A|B)(\d)\2+$/, "$1$2");
        const ai = seq.indexOf(normNoz(aName));
        const bi = seq.indexOf(normNoz(bName));
        if (ai !== -1 && bi !== -1) return ai - bi;
        if (ai !== -1) return -1;
        if (bi !== -1) return 1;
      }
    }
    return aName.localeCompare(bName, undefined, { numeric: true });
  };

  // Sort dispensers & nozzles naturally (or SardarJi's custom order) so idx (Enter order) matches visual layout.
  const orderedNozzleItems = nozzleData?.items?.length
    ? (() => {
      const byDisp = new Map<string, typeof nozzleData.items>();
      for (const item of nozzleData.items) {
        const dName = item.dispenser_name || (item.fuel_type === "DIESEL" ? "HSD I" : "MS I");
        if (!byDisp.has(dName)) {
          byDisp.set(dName, []);
        }
        byDisp.get(dName)!.push(item);
      }
      const dispOrder = [...byDisp.keys()].sort((a, b) =>
        isSardarJiPump ? a.localeCompare(b, undefined, { numeric: true }) : 0
      );
      return dispOrder.flatMap((dName) =>
        [...(byDisp.get(dName) || [])].sort((a, b) =>
          compareNozzlesForDisp(dName, a.nozzle_name, b.nozzle_name)
        )
      );
    })()
    : [];

  const activeNozzles = orderedNozzleItems.length
    ? orderedNozzleItems.map((item, idx) => {
      const draftItem = nozzleDrafts[item.nozzle_uuid];
      const openStr = draftItem?.opening ?? String(Number(item.opening_reading) || 0);
      const openNum = Number(openStr) || 0;
      const closeStr =
        draftItem?.closing ?? (item.closing_reading != null ? String(item.closing_reading) : "");
      const closeNum =
        closeStr !== "" && !Number.isNaN(Number(closeStr)) ? Number(closeStr) : null;
      const testingNum =
        draftItem?.testing !== undefined
          ? Number(draftItem.testing) || 0
          : Number(item.testing) || 0;
      const interimStr =
        draftItem?.interim6am ??
        (item.interim_6am_reading != null ? String(item.interim_6am_reading) : "");
      const meterCap = Number(item.meter_capacity) || 999999;

      const rawSales =
        closeNum != null
          ? closeNum - openNum
          : draftItem?.net !== undefined && draftItem.net !== "" && !Number.isNaN(Number(draftItem.net))
            ? Number(draftItem.net)
            : 0;
      const netVol = rawSales;
      const netStr =
        draftItem?.net ?? (closeNum != null ? fmtTrim(rawSales) : "");

      return {
        idx,
        nozzle_uuid: item.nozzle_uuid,
        nozzle_name: item.nozzle_name,
        dispenser_name: item.dispenser_name || (item.fuel_type === "DIESEL" ? "HSD I" : "MS I"),
        fuel_type: item.fuel_type,
        opening_reading: openNum,
        opening_str: openStr,
        yesterday_closing: item.yesterday_closing ?? null,
        closing_reading: closeNum,
        closing_str: closeStr,
        net_str: netStr,
        interim_str: interimStr,
        meter_capacity: meterCap,
        testing: testingNum,
        hasReading: closeNum != null || netStr !== "",
        rawSales,
        netVol,
      };
    })
    : [];

  const mismatchedOpenings = activeNozzles.filter(
    (n) => n.yesterday_closing !== null && Math.abs(n.opening_reading - n.yesterday_closing) > 0.01
  );

  const syncOpeningsFromLastClosing = () => {
    setNozzleDrafts((prev) => {
      const next = { ...prev };
      for (const n of mismatchedOpenings) {
        if (n.yesterday_closing === null) continue;
        const cur = next[n.nozzle_uuid] ?? {
          opening: String(n.opening_reading),
          closing: n.closing_str,
          net: n.net_str,
          interim6am: n.interim_str,
          testing: String(n.testing || 0),
        };
        const yStr = String(n.yesterday_closing);
        const cStr = cur.closing;
        const netStr = cur.net;
        // Keep Net L unchanged when syncing Opening — shift Closing accordingly.
        const nextClosing =
          netStr !== "" && !Number.isNaN(Number(netStr))
            ? fmtTrim(n.yesterday_closing + Number(netStr))
            : cStr;
        const nextNet =
          netStr !== "" && !Number.isNaN(Number(netStr))
            ? netStr
            : cStr !== "" && !Number.isNaN(Number(cStr))
              ? fmtTrim(Number(cStr) - n.yesterday_closing)
              : cur.net;
        next[n.nozzle_uuid] = {
          ...cur,
          opening: yStr,
          openingEdited: false,
          closing: nextClosing,
          net: nextNet,
        };
      }
      persistNozzleDrafts(next);
      return next;
    });
    toast.success(`Synced ${mismatchedOpenings.length} opening reading(s) from last day closing.`);
  };

  const groupedDispensers: Record<string, typeof activeNozzles> = {};
  activeNozzles.forEach((item) => {
    if (!groupedDispensers[item.dispenser_name]) {
      groupedDispensers[item.dispenser_name] = [];
    }
    groupedDispensers[item.dispenser_name].push(item);
  });
  Object.entries(groupedDispensers).forEach(([dispName, list]) =>
    list.sort((a, b) => compareNozzlesForDisp(dispName, a.nozzle_name, b.nozzle_name))
  );

  const rawSalesByFuel: Record<string, number> = { DIESEL: 0, PETROL: 0, SPEED: 0 };
  const nozzleTestingByFuel: Record<string, number> = { DIESEL: 0, PETROL: 0, SPEED: 0 };
  activeNozzles.forEach((item) => {
    const key = normalizeFuelType(item.fuel_type);
    rawSalesByFuel[key] = (rawSalesByFuel[key] || 0) + item.rawSales;
    nozzleTestingByFuel[key] = (nozzleTestingByFuel[key] || 0) + item.testing;
  });

  const getTankStorageTestingFor = (targetKey: "DIESEL" | "PETROL" | "SPEED"): number => {
    try {
      const perTankSaved = localStorage.getItem("per_tank_testing_map");
      if (perTankSaved) {
        const perTankMap: Record<string, number> = JSON.parse(perTankSaved);
        const cachedTanks: any[] = queryClient.getQueryData(["tanks"]) || [];
        if (cachedTanks.length > 0) {
          let tankSum = 0;
          let foundMatchingTank = false;
          cachedTanks.forEach((tank: any) => {
            if (normalizeFuelType(tank.fuel_type) === targetKey && perTankMap[tank.uuid] !== undefined) {
              tankSum += Number(perTankMap[tank.uuid]) || 0;
              foundMatchingTank = true;
            }
          });
          if (foundMatchingTank) return tankSum;
        }
      }
    } catch {
      // ignore
    }
    return 0;
  };

  const getTestingFor = (targetKey: "DIESEL" | "PETROL" | "SPEED"): number =>
    (nozzleTestingByFuel[targetKey] || 0) + getTankStorageTestingFor(targetKey);

  const hsdSummary = {
    rawQty: rawSalesByFuel["DIESEL"] || 0,
    testing: getTestingFor("DIESEL"),
    netVol: Math.max(0, (rawSalesByFuel["DIESEL"] || 0) - getTestingFor("DIESEL")),
  };
  const msSummary = {
    rawQty: rawSalesByFuel["PETROL"] || 0,
    testing: getTestingFor("PETROL"),
    netVol: Math.max(0, (rawSalesByFuel["PETROL"] || 0) - getTestingFor("PETROL")),
  };
  const speedSummary = {
    rawQty: rawSalesByFuel["SPEED"] || 0,
    testing: getTestingFor("SPEED"),
    netVol: Math.max(0, (rawSalesByFuel["SPEED"] || 0) - getTestingFor("SPEED")),
  };

  const hsdAmt = hsdSummary.netVol * hsdRate;
  const msAmt = msSummary.netVol * msRate;
  const speedAmt = speedSummary.netVol * msRate2;
  const totalCalculatedFuelSales = hsdAmt + msAmt + speedAmt;
  const totalLitersLive = hsdSummary.netVol + msSummary.netVol + speedSummary.netVol;
  const otherCashIncomeTotal = realCashOtherIncomes.reduce((s, r) => s + r.amount, 0);
  // Single source of truth for Cash Available displayed above & included in Right Page Grand Total.
  const cashAvailableForRegister = Math.round(
    Number(liquidSummary?.total_cash_available ?? totalCashCounted)
  );
  // Right Page Grand Total matches every visible Right Page line above it (not bank deposits, which are Left Page outflows).
  const grandTotalRight =
    totalCalculatedFuelSales +
    ledgerInterest +
    totalCashPayments +
    otherCashIncomeTotal +
    cashAvailableForRegister;

  const expectedCash = pipelineSnapshot?.cash_proof?.expected_drawer_cash ?? 0;
  const cashVariance = Math.round((totalCashCounted - expectedCash) * 100) / 100;
  const profit = pipelineSnapshot?.profit;

  const handleSendWhatsAppSummary = () => {
    const creditTotal = pipelineSnapshot?.vouchers?.credit_sales ?? 0;
    const digitalTotal =
      (pipelineSnapshot?.vouchers?.upi_sales ?? 0) +
      (pipelineSnapshot?.vouchers?.card_sales ?? 0);
    const expensesTotal = pipelineSnapshot?.cash_proof?.cash_expenses ?? totalExpensesAmount;
    const varianceStr = `${cashVariance >= 0 ? "+" : ""}${formatCurrency(cashVariance)}`;
    const lines = [
      `*${stationName} — 8 PM Daily Register (${date})*`,
      `• Fuel Sold: ${totalLitersLive.toFixed(1)} L (${formatCurrency(totalCalculatedFuelSales)})`,
      `• Credit Slips: ${formatCurrency(creditTotal)}`,
      `• UPI / Card: ${formatCurrency(digitalTotal)}`,
      `• Expenses & Loans: ${formatCurrency(expensesTotal)}`,
      `• Bank Deposit: ${formatCurrency(effectiveDeposit)}`,
      `• Cash Counted: ${formatCurrency(totalCashCounted)} (Expected ${formatCurrency(expectedCash)} | ${varianceStr})`,
      `• Net Profit: ${formatCurrency(profit?.net_profit ?? 0)}`,
    ];
    if (isLocked) lines.push("Status: CLOSED & LOCKED");
    window.open(getWhatsAppShareUrl(null, lines.join("\n")), "_blank", "noopener,noreferrer");
  };

  const hasCommissionConfigured = profit?.margin_source !== "UNCONFIGURED";
  const hasNozzlesConfigured = activeNozzles.length > 0;
  const hasUpiConfigured = (upiAccounts?.length ?? 0) > 0;
  const needsStationSetup = !hasNozzlesConfigured || !hasUpiConfigured || !hasCommissionConfigured;

  const renderCustomerDropdown = (onPicked?: () => void) => {
    if (
      (leftMode !== "CREDIT" && leftMode !== "LEND_CASH") ||
      !leftCustomerSuggestOpen ||
      customerMatches.length === 0
    ) {
      return null;
    }
    return (
      <div className="absolute left-0 right-0 top-full mt-1 z-50 rounded-xl border border-hairline-strong bg-surface-1 shadow-2xl p-1 max-h-48 overflow-y-auto font-sans">
        {customerMatches.map((c) => (
          <button
            key={c.uuid}
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              setLeftParticulars(c.name);
              setLeftCustomerUuid(c.uuid);
              setLeftCustomerSuggestOpen(false);
              onPicked?.();
            }}
            className="w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-surface-2 cursor-pointer"
          >
            <span className="font-semibold text-ink truncate">{c.name}</span>
            <span className="font-mono text-[11px] font-bold text-fuel-amber shrink-0">
              {formatCurrency(c.outstanding_balance ?? 0)}
            </span>
          </button>
        ))}
      </div>
    );
  };

  const isWideLayout = mobileBookView === "book" || isBookFullscreen;
  const useCompactNozzleCards = isCompactViewport && !isWideLayout;
  const leftGridCols = isWideLayout
    ? "grid-cols-[62px_54px_1fr_92px]"
    : "grid-cols-[54px_40px_1fr_68px] sm:grid-cols-[62px_54px_1fr_92px]";

  const bookBaseW = 1040;
  const measuredBookH = Math.max(820, bookShellRef.current?.scrollHeight || 840);
  const availW = Math.max(260, fsViewport.w - 24);
  const availH = Math.max(260, fsViewport.h - 64);
  const fsScale = isRotatedLandscape
    ? Math.min(availH / bookBaseW, availW / measuredBookH, 1.25)
    : Math.min(availW / bookBaseW, availH / measuredBookH, 1.15);

  return (
    <div className="space-y-4 min-w-0 pb-24 lg:pb-0 print-container">
      {/* PetroByte / PetrolSoft ERP Header + 4-Block Summary */}
      <section className="surface-card no-print">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2 sm:gap-3 bg-surface-2/60 border-b border-hairline rounded-t-2xl px-3 py-2.5 sm:px-5 sm:py-3.5">
          <div className="hidden sm:block min-w-0 space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-base font-bold tracking-tight text-ink">Register Book</h2>
              <StatusBadge variant={isLocked ? "LOCKED" : "OPEN"} showDot />
              {isLocked && !isAdmin && (
                <span className="text-[11px] font-medium text-ink-muted">
                  (Admin can reopen)
                </span>
              )}
            </div>
          </div>

          {/* Mobile Compact 1-Row Bar (< sm): Date + Lock/Reopen + ⋯ */}
          <div className="flex sm:hidden items-center gap-1.5 w-full relative">
            <div className="flex flex-1 min-w-0 items-center justify-between bg-surface-2 border border-hairline px-0.5 rounded-xl h-10 overflow-hidden">
              <button
                type="button"
                onClick={() => triggerPageTurn("prev")}
                disabled={isFlipping}
                className="flex h-8 w-7 items-center justify-center rounded-lg hover:bg-surface-3 text-ink transition disabled:opacity-30 cursor-pointer shrink-0"
              >
                <ChevronLeft size={16} />
              </button>
              <input
                type="date"
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                }}
                className="bg-transparent text-[11px] font-mono font-bold text-ink outline-none px-0.5 text-center border-none focus:ring-0 min-w-0 w-full cursor-pointer"
              />
              <button
                type="button"
                onClick={() => triggerPageTurn("next")}
                disabled={isFlipping}
                className="flex h-8 w-7 items-center justify-center rounded-lg hover:bg-surface-3 text-ink transition disabled:opacity-30 cursor-pointer shrink-0"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            {isLocked && isAdmin ? (
              <Button
                size="sm"
                type="button"
                variant="outline"
                disabled={reopenMutation.isPending}
                onClick={handleReopenDay}
                className="h-10 px-3 shrink-0 border-amber-500/40 text-amber-600 dark:text-amber-400 font-semibold"
              >
                <Unlock className="h-3.5 w-3.5 mr-1" />
                {reopenMutation.isPending ? t("Opening...") : t("Reopen")}
              </Button>
            ) : (
              <Button
                size="sm"
                type="button"
                disabled={isLocked || closeDayMutation.isPending}
                onClick={handleLockDay}
                className="h-10 px-3 shrink-0 font-semibold"
              >
                <Lock className="h-3.5 w-3.5 mr-1" />
                {isLocked ? t("Locked") : closeDayMutation.isPending ? t("Locking...") : t("Lock Day")}
              </Button>
            )}

            <button
              type="button"
              onClick={() => setMobileMoreOpen((v) => !v)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-hairline bg-surface-2 text-ink cursor-pointer"
              aria-label="More register actions"
              aria-expanded={mobileMoreOpen}
            >
              <MoreVertical size={16} />
            </button>

            {mobileMoreOpen && (
              <>
                <button
                  type="button"
                  aria-label="Close menu"
                  onClick={() => setMobileMoreOpen(false)}
                  className="fixed inset-0 z-40 cursor-default"
                />
                <div className="absolute right-0 top-12 z-50 w-44 rounded-xl border border-hairline bg-surface-1 p-1.5 shadow-2xl space-y-1 text-xs">
                  {!isLocked && (
                    <button
                      type="button"
                      disabled={saveReadingsMutation.isPending || activeNozzles.length === 0}
                      onClick={() => {
                        setMobileMoreOpen(false);
                        saveReadingsMutation.mutate();
                      }}
                      className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-ink font-semibold hover:bg-surface-2 cursor-pointer disabled:opacity-50"
                    >
                      <Save size={13} /> {t("Save Readings")}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      refetchVouchers();
                      refetchNozzles();
                      refetchSnapshot();
                    }}
                    className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-ink hover:bg-surface-2 cursor-pointer"
                  >
                    <RefreshCw size={13} /> Reload Data
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      handleSendWhatsAppSummary();
                    }}
                    className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-emerald-700 dark:text-emerald-400 font-semibold hover:bg-surface-2 cursor-pointer"
                  >
                    <MessageCircle size={13} /> WhatsApp
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      window.print();
                    }}
                    className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-ink hover:bg-surface-2 cursor-pointer"
                  >
                    <Printer size={13} /> {t("Print")}
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Desktop / Tablet Toolbar (sm+) */}
          <div data-tour="register-actions" className="hidden sm:flex sm:flex-wrap sm:items-center gap-2">
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => {
                  refetchVouchers();
                  refetchNozzles();
                  refetchSnapshot();
                }}
                className="flex items-center justify-center h-10 w-10 sm:h-9 sm:w-9 shrink-0 rounded-xl border border-hairline bg-surface-2 text-ink hover:bg-surface-3 transition cursor-pointer"
                title="Reload Data"
              >
                <RefreshCw size={15} />
              </button>

              <div className="flex flex-1 sm:flex-initial items-center justify-between bg-surface-2 border border-hairline p-1 rounded-xl h-10 sm:h-9">
                <button
                  type="button"
                  onClick={() => triggerPageTurn("prev")}
                  disabled={isFlipping}
                  className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-lg hover:bg-surface-3 text-ink transition disabled:opacity-30 cursor-pointer"
                >
                  <ChevronLeft size={16} />
                </button>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                  }}
                  className="bg-transparent text-xs font-mono font-bold text-ink outline-none px-1 text-center border-none focus:ring-0 w-28 sm:w-32 cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => triggerPageTurn("next")}
                  disabled={isFlipping}
                  className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-lg hover:bg-surface-3 text-ink transition disabled:opacity-30 cursor-pointer"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
              <Button
                size="sm"
                disabled={isLocked || saveReadingsMutation.isPending || activeNozzles.length === 0}
                onClick={() => saveReadingsMutation.mutate()}
                variant={hasUnsavedReadings ? "default" : "outline"}
                className="h-10 sm:h-9"
              >
                <Save className="h-3.5 w-3.5 mr-1.5" />
                {saveReadingsMutation.isPending
                  ? t("Saving...")
                  : hasUnsavedReadings
                    ? t("Save Readings *")
                    : t("Save Readings")}
              </Button>

              <Button
                size="sm"
                type="button"
                variant="outline"
                data-tour="register-fullscreen"
                onClick={() => toggleFullscreenBook()}
                className="h-10 sm:h-9 border-fuel-amber/40 text-fuel-amber hover:bg-fuel-amber/10"
                title="Open Full Book in Full Screen"
              >
                <Maximize2 size={14} className="mr-1.5" />
                <span>{t("Full Screen")}</span>
              </Button>

              <Button
                size="sm"
                type="button"
                variant="outline"
                onClick={() => setIsRegisterMinimized((p) => !p)}
                className="h-10 sm:h-9"
                title={isRegisterMinimized ? "Expand Register" : "Minimize Register"}
              >
                {isRegisterMinimized ? (
                  <>
                    <Maximize2 size={14} className="mr-1.5" />
                    <span>{t("Expand")}</span>
                  </>
                ) : (
                  <>
                    <Minimize2 size={14} className="mr-1.5" />
                    <span>{t("Minimize")}</span>
                  </>
                )}
              </Button>

              <Button
                size="sm"
                variant="outline"
                onClick={() => window.print()}
                className="h-10 sm:h-9"
              >
                <Printer size={14} className="mr-1.5" />
                <span>{t("Print")}</span>
              </Button>

              {isLocked && isAdmin ? (
                <Button
                  size="sm"
                  type="button"
                  variant="outline"
                  disabled={reopenMutation.isPending}
                  onClick={handleReopenDay}
                  className="h-10 sm:h-9 border-amber-500/40 text-amber-600 dark:text-amber-400 font-semibold"
                >
                  <Unlock size={14} className="mr-1.5" />
                  <span>{reopenMutation.isPending ? t("Reopening...") : t("Reopen Day")}</span>
                </Button>
              ) : (
                <Button
                  size="sm"
                  type="button"
                  disabled={isLocked || closeDayMutation.isPending}
                  onClick={handleLockDay}
                  className="h-10 sm:h-9 font-semibold"
                >
                  <Lock size={14} className="mr-1.5" />
                  <span>{isLocked ? t("Locked") : closeDayMutation.isPending ? t("Saving...") : t("Lock Day")}</span>
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Phone-only local draft indicator */}
        {!isLocked && (
          <div
            role="status"
            className="mx-3 sm:mx-4 my-2 rounded-lg border border-[#92400E]/25 bg-[#FEF3C7] px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-[#92400E]"
          >
            <span className="sm:hidden">Draft on phone — tap Lock Day to save to server.</span>
            <span className="hidden sm:inline">Draft saved on this phone only — save meters and lock the day to store on server.</span>
          </div>
        )}

        {/* PetrolSoft 4 Colored-Accent Summary Blocks (sm+) */}
        <div className="hidden sm:grid sm:grid-cols-2 lg:grid-cols-4 gap-3 p-4 tabular-nums">
          <div className="rounded-xl border border-hairline border-t-2 border-t-blue-600 bg-surface-1 px-3.5 py-2.5 min-w-0">
            <span className="pl-micro-label block truncate">{t("Fuel Sold (Meters)")}</span>
            <p className="mt-1 font-mono text-lg font-bold text-ink truncate">
              {formatCurrency(totalCalculatedFuelSales)}
            </p>
            <span className="text-[11px] font-mono text-ink-muted">{totalLitersLive.toFixed(1)} L dispensed</span>
          </div>
          <div className="rounded-xl border border-hairline border-t-2 border-t-indigo-600 bg-surface-1 px-3.5 py-2.5 min-w-0">
            <span className="pl-micro-label block truncate">Slips &amp; Digital</span>
            <p className="mt-1 font-mono text-lg font-bold text-ink truncate">
              {formatCurrency(totalVouchersAndUpi)}
            </p>
            <span className="text-[11px] font-mono text-ink-muted">{combinedLeftRows.length} entries recorded</span>
          </div>
          <div className="rounded-xl border border-hairline border-t-2 border-t-emerald-600 bg-surface-1 px-3.5 py-2.5 min-w-0">
            <span className="pl-micro-label block truncate">Drawer Cash</span>
            <p className="mt-1 font-mono text-lg font-bold text-emerald-600 dark:text-emerald-400 truncate">
              {formatCurrency(totalCashCounted)}
            </p>
            <span className="text-[11px] font-mono text-ink-muted">Counted denominations</span>
          </div>
          <div className="rounded-xl border border-hairline border-t-2 border-t-amber-500 bg-surface-1 px-3.5 py-2.5 min-w-0">
            <span className="pl-micro-label block truncate">Cash Variance</span>
            <p
              className={`mt-1 font-mono text-lg font-bold truncate ${Math.abs(cashVariance) <= 10
                ? "text-emerald-600 dark:text-emerald-400"
                : cashVariance < 0
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-amber-600 dark:text-amber-400"
                }`}
            >
              {cashVariance >= 0 ? "+" : ""}
              {formatCurrency(cashVariance)}
            </p>
            <span className="text-[11px] font-mono text-ink-muted">
              {Math.abs(cashVariance) <= 10 ? "Shift Balanced" : cashVariance < 0 ? "Cash Shortage" : "Cash Excess"}
            </span>
          </div>
        </div>
      </section>

      {/* First-Time Station Setup Checklist (desktop/tablet only so mobile shows Register Book immediately) */}
      {!isBookFullscreen && !setupDismissed && needsStationSetup && (
        <div className="hidden sm:block surface-card p-3 space-y-2 no-print">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-ink">
              <Sparkles size={14} className="text-primary shrink-0" />
              <span>{t("Station Setup Checklist")}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setSetupDismissed(true);
                localStorage.setItem("pl_setup_banner_dismissed", "1");
              }}
              className="text-[11px] font-medium text-ink-muted hover:text-ink cursor-pointer"
            >
              {t("Dismiss")}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            {[
              {
                done: hasNozzlesConfigured,
                label: "1. Add Tanks & Nozzles",
                to: "/dashboard/inventory",
              },
              {
                done: hasUpiConfigured,
                label: "2. Add UPI Accounts (Paytm/GPay)",
                to: "/dashboard/money",
              },
              {
                done: hasCommissionConfigured,
                label: "3. Set Fuel Commission (₹/L)",
                to: "/dashboard/money?tab=profit",
              },
            ].map((item) => (
              <Link
                key={item.label}
                to={item.to}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 font-medium transition ${item.done
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
                  : "border-hairline bg-surface-1 text-ink hover:border-fuel-amber/50"
                  }`}
              >
                <span className="truncate">{item.label}</span>
                {item.done ? (
                  <CheckCircle2 size={14} className="shrink-0" />
                ) : (
                  <span className="text-[11px] font-bold text-fuel-amber shrink-0">Setup →</span>
                )}
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Minimized Register Banner OR Bound Book */}
      {isRegisterMinimized && !isBookFullscreen ? (
        <div className="rounded-xl border border-amber-900/30 bg-[#F7F1E3] text-[#2B2621] px-4 py-3 flex flex-wrap items-center justify-between gap-2 shadow-sm no-print">
          <div className="text-xs font-medium flex flex-wrap items-center gap-3">
            <span className="font-bold text-[#A33A32] font-mono">{formattedDateHeader}</span>
            <span>Fuel: <strong>{formatCurrency(totalCalculatedFuelSales)}</strong></span>
            <span>Slips/UPI: <strong>{formatCurrency(totalVouchersAndUpi)}</strong></span>
            <span>Cash: <strong>{formatCurrency(totalCashCounted)}</strong></span>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => setIsRegisterMinimized(false)} className="h-8 bg-white text-black border-[#A33A32]/30">
              <Maximize2 size={13} className="mr-1.5" /> {t("Show Register")}
            </Button>
            <Button size="sm" onClick={() => toggleFullscreenBook()} className="h-8 bg-[#A33A32] text-white hover:bg-[#8c2e27]">
              <Maximize2 size={13} className="mr-1.5" /> {t("Full Screen")}
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* Unified Mobile View Switcher (compact single bar) */}
          {!isBookFullscreen && mobileBookView === "book" && (
            <div className="lg:hidden grid grid-cols-3 gap-1 rounded-xl border border-hairline bg-surface-2 p-1 text-xs no-print">
              <button
                type="button"
                onClick={() => setMobileBookView("cards")}
                className="min-h-[36px] rounded-lg font-semibold text-ink-muted hover:text-ink cursor-pointer"
              >
                Cards
              </button>
              <button
                type="button"
                className="min-h-[36px] rounded-lg bg-surface-1 shadow-xs font-bold text-ink"
              >
                Book View
              </button>
              <button
                type="button"
                onClick={() => toggleFullscreenBook()}
                className="min-h-[36px] rounded-lg bg-primary font-semibold text-primary-foreground cursor-pointer"
              >
                {t("Full Screen")}
              </button>
            </div>
          )}

          {/* Mobile-First 3-Step Segmented Flow (< lg when mobileBookView === "cards" and not fullscreen) */}
          {mobileBookView === "cards" && !isBookFullscreen && (
            <div className="lg:hidden space-y-3 no-print">
              {/* 3-Step Segmented Header */}
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex flex-1 items-center gap-1 rounded-xl border border-hairline bg-surface-2 p-1">
                  {([
                    { step: 1 as const, label: "Nozzles" },
                    { step: 2 as const, label: "Slips & Exp" },
                    { step: 3 as const, label: "Cash" },
                  ]).map((s) => (
                    <button
                      key={s.step}
                      type="button"
                      onClick={() => setMobileStep(s.step)}
                      className={`flex-1 min-h-[38px] whitespace-nowrap rounded-lg px-2 text-xs font-semibold transition-all cursor-pointer ${mobileStep === s.step
                        ? "bg-[#C2410C] text-white shadow-xs"
                        : "text-ink-muted hover:text-ink"
                        }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setMobileBookView("book")}
                  className="shrink-0 min-h-[38px] rounded-xl border border-amber-900/30 bg-[#F7F1E3] px-2.5 text-xs font-bold text-[#A33A32] cursor-pointer"
                >
                  Book
                </button>
              </div>

              {/* Card 1: Nozzles & Meter Readings */}
              <div data-tour="register-nozzles" className={`surface-card p-3.5 space-y-3 ${mobileStep === 1 ? "" : "hidden"}`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-fuel-amber/15 text-xs font-bold text-fuel-amber">1</span>
                    <h2 className="text-sm font-bold text-ink">{t("Nozzles & Meter Readings")}</h2>
                  </div>
                  <span className="text-xs font-mono font-bold text-fuel-amber">
                    {formatCurrency(totalCalculatedFuelSales)}
                  </span>
                </div>

                {activeNozzles.length === 0 ? (
                  <p className="text-xs text-ink-muted py-2">
                    No nozzles configured.{" "}
                    <Link to="/dashboard/settings?section=prices" className="text-fuel-amber underline">Set up in Settings →</Link>
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {activeNozzles.map((noz) => (
                      <div
                        key={`mc-${noz.nozzle_uuid}`}
                        className="rounded-xl border border-hairline bg-surface-2/60 p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-ink">{noz.nozzle_name}</span>
                          <span className="text-[11px] font-mono text-ink-muted">{noz.dispenser_name}</span>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <label className="space-y-1">
                            <span className="text-[10px] font-medium text-ink-muted block">{t("Opening")}</span>
                            <Input
                              type="number"
                              inputMode="decimal"
                              step="0.01"
                              disabled={isLocked}
                              value={noz.opening_str}
                              onChange={(e) =>
                                handleNozzleFieldChange(noz.nozzle_uuid, "opening", e.target.value, noz.opening_reading, noz.meter_capacity)
                              }
                              className="h-11 font-mono text-sm px-2 tabular-nums"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[10px] font-medium text-ink-muted block">{t("Closing")}</span>
                            <Input
                              type="number"
                              inputMode="decimal"
                              step="0.01"
                              disabled={isLocked}
                              value={noz.closing_str}
                              placeholder="0.00"
                              onChange={(e) =>
                                handleNozzleFieldChange(noz.nozzle_uuid, "closing", e.target.value, noz.opening_reading, noz.meter_capacity)
                              }
                              className="h-11 font-mono text-sm font-bold px-2 tabular-nums"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[10px] font-semibold text-emerald-500 block">{t("Net L")}</span>
                            <Input
                              type="number"
                              inputMode="decimal"
                              step="0.01"
                              min={0}
                              disabled={isLocked}
                              value={noz.net_str}
                              placeholder="0"
                              onKeyDown={blockInvalidNetKey}
                              onChange={(e) =>
                                handleNozzleFieldChange(noz.nozzle_uuid, "net", e.target.value, noz.opening_reading, noz.meter_capacity)
                              }
                              className="h-11 font-mono text-sm font-bold px-2 text-emerald-500 tabular-nums"
                            />
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Card 2: Slips, UPI, Cash Income & Expenses */}
              <div data-tour="register-left-entry" className={`surface-card p-3.5 space-y-3 ${mobileStep === 2 ? "" : "hidden"}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-fuel-amber/15 text-xs font-bold text-fuel-amber">2</span>
                    <h2 className="text-sm font-bold text-ink">{t("Slips, Credit, UPI & Expenses")}</h2>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link
                      to="/dashboard/slips"
                      className="inline-flex items-center gap-1 rounded-lg border border-fuel-amber/40 bg-fuel-amber/10 px-2 py-1 text-[11px] font-bold text-fuel-amber hover:bg-fuel-amber/20"
                    >
                      <Camera size={12} /> Scan Photo
                    </Link>
                    <span className="text-xs font-mono font-bold text-ink">
                      {formatCurrency(totalVouchersAndUpi + totalExpensesAmount)}
                    </span>
                  </div>
                </div>

                {!isLocked && (
                  <div className="space-y-2.5 rounded-xl border border-hairline bg-surface-2/60 p-3">
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={leftMode}
                        onChange={(e) => setLeftMode(e.target.value as LeftEntryMode)}
                        className="h-10 rounded-lg border border-hairline bg-surface-1 px-2.5 text-sm font-semibold text-ink outline-none"
                      >
                        <option value="CREDIT">{t("Credit")}</option>
                        <option value="CASH">{t("Cash Slip")}</option>
                        <option value="INC_CASH">{t("Inc ₹")}</option>
                        <option value="UPI">{t("UPI")}</option>
                        <option value="BANK">POS / Bank</option>
                        <option value="CARD">Card</option>
                        <option value="BPCL">BPCL Card</option>
                        <option value="FUEL_EXP">Fuel Exp</option>
                        <option value="EXP_CASH">{t("Exp ₹")}</option>
                        <option value="EXP_BANK">{t("Exp Bk")}</option>
                        <option value="LEND_CASH">{t("Loan")}</option>
                      </select>

                      {(leftMode === "CREDIT" || leftMode === "CASH" || leftMode === "UPI" || leftMode === "BANK" || leftMode === "CARD" || leftMode === "BPCL" || leftMode === "FUEL_EXP") ? (
                        <select
                          value={leftFuel}
                          onChange={(e) => setLeftFuel(e.target.value as FuelType)}
                          className="h-10 rounded-lg border border-hairline bg-surface-1 px-2.5 text-sm font-semibold text-ink outline-none"
                        >
                          <option value="DIESEL">{t("Diesel")}</option>
                          <option value="PETROL">{t("Petrol")}</option>
                          <option value="SPEED">{t("Speed")}</option>
                        </select>
                      ) : (
                        <div className="h-10 flex items-center px-2 text-xs text-ink-muted font-medium">
                          {leftMode === "INC_CASH" ? "→ Cash Income" : "→ Expense / Loan"}
                        </div>
                      )}
                    </div>

                    {leftMode === "FUEL_EXP" && (
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={leftFuelExpEmpUuid}
                          onChange={(e) => setLeftFuelExpEmpUuid(e.target.value)}
                          className="h-10 rounded-lg border border-hairline bg-surface-1 px-2.5 text-sm font-semibold text-ink outline-none"
                        >
                          <option value="">Owner (Paid by us)</option>
                          {activeStaff.map((s) => (
                            <option key={`mfe-${s.uuid}`} value={s.uuid}>
                              {s.full_name} ({s.role})
                            </option>
                          ))}
                        </select>
                        <Input
                          type="text"
                          value={leftVehicle}
                          onChange={(e) => setLeftVehicle(e.target.value)}
                          placeholder="Vehicle name / no. (opt)"
                          className="h-10 text-xs"
                        />
                      </div>
                    )}

                    {leftMode === "BANK" && bankAccounts && bankAccounts.length > 0 && (
                      <select
                        value={leftDirectBankUuid || settlementBankUuid || bankAccounts[0]?.uuid || ""}
                        onChange={(e) => selectPosBank(e.target.value)}
                        className="h-10 w-full rounded-lg border border-hairline bg-surface-1 px-2.5 text-sm font-semibold text-blue-600 dark:text-blue-400 outline-none"
                      >
                        {bankAccounts.map((acc) => (
                          <option key={`mbank-${acc.uuid}`} value={acc.uuid}>
                            {acc.bank_name} — {acc.account_name}
                          </option>
                        ))}
                      </select>
                    )}

                    {leftMode === "UPI" && upiAccounts && upiAccounts.length > 0 && (
                      <select
                        value={leftUpiUuid}
                        onChange={(e) => {
                          const uuid = e.target.value;
                          setLeftUpiUuid(uuid);
                          const matched = upiAccounts.find((u) => u.uuid === uuid);
                          setLeftUpiBankUuid(matched?.bank_account_uuid || "");
                        }}
                        className="h-10 w-full rounded-lg border border-hairline bg-surface-1 px-2.5 text-sm font-semibold text-emerald-500 outline-none"
                      >
                        {upiAccounts.map((u) => (
                          <option key={`mupi-${u.uuid}`} value={u.uuid}>
                            {u.name} ({u.provider})
                          </option>
                        ))}
                      </select>
                    )}

                    <div className="relative">
                      <Input
                        type="text"
                        value={leftParticulars}
                        placeholder={
                          leftMode === "CREDIT" || leftMode === "LEND_CASH"
                            ? "Type customer name (autocomplete)..."
                            : "Customer / Vehicle / Description..."
                        }
                        onFocus={() => setLeftCustomerSuggestOpen(true)}
                        onBlur={() => setTimeout(() => setLeftCustomerSuggestOpen(false), 150)}
                        onChange={(e) => {
                          setLeftParticulars(e.target.value);
                          setLeftCustomerUuid(null);
                          setLeftCustomerSuggestOpen(true);
                        }}
                        className="h-10 text-sm"
                      />
                      {renderCustomerDropdown()}
                    </div>

                    <div className="flex items-center gap-2">
                      <Input
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        disabled={leftMode === "INC_CASH" || leftMode === "EXP_CASH" || leftMode === "EXP_BANK" || leftMode === "LEND_CASH"}
                        value={leftQty}
                        placeholder="Qty L"
                        onChange={(e) => setLeftQty(e.target.value)}
                        className="h-10 w-24 font-mono text-sm"
                      />
                      <Input
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        value={leftAmt}
                        placeholder="₹ Amount"
                        onChange={(e) => setLeftAmt(e.target.value)}
                        className="h-10 flex-1 font-mono text-sm font-bold"
                      />
                      <Button
                        size="sm"
                        disabled={saveLeftBookEntryMutation.isPending}
                        onClick={() => saveLeftBookEntryMutation.mutate()}
                        className="h-10 px-4 shrink-0"
                      >
                        {t("+ Add")}
                      </Button>
                    </div>

                    {/* Quick Expense: just name + amount + Fast Bulk button */}
                    <div className="flex items-center gap-1.5 pt-2 border-t border-hairline">
                      <Input
                        value={quickExpName}
                        placeholder="Expense name (e.g. Tea, Oil)..."
                        onChange={(e) => setQuickExpName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            (e.currentTarget.nextElementSibling as HTMLInputElement | null)?.focus();
                          }
                        }}
                        className="h-9 flex-1 min-w-0 text-xs"
                      />
                      <Input
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        value={quickExpAmt}
                        placeholder="₹ Amt"
                        onChange={(e) => setQuickExpAmt(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            saveQuickExpenseMutation.mutate();
                          }
                        }}
                        className="h-9 w-20 font-mono text-xs text-right"
                      />
                      <Button
                        type="button"
                        size="sm"
                        disabled={saveQuickExpenseMutation.isPending || !quickExpName.trim() || !(Number(quickExpAmt) > 0)}
                        onClick={() => saveQuickExpenseMutation.mutate()}
                        className="h-9 px-2.5 shrink-0 bg-[#A33A32] hover:bg-[#8c2e27] text-white text-xs"
                      >
                        + Exp
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setExpenseSheetOpen(true)}
                        className="h-9 px-2.5 shrink-0 text-xs font-semibold"
                        title="Open fast multi-row expense form"
                      >
                        Bulk
                      </Button>
                    </div>

                    {/* Quick Cash Deposited (auto-linked from Cash & Bank when recorded there) */}
                    <div className="flex items-center gap-1.5 pt-1.5 border-t border-hairline/70">
                      <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                        Deposit:
                      </span>
                      {bankDepositsTotal > 0 ? (
                        <Link
                          to="/dashboard/bank-accounts"
                          className="flex-1 text-right font-mono text-xs font-bold text-teal-700 dark:text-teal-400 hover:underline px-2"
                        >
                          ₹{Math.round(bankDepositsTotal).toLocaleString("en-IN")} (Cash &amp; Bank)
                        </Link>
                      ) : (
                        <Input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          value={prevDeposit || ""}
                          placeholder="Cash deposited (₹)"
                          onChange={(e) => {
                            const val = parseInt(e.target.value) || 0;
                            setPrevDeposit(val);
                            saveDenominations(notes, cashHome, val, ledgerInterest);
                          }}
                          className="h-9 flex-1 font-mono text-xs text-right"
                        />
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={openDepositSheet}
                        className="h-9 px-2.5 shrink-0 text-xs font-semibold text-emerald-700 dark:text-emerald-400 border-emerald-600/30"
                      >
                        To Bank
                      </Button>
                    </div>
                  </div>
                )}

                {visibleLeftRows.length > 0 && (
                  <div className="divide-y divide-hairline max-h-80 overflow-y-auto text-xs">
                    {visibleLeftRows.map((row) =>
                      row.kind === "SECTION" ? (
                        <div
                          key={`mc-${row.uuid}`}
                          className="sticky top-0 flex items-center justify-between bg-surface-2/95 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-ink-muted"
                        >
                          <span>{row.label}</span>
                          <span className="font-mono text-ink">
                            ₹{Math.round(row.total).toLocaleString("en-IN")}
                          </span>
                        </div>
                      ) : (
                        <div key={`mc-row-${row.uuid}`} className="py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0 flex items-center gap-2">
                            <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-mono font-bold text-fuel-amber shrink-0">
                              {row.typeLabel}
                            </span>
                            <span className="truncate text-ink font-medium">{row.customer_name}</span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {row.kind === "VOUCHER" && "voucher" in row && row.voucher.image_path && (
                              <button
                                type="button"
                                onClick={() => setImageVoucher(row.voucher)}
                                className="p-1 rounded border border-hairline text-ink-muted hover:text-fuel-amber"
                                title="View slip image"
                              >
                                <ImageIcon size={12} />
                              </button>
                            )}
                            {row.kind === "VOUCHER" && "voucher" in row && canManageSlips && !isLocked && (
                              <button
                                type="button"
                                onClick={() => setEditingVoucher(row.voucher)}
                                className="p-1 rounded border border-hairline text-ink hover:text-fuel-amber"
                                title="Edit slip"
                              >
                                <Pencil size={12} />
                              </button>
                            )}
                            {row.kind === "BANK_DEPOSIT" && "txn" in row && row.txn && !isOperator && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditDeposit(row.txn)}
                                  className="p-1 rounded border border-hairline text-teal-700 hover:text-teal-900 dark:text-teal-400"
                                  title="Edit cash deposit"
                                >
                                  <Pencil size={12} />
                                </button>
                                <button
                                  type="button"
                                  disabled={deleteDepositMutation.isPending}
                                  onClick={() => {
                                    if (!window.confirm("Delete this cash deposit and reverse bank/cash balances?")) return;
                                    deleteDepositMutation.mutate(row.txn.uuid);
                                  }}
                                  className="p-1 rounded border border-hairline text-[#A33A32] hover:text-red-700"
                                  title="Delete cash deposit"
                                >
                                  <Trash2 size={12} />
                                </button>
                              </>
                            )}
                            <span className="font-mono font-bold text-ink shrink-0">
                              {formatCurrency(row.amount)}
                            </span>
                          </div>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>

              {/* Card 3: Drawer Cash Note Counts */}
              <div data-tour="register-denominations" className={`surface-card p-3.5 space-y-3 ${mobileStep === 3 ? "" : "hidden"}`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-fuel-amber/15 text-xs font-bold text-fuel-amber">3</span>
                    <h2 className="text-sm font-bold text-ink">{t("Drawer Cash & Bank Deposit")}</h2>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono font-bold text-emerald-500">
                      {formatCurrency(totalCashCounted)}
                    </span>
                    {!isOperator && (
                      <button
                        type="button"
                        disabled={!liquidSummary}
                        onClick={() => {
                          adjustCashMutation.reset();
                          setEditCashAmount(String(cashAvailableForRegister));
                          setEditCashReason("");
                          setEditCashOpen(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-hairline bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-ink hover:text-fuel-amber cursor-pointer disabled:opacity-40"
                        title="Edit cash balance for this date"
                      >
                        <Pencil size={10} /> Edit Cash
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {DENOMINATIONS.map(({ value, key }, idx) => (
                    <label
                      key={`mc-note-${key}`}
                      className="flex items-center justify-between gap-2 rounded-xl border border-hairline bg-surface-2/60 px-2.5 py-1.5"
                    >
                      <span className="font-mono text-xs font-bold text-ink">₹{value}</span>
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        disabled={isLocked}
                        data-denom-group="mobile"
                        data-denom-idx={idx}
                        value={notes[key] || ""}
                        placeholder="0"
                        onChange={(e) => {
                          const updated = { ...notes, [key]: parseInt(e.target.value) || 0 };
                          setNotes(updated);
                          saveDenominations(updated);
                        }}
                        onKeyDown={onDenomEnter("mobile", idx)}
                        className="h-9 w-16 font-mono text-sm text-right"
                      />
                    </label>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[11px] text-ink-muted block">{t("Cash Sent Home:")}</span>
                    <Input
                      type="number"
                      inputMode="numeric"
                      disabled={isLocked}
                      value={cashHome || ""}
                      placeholder="0"
                      onChange={(e) => {
                        const val = parseInt(e.target.value) || 0;
                        setCashHome(val);
                        saveDenominations(notes, val, prevDeposit, ledgerInterest);
                      }}
                      className="h-10 font-mono text-sm"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-ink-muted block">{t("Deposited to Bank:")}</span>
                    <Input
                      type="number"
                      inputMode="numeric"
                      disabled={isLocked}
                      value={prevDeposit || ""}
                      placeholder="0"
                      onChange={(e) => {
                        const val = parseInt(e.target.value) || 0;
                        setPrevDeposit(val);
                        saveDenominations(notes, cashHome, val, ledgerInterest);
                      }}
                      className="h-11 font-mono text-sm tabular-nums"
                    />
                  </label>
                </div>
              </div>

              {/* Mobile Step Navigation Bar */}
              <div className="flex items-center justify-between gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  disabled={mobileStep === 1}
                  onClick={() => setMobileStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : 1))}
                  className="min-h-[44px] flex-1 text-xs font-semibold"
                >
                  ← Prev Step
                </Button>
                {mobileStep < 3 ? (
                  <Button
                    type="button"
                    onClick={() => setMobileStep((s) => (s < 3 ? ((s + 1) as 1 | 2 | 3) : 3))}
                    className="min-h-[44px] flex-1 text-xs font-bold bg-primary text-primary-foreground"
                  >
                    Next Step →
                  </Button>
                ) : (
                  <Button
                    type="button"
                    onClick={() => setMobileCloseSheetOpen(true)}
                    className="min-h-[44px] flex-1 text-xs font-bold bg-primary text-primary-foreground"
                  >
                    <Lock className="h-3.5 w-3.5 mr-1.5" />
                    {isLocked ? t("Locked") : "Review & Lock Day"}
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* Bound Book Container (Normal at top — hidden on < lg when Mobile Cards active unless Fullscreen) */}
          <div
            className={
              isBookFullscreen
                ? "fixed inset-0 z-[95] bg-[#0A0908] flex flex-col overflow-hidden no-print"
                : mobileBookView === "cards"
                  ? "hidden lg:block"
                  : ""
            }
          >
            {isBookFullscreen && (
              <div className="relative z-20 h-12 shrink-0 px-3 flex items-center justify-between gap-2 bg-[#131110] border-b border-white/10 text-white text-xs">
                <div className="flex items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => triggerPageTurn("prev")}
                    className="h-8 w-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <span className="font-mono font-bold truncate">{formattedDateHeader}</span>
                  <button
                    type="button"
                    onClick={() => triggerPageTurn("next")}
                    className="h-8 w-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={isLocked || saveReadingsMutation.isPending || activeNozzles.length === 0}
                    onClick={() => saveReadingsMutation.mutate()}
                    className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 font-bold text-white inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                  >
                    <Save size={12} />
                    <span className="hidden sm:inline">{t("Save")}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFitToScreen((p) => !p)}
                    className={`h-8 px-2.5 rounded-lg border font-semibold cursor-pointer ${fitToScreen
                      ? "border-fuel-amber bg-fuel-amber/20 text-fuel-amber"
                      : "border-white/20 bg-white/10 text-white"
                      }`}
                  >
                    {fitToScreen ? t("Auto-Fit Screen") : t("100% Zoom")}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsRotatedLandscape((prev) => !prev);
                      setFitToScreen(true);
                    }}
                    className={`h-8 px-2.5 rounded-lg border inline-flex items-center gap-1 font-semibold cursor-pointer ${isRotatedLandscape
                      ? "border-fuel-amber bg-fuel-amber text-black"
                      : "border-white/20 bg-white/10 text-white"
                      }`}
                    title="Rotate 90°"
                  >
                    <RotateCw size={13} />
                    <span>{t("Rotate")}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleFullscreenBook()}
                    className="h-8 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                    title="Minimize / Exit Full Screen (Esc)"
                  >
                    <Minimize2 size={13} />
                    <span>{t("Minimize")}</span>
                    <span className="hidden md:inline opacity-75 text-[10px] font-mono">(Esc)</span>
                  </button>
                </div>
              </div>
            )}

            <div
              ref={containerRef}
              onMouseDown={handleMouseDown}
              style={{ WebkitOverflowScrolling: "touch" }}
              className={
                isBookFullscreen
                  ? fitToScreen
                    ? "relative flex-1 overflow-hidden bg-[#0A0908]"
                    : "flex-1 overflow-auto p-2 sm:p-4 bg-[#0A0908]"
                  : `pl-register-container w-full max-w-full ${isWideLayout ? "overflow-x-auto" : "overflow-x-hidden lg:overflow-x-auto"
                  } ${isGrabbing ? "cursor-grabbing select-none" : "lg:cursor-grab"}`
              }
            >
              <div
                style={
                  isBookFullscreen && fitToScreen
                    ? {
                      position: "absolute",
                      top: "50%",
                      left: "50%",
                      width: `${bookBaseW}px`,
                      transform: `translate(-50%, -50%) ${isRotatedLandscape ? "rotate(90deg) " : ""
                        }scale(${fsScale})`,
                      transformOrigin: "center center",
                    }
                    : undefined
                }
              >
                <div
                  ref={bookShellRef}
                  className={`pl-book-shell relative w-full max-w-[1250px] mx-auto rounded-2xl overflow-hidden border border-amber-950/30 ${isWideLayout
                    ? "pl-book-wide min-w-[960px] min-h-[820px]"
                    : "pl-book-mobile-single lg:min-w-[1000px] lg:min-h-[820px]"
                    }`}
                >
                  {/* Left Stacked Page Edges (Desktop or Wide Book) */}
                  <div
                    onClick={() => triggerPageTurn("prev")}
                    className={`${isWideLayout ? "flex" : "hidden lg:flex"
                      } absolute left-0 top-0 bottom-0 w-[48px] z-40 cursor-pointer group hover:bg-black/[0.03] transition-all duration-300 items-center justify-start pl-3 no-print`}
                    title="Click to turn to previous page/day"
                  >
                    <div className="absolute left-0 inset-y-0 w-[12px] flex pointer-events-none">
                      <div className="w-[3px] h-full bg-[#e7dcc2] border-r border-[#c4b391]/30" />
                      <div className="w-[3px] h-full bg-[#efe6d0] border-r border-[#c4b391]/30" />
                      <div className="w-[3px] h-full bg-[#faf6ee] border-r border-[#c4b391]/30" />
                    </div>
                    <div className="opacity-0 group-hover:opacity-100 group-hover:translate-x-1 transition-all duration-300 bg-white/90 p-2.5 rounded-full shadow-lg border border-[#e5dac3] text-black ml-1.5 flex items-center justify-center">
                      <ChevronLeft size={18} />
                    </div>
                  </div>

                  {/* Right Stacked Page Edges (Desktop or Wide Book) */}
                  <div
                    onClick={() => triggerPageTurn("next")}
                    className={`${isWideLayout ? "flex" : "hidden lg:flex"
                      } absolute right-0 top-0 bottom-0 w-[48px] z-40 cursor-pointer group hover:bg-black/[0.03] transition-all duration-300 items-center justify-end pr-3 no-print`}
                    title="Click to turn to next page/day"
                  >
                    <div className="absolute right-0 inset-y-0 w-[12px] flex justify-end pointer-events-none">
                      <div className="w-[3px] h-full bg-[#faf6ee] border-l border-[#c4b391]/30" />
                      <div className="w-[3px] h-full bg-[#efe6d0] border-l border-[#c4b391]/30" />
                      <div className="w-[3px] h-full bg-[#e7dcc2] border-l border-[#c4b391]/30" />
                    </div>
                    <div className="opacity-0 group-hover:opacity-100 group-hover:-translate-x-1 transition-all duration-300 bg-white/90 p-2.5 rounded-full shadow-lg border border-[#e5dac3] text-black mr-1.5 flex items-center justify-center">
                      <ChevronRight size={18} />
                    </div>
                  </div>

                  <div
                    className={`grid relative bg-[#F7F1E3] ${isWideLayout ? "grid-cols-2 min-h-[820px]" : "grid-cols-1 lg:grid-cols-2 lg:min-h-[820px]"
                      }`}
                  >
                    {isFlipping && (
                      <div className={`pl-flip-container ${flipDirection === "next" ? "pl-flip-next" : "pl-flip-prev"}`}>
                        <div className="pl-flip-page-front" />
                        <div className="pl-flip-page-back" />
                      </div>
                    )}

                    {/* Central spine fold crease */}
                    <div
                      className={`${isWideLayout ? "block" : "hidden lg:block"
                        } absolute inset-y-0 left-1/2 -ml-2.5 w-5 bg-gradient-to-r from-black/10 via-black/30 to-black/10 z-30 pointer-events-none border-l border-r border-black/5`}
                    />

                    {/* ========================================================
                LEFT PAGE: PARTICULARS (QTY -> PARTICULAR -> MODE/UPI -> AMT) & CASH
               ======================================================== */}
                    <div
                      className={`pl-register-page-left flex-col justify-between select-none ${mobileBookView === "right" ? "hidden lg:flex" : "flex"
                        }`}
                    >
                      <div
                        onClick={() => triggerPageTurn("prev")}
                        className={`pl-page-corner-left no-print ${isWideLayout ? "block" : "hidden lg:block"}`}
                        title="Click to turn to previous page/day"
                      />

                      <div className="pl-register-page-header">
                        <div className="hidden sm:block text-[10px] leading-3.5 text-neutral-700 rotate-[-0.5deg]" />
                        <div className="text-center flex-1 sm:pr-6 flex flex-col items-center min-w-0">
                          <span className="pl-handwritten-header pl-handwritten-red tracking-wide sm:tracking-widest font-bold truncate max-w-full">
                            {stationName} — Daily Register
                          </span>
                          <div className="text-[10px] font-mono font-bold inline-flex items-center gap-2 px-2 sm:px-4 text-neutral-800">
                            <span>{formattedDateHeader}</span>
                          </div>
                        </div>
                      </div>

                      {/* Transactions & Particulars grid (Type before Qty) */}
                      <div className="text-xs space-y-0 flex-1 min-w-0">
                        <div className={`grid ${leftGridCols} border-b-2 border-[#A33A32] pl-handwritten-red font-bold min-h-[22px] items-center`}>
                          <div className="text-center pr-1 border-r border-[#A33A32]/25">Type</div>
                          <div className="text-center pr-1 border-r border-[#A33A32]/25">Qty</div>
                          <div className="pl-2 sm:pl-3 truncate">Particulars / Accounts</div>
                          <div className="text-right pr-1">Amt (₹)</div>
                        </div>

                        <div className="space-y-[0px]">
                          {visibleLeftRows.map((row) =>
                            row.kind === "SECTION" ? (
                              <div
                                key={row.uuid}
                                className={`flex items-center justify-between min-h-[20px] px-1.5 border-t border-b border-[#A33A32]/30 text-[10px] font-sans font-bold uppercase tracking-wide ${row.tone === "blue"
                                  ? "bg-blue-900/5 text-[#103F91]"
                                  : row.tone === "emerald"
                                    ? "bg-emerald-900/5 text-emerald-900"
                                    : row.tone === "teal"
                                      ? "bg-teal-900/5 text-teal-900"
                                      : "bg-[#A33A32]/5 text-[#A33A32]"
                                  }`}
                              >
                                <span className="truncate">{row.label}</span>
                                <span className="font-mono pr-0.5 shrink-0">
                                  {formatLedgerAmount(row.total)}
                                </span>
                              </div>
                            ) : row.kind === "BANK_DEPOSIT" ? (
                              <div key={row.uuid} className={`group grid ${leftGridCols} min-h-[24px] sm:h-[20px] items-center`}>
                                <div className="text-center pr-1 border-r border-[#A33A32]/25 h-full flex items-center justify-center text-[10px] font-mono font-bold text-teal-800">
                                  Dep
                                </div>
                                <div className="text-center pr-1 border-r border-[#A33A32]/25 h-full flex items-center justify-center text-[11px] text-neutral-500">
                                  —
                                </div>
                                <div className="pl-2 sm:pl-3 truncate pr-1 sm:pr-2 h-full flex items-center justify-between min-w-0">
                                  <Link
                                    to="/dashboard/bank-accounts"
                                    className="pl-handwritten text-teal-900 truncate hover:underline"
                                    title="View / manage in Cash & Bank"
                                  >
                                    {row.customer_name}
                                  </Link>
                                  {!isOperator && "txn" in row && row.txn && (
                                    <span className="inline-flex items-center gap-1 shrink-0 ml-1 no-print">
                                      <button
                                        type="button"
                                        onClick={() => openEditDeposit(row.txn)}
                                        className="opacity-75 lg:opacity-0 lg:group-hover:opacity-100 text-teal-800 hover:text-teal-950 cursor-pointer"
                                        title="Edit cash deposit"
                                      >
                                        <Pencil size={12} />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={deleteDepositMutation.isPending}
                                        onClick={() => {
                                          if (!window.confirm("Delete this cash deposit and reverse bank/cash balances?")) return;
                                          deleteDepositMutation.mutate(row.txn.uuid);
                                        }}
                                        className="opacity-70 lg:opacity-0 lg:group-hover:opacity-100 text-[#A33A32] hover:text-red-700 cursor-pointer"
                                        title="Delete cash deposit"
                                      >
                                        <Trash2 size={12} />
                                      </button>
                                    </span>
                                  )}
                                </div>
                                <div className="text-right font-bold pr-1 pl-handwritten-strong text-teal-900 h-full flex items-center justify-end text-[12px] sm:text-[13px]">
                                  {formatLedgerAmount(row.amount)}
                                </div>
                              </div>
                            ) : row.kind === "VOUCHER" ? (
                              <div key={row.uuid} className={`group grid ${leftGridCols} min-h-[24px] sm:h-[20px] items-center`}>
                                <div className="text-center pr-1 border-r border-[#A33A32]/25 h-full flex items-center justify-center text-[10px] font-mono font-semibold text-[#103F91]">
                                  {row.typeLabel}
                                </div>
                                <div className="text-center pl-handwritten pr-1 border-r border-[#A33A32]/25 h-full flex items-center justify-center text-[12px] sm:text-[13px]">
                                  {row.quantity_liters > 0 ? row.quantity_liters.toFixed(1) : "—"}
                                </div>
                                <div className="pl-2 sm:pl-3 truncate pr-1 sm:pr-2 h-full flex items-center justify-between min-w-0">
                                  <span className="pl-handwritten-strong truncate">{row.customer_name}</span>
                                  <span className="inline-flex items-center gap-1 shrink-0 ml-1 no-print">
                                    {"voucher" in row && row.voucher.image_path && (
                                      <button
                                        type="button"
                                        onClick={() => setImageVoucher(row.voucher)}
                                        className="opacity-75 lg:opacity-0 lg:group-hover:opacity-100 text-[#103F91] hover:text-blue-700 cursor-pointer"
                                        title="View slip image"
                                      >
                                        <ImageIcon size={12} />
                                      </button>
                                    )}
                                    {canManageSlips && !isLocked && "voucher" in row && (
                                      <button
                                        type="button"
                                        onClick={() => setEditingVoucher(row.voucher)}
                                        className="opacity-75 lg:opacity-0 lg:group-hover:opacity-100 text-[#103F91] hover:text-blue-700 cursor-pointer"
                                        title="Edit slip"
                                      >
                                        <Pencil size={12} />
                                      </button>
                                    )}
                                    {canManageSlips && !isLocked && (
                                      <button
                                        type="button"
                                        onClick={() => deleteVoucherMutation.mutate(row.uuid)}
                                        className="opacity-70 lg:opacity-0 lg:group-hover:opacity-100 text-[#A33A32] hover:text-red-700 cursor-pointer"
                                        title="Remove slip"
                                      >
                                        <Trash2 size={12} />
                                      </button>
                                    )}
                                  </span>
                                </div>
                                <div className="text-right font-bold pr-1 pl-handwritten-strong h-full flex items-center justify-end text-[12px] sm:text-[13px]">
                                  {formatLedgerAmount(row.amount)}
                                </div>
                              </div>
                            ) : row.kind === "UPI_SUMMARY" || row.kind === "POS_SUMMARY" ? (
                              <div key={row.uuid} className={`group grid ${leftGridCols} min-h-[24px] sm:h-[20px] items-center`}>
                                <div
                                  className={`text-center pr-1 border-r border-[#A33A32]/25 h-full flex items-center justify-center text-[10px] font-mono font-bold ${row.kind === "POS_SUMMARY" ? "text-blue-800" : "text-emerald-800"
                                    }`}
                                >
                                  {row.kind === "POS_SUMMARY" ? "POS" : "UPI"}
                                </div>
                                <div
                                  className={`text-center pl-handwritten pr-1 border-r border-[#A33A32]/25 h-full flex items-center justify-center text-[12px] sm:text-[13px] ${row.kind === "POS_SUMMARY" ? "text-blue-900" : "text-emerald-900"
                                    }`}
                                >
                                  {row.quantity_liters > 0 ? fmtTrim(row.quantity_liters) : "—"}
                                </div>
                                <div className="pl-2 sm:pl-3 truncate pr-1 sm:pr-2 h-full flex items-center justify-between min-w-0">
                                  <span
                                    className={`pl-handwritten-strong truncate ${row.kind === "POS_SUMMARY" ? "text-blue-900" : "text-emerald-900"
                                      }`}
                                  >
                                    {row.customer_name}
                                  </span>
                                  {canManageSlips && !isLocked && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setNewUpiEntryAccountUuid(leftUpiUuid || upiAccounts?.[0]?.uuid || "");
                                        setNewUpiAccBankUuid(settlementBankUuid || bankAccounts?.[0]?.uuid || "");
                                        setUpiSheetOpen(true);
                                      }}
                                      className={`inline-flex items-center gap-0.5 text-[10px] font-sans font-bold ml-1 shrink-0 no-print cursor-pointer rounded border px-1 ${row.kind === "POS_SUMMARY"
                                        ? "text-blue-800 hover:text-blue-950 border-blue-700/30 bg-blue-50/80"
                                        : "text-emerald-800 hover:text-emerald-950 border-emerald-700/30 bg-emerald-50/80"
                                        }`}
                                      title={row.kind === "POS_SUMMARY" ? "Add / Edit POS / Direct Bank amount & qty" : "Add / Edit UPI amount & qty"}
                                    >
                                      {row.kind === "POS_SUMMARY" ? "+ POS" : "+ UPI"}
                                    </button>
                                  )}
                                </div>
                                <div
                                  className={`text-right font-bold pr-1 pl-handwritten-strong h-full flex items-center justify-end text-[12px] sm:text-[13px] ${row.kind === "POS_SUMMARY" ? "text-blue-900" : "text-emerald-900"
                                    }`}
                                >
                                  {formatLedgerAmount(row.amount)}
                                </div>
                              </div>
                            ) : row.kind === "UPI_INCOME" ? (
                              <div key={`upii-${row.uuid}`} className={`group grid ${leftGridCols} min-h-[24px] sm:h-[20px] items-center`}>
                                <div className="text-center pr-1 border-r border-[#A33A32]/25 h-full flex items-center justify-center text-[10px] font-mono font-semibold text-emerald-700">
                                  {row.typeLabel === "Int" ? "Int" : "Inc"}
                                </div>
                                <div className="text-center pl-handwritten pr-1 border-r border-[#A33A32]/25 h-full flex items-center justify-center text-[11px] text-neutral-500">
                                  {row.modeLabel || "UPI"}
                                </div>
                                <div className="pl-2 sm:pl-3 truncate pr-1 sm:pr-2 h-full flex items-center justify-between min-w-0">
                                  <span className="pl-handwritten text-emerald-900 truncate">{row.customer_name}</span>
                                  {!isLocked && (
                                    <button
                                      type="button"
                                      onClick={() => deleteIncomeMutation.mutate(row.uuid)}
                                      className="opacity-70 lg:opacity-0 lg:group-hover:opacity-100 text-[#A33A32] hover:text-red-700 ml-1 shrink-0 no-print cursor-pointer"
                                      title="Delete UPI income"
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  )}
                                </div>
                                <div className="text-right font-semibold pr-1 pl-handwritten text-emerald-900 h-full flex items-center justify-end text-[12px] sm:text-[13px]">
                                  {formatLedgerAmount(row.amount)}
                                </div>
                              </div>
                            ) : row.kind === "UPI_PAYMENT" ? (
                              <div key={`upip-${row.uuid}`} className={`grid ${leftGridCols} min-h-[24px] sm:h-[20px] items-center`}>
                                <div className="text-center pr-1 border-r border-[#A33A32]/25 h-full flex items-center justify-center text-[10px] font-mono font-semibold text-teal-700">
                                  Jama
                                </div>
                                <div className="text-center pl-handwritten pr-1 border-r border-[#A33A32]/25 h-full flex items-center justify-center text-[11px] text-neutral-500">
                                  {row.modeLabel || "UPI"}
                                </div>
                                <div className="pl-2 sm:pl-3 truncate pr-1 sm:pr-2 h-full flex items-center min-w-0">
                                  <span className="pl-handwritten text-teal-900 truncate">{row.customer_name}</span>
                                </div>
                                <div className="text-right font-semibold pr-1 pl-handwritten text-teal-900 h-full flex items-center justify-end text-[12px] sm:text-[13px]">
                                  {formatLedgerAmount(row.amount)}
                                </div>
                              </div>
                            ) : (
                              <div
                                key={row.uuid}
                                className={`group grid ${leftGridCols} min-h-[24px] sm:h-[20px] items-center rotate-[-0.1deg]`}
                              >
                                <div className="text-center pr-1 border-r border-[#A33A32]/25 h-full flex items-center justify-center text-[10px] font-mono font-bold text-[#A33A32]">
                                  {row.typeLabel}
                                </div>
                                <div className="text-center pl-handwritten pr-1 border-r border-[#A33A32]/25 text-[#A33A32] h-full flex items-center justify-center text-[11px]">
                                  {row.quantity_liters > 0 ? fmtTrim(row.quantity_liters) : "—"}
                                </div>
                                <div className="pl-2 sm:pl-3 truncate h-full flex items-center justify-between pr-1 min-w-0">
                                  <span className="pl-handwritten-red truncate">{row.customer_name}</span>
                                  {!isLocked && (
                                    <button
                                      type="button"
                                      onClick={() => deleteIncomeMutation.mutate(row.uuid)}
                                      className="opacity-70 lg:opacity-0 lg:group-hover:opacity-100 text-[#A33A32] hover:text-red-700 ml-1 shrink-0 no-print cursor-pointer"
                                      title="Delete entry"
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  )}
                                </div>
                                <div className="text-right pr-1 pl-handwritten-red h-full flex items-center justify-end text-[12px] sm:text-[13px]">
                                  {formatLedgerAmount(row.amount)}
                                </div>
                              </div>
                            )
                          )}

                          {/* Non-cash Debit Adjustments from Customer Ledger (LEFT side, does not change Cash) */}
                          {debitAdjustments.length > 0 && (
                            <div className="pt-1 border-t border-dashed border-[#A33A32]/25 space-y-0.5">
                              <div className="flex items-center justify-between gap-2 text-[9px] font-sans font-bold uppercase tracking-wider text-amber-800 px-1">
                                <span>Ledger Debit Adjustments (incl. in Credit)</span>
                                <span className="font-mono tabular-nums text-[10px]">
                                  {formatLedgerAmount(debitAdjustmentsTotal)}
                                </span>
                              </div>
                              {debitAdjustments.map((adj) => (
                                <div
                                  key={adj.uuid}
                                  className={`grid ${leftGridCols} min-h-[24px] sm:h-[20px] items-center`}
                                >
                                  <div className="text-center pr-1 border-r border-[#A33A32]/25 h-full flex items-center justify-center text-[10px] font-mono font-bold text-amber-800">
                                    Dr
                                  </div>
                                  <div className="text-center pl-handwritten pr-1 border-r border-[#A33A32]/25 text-amber-800 h-full flex items-center justify-center text-[10px]">
                                    Item
                                  </div>
                                  <div className="pl-2 sm:pl-3 truncate pr-1 h-full flex items-center min-w-0">
                                    <span className="pl-handwritten text-amber-900 truncate">
                                      {adj.customer_name}
                                      {adj.remarks ? ` — ${adj.remarks}` : ""}
                                    </span>
                                  </div>
                                  <div className="text-right pr-1 pl-handwritten text-amber-900 h-full flex items-center justify-end text-[12px] sm:text-[13px]">
                                    {formatLedgerAmount(adj.amount)}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Unified Inline Entry Row: Type (Income/Expense) -> Qty -> Particulars -> Amount */}
                          {!isLocked && (
                            <div data-tour="register-left-entry" className="pt-1.5 space-y-1.5 no-print">
                              <div className={`grid ${leftGridCols} h-8 sm:h-[22px] items-center`}>
                                <div className="pr-1 border-r border-[#A33A32]/25 h-full flex items-center">
                                  <select
                                    value={leftMode}
                                    onChange={(e) => setLeftMode(e.target.value as LeftEntryMode)}
                                    title="Select Income / Expense / Credit / UPI / Loan"
                                    className="w-full h-7 sm:h-5 rounded border border-[#A33A32]/30 bg-white/85 px-0.5 text-[10px] font-sans font-bold text-neutral-800 outline-none"
                                  >
                                    <option value="CREDIT">Credit</option>
                                    <option value="CASH">Cash Slip</option>
                                    <option value="INC_CASH">Inc ₹</option>
                                    <option value="UPI">UPI</option>
                                    <option value="BANK">POS / Bank</option>
                                    <option value="CARD">Card</option>
                                    <option value="BPCL">BPCL Card</option>
                                    <option value="FUEL_EXP">Fuel Exp</option>
                                    <option value="EXP_CASH">Exp ₹</option>
                                    <option value="EXP_BANK">Exp Bk</option>
                                    <option value="LEND_CASH">Loan</option>
                                  </select>
                                </div>

                                <div className="pr-1 border-r border-[#A33A32]/25 h-full flex items-center">
                                  <input
                                    ref={leftQtyRef}
                                    type="number"
                                    inputMode="decimal"
                                    step="0.01"
                                    value={leftQty}
                                    placeholder="Qty"
                                    disabled={
                                      leftMode === "INC_CASH" ||
                                      leftMode === "EXP_CASH" ||
                                      leftMode === "EXP_BANK" ||
                                      leftMode === "LEND_CASH"
                                    }
                                    onChange={(e) => setLeftQty(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") {
                                        e.preventDefault();
                                        focusAndScroll(leftParticularsRef.current);
                                      }
                                    }}
                                    className="w-full h-7 sm:h-4 bg-transparent border-b border-dashed border-[#1C2B4A]/35 text-center text-[#103F91] placeholder:text-[#103F91]/40 pl-handwritten text-[12px] outline-none focus:bg-yellow-50/70 focus:border-solid disabled:opacity-30 select-text"
                                  />
                                </div>

                                <div className="pl-2 sm:pl-3 pr-1 h-full flex items-center min-w-0 relative">
                                  <input
                                    ref={leftParticularsRef}
                                    type="text"
                                    value={leftParticulars}
                                    placeholder={
                                      leftMode === "LEND_CASH"
                                        ? "Customer (Loan)..."
                                        : leftMode === "INC_CASH"
                                          ? "Cash income..."
                                          : leftMode === "EXP_CASH" || leftMode === "EXP_BANK"
                                            ? "Expense..."
                                            : "Particulars..."
                                    }
                                    onFocus={() => setLeftCustomerSuggestOpen(true)}
                                    onBlur={() => setTimeout(() => setLeftCustomerSuggestOpen(false), 150)}
                                    onChange={(e) => {
                                      setLeftParticulars(e.target.value);
                                      setLeftCustomerUuid(null);
                                      setLeftCustomerSuggestOpen(true);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") {
                                        e.preventDefault();
                                        setLeftCustomerSuggestOpen(false);
                                        focusAndScroll(leftAmtRef.current);
                                      }
                                    }}
                                    className={`w-full h-7 sm:h-4 bg-transparent border-b border-dashed border-[#1C2B4A]/35 text-[12px] outline-none focus:bg-yellow-50/70 focus:border-solid select-text ${leftMode.startsWith("EXP") || leftMode === "LEND_CASH"
                                      ? "text-[#A33A32] pl-handwritten-red placeholder:text-[#A33A32]/45"
                                      : "text-[#103F91] pl-handwritten-strong placeholder:text-[#103F91]/40"
                                      }`}
                                  />
                                  {renderCustomerDropdown(() => leftAmtRef.current?.focus())}
                                </div>

                                <div className="pr-1 h-full flex items-center gap-1">
                                  <input
                                    ref={leftAmtRef}
                                    type="number"
                                    inputMode="decimal"
                                    step="0.01"
                                    value={leftAmt}
                                    placeholder="₹ Amt"
                                    onChange={(e) => setLeftAmt(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") {
                                        e.preventDefault();
                                        saveLeftBookEntryMutation.mutate();
                                      }
                                    }}
                                    className={`w-full h-7 sm:h-4 bg-transparent border-b border-dashed border-[#1C2B4A]/35 text-right font-bold text-[12px] outline-none focus:bg-yellow-50/70 focus:border-solid select-text ${leftMode.startsWith("EXP") || leftMode === "LEND_CASH"
                                      ? "text-[#A33A32] pl-handwritten-red placeholder:text-[#A33A32]/45"
                                      : "text-[#103F91] pl-handwritten-strong placeholder:text-[#103F91]/40"
                                      }`}
                                  />
                                </div>
                              </div>

                              {/* Sub-row: Fuel + Individual UPI Handle selector + Add button */}
                              <div
                                className={`${isWideLayout ? "pl-[66px]" : "pl-0 sm:pl-[66px]"
                                  } pr-1 flex flex-wrap items-center gap-1.5 text-[11px] font-sans`}
                              >
                                {(leftMode === "CREDIT" ||
                                  leftMode === "CASH" ||
                                  leftMode === "UPI" ||
                                  leftMode === "BANK" ||
                                  leftMode === "CARD" ||
                                  leftMode === "BPCL" ||
                                  leftMode === "FUEL_EXP") && (
                                    <select
                                      value={leftFuel}
                                      onChange={(e) => setLeftFuel(e.target.value as FuelType)}
                                      className="h-7 sm:h-5 rounded border border-[#103F91]/30 bg-white/80 px-1.5 text-[#103F91] font-semibold outline-none"
                                    >
                                      <option value="DIESEL">Diesel</option>
                                      <option value="PETROL">Petrol</option>
                                      <option value="SPEED">Speed</option>
                                    </select>
                                  )}

                                {leftMode === "FUEL_EXP" && (
                                  <>
                                    <select
                                      value={leftFuelExpEmpUuid}
                                      onChange={(e) => setLeftFuelExpEmpUuid(e.target.value)}
                                      className="h-7 sm:h-5 max-w-[160px] rounded border border-[#A33A32]/35 bg-white/85 px-1.5 text-[#A33A32] font-semibold outline-none"
                                    >
                                      <option value="">Owner</option>
                                      {activeStaff.map((s) => (
                                        <option key={`bfe-${s.uuid}`} value={s.uuid}>
                                          {s.full_name}
                                        </option>
                                      ))}
                                    </select>
                                    <input
                                      type="text"
                                      value={leftVehicle}
                                      onChange={(e) => setLeftVehicle(e.target.value)}
                                      placeholder="Vehicle name / no. (opt)"
                                      className="h-7 sm:h-5 w-36 rounded border border-[#A33A32]/30 bg-white/85 px-1.5 text-[#A33A32] placeholder:text-[#A33A32]/45 outline-none"
                                    />
                                  </>
                                )}

                                {leftMode === "BANK" && bankAccounts && bankAccounts.length > 0 && (
                                  <select
                                    value={leftDirectBankUuid || settlementBankUuid || bankAccounts[0]?.uuid || ""}
                                    onChange={(e) => selectPosBank(e.target.value)}
                                    className="h-7 sm:h-5 max-w-[200px] rounded border border-blue-700/35 bg-white/85 px-1.5 text-blue-900 font-semibold outline-none"
                                  >
                                    {bankAccounts.map((acc) => (
                                      <option key={acc.uuid} value={acc.uuid}>
                                        {acc.bank_name} — {acc.account_name}
                                      </option>
                                    ))}
                                  </select>
                                )}

                                {leftMode === "UPI" && upiAccounts && upiAccounts.length > 0 && (
                                  <select
                                    value={leftUpiUuid}
                                    onChange={(e) => {
                                      const uuid = e.target.value;
                                      setLeftUpiUuid(uuid);
                                      const matched = upiAccounts.find((u) => u.uuid === uuid);
                                      setLeftUpiBankUuid(matched?.bank_account_uuid || "");
                                    }}
                                    className="h-7 sm:h-5 max-w-[180px] rounded border border-emerald-700/35 bg-white/85 px-1.5 text-emerald-900 font-semibold outline-none"
                                  >
                                    {upiAccounts.map((u) => (
                                      <option key={u.uuid} value={u.uuid}>
                                        {u.name} ({u.provider})
                                      </option>
                                    ))}
                                  </select>
                                )}

                                <Link
                                  to="/dashboard/slips"
                                  className="ml-auto h-7 sm:h-5 px-2 rounded border border-[#103F91]/30 bg-white/80 text-[#103F91] font-semibold inline-flex items-center gap-1 hover:bg-white"
                                  title="Scan handwritten slip photo with OCR"
                                >
                                  <Camera size={11} /> Photo
                                </Link>

                                <button
                                  type="button"
                                  disabled={saveLeftBookEntryMutation.isPending}
                                  onClick={() => saveLeftBookEntryMutation.mutate()}
                                  className="h-7 sm:h-5 px-3 sm:px-2 rounded bg-[#A33A32] text-white font-semibold hover:bg-[#8c2e27] cursor-pointer disabled:opacity-50"
                                >
                                  {saveLeftBookEntryMutation.isPending ? "..." : "+ Add"}
                                </button>
                              </div>

                              {/* Dead-simple inline Expense row: Name + Value + Bulk form */}
                              <div className="flex items-center gap-1.5 pt-1 border-t border-dashed border-[#A33A32]/25 text-[11px]">
                                <span className="text-[10px] font-mono font-bold text-[#A33A32] shrink-0 pl-1">
                                  Exp:
                                </span>
                                <input
                                  ref={quickExpNameRef}
                                  type="text"
                                  value={quickExpName}
                                  placeholder="Expense name (e.g. Tea, Oil)..."
                                  onChange={(e) => setQuickExpName(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      (e.currentTarget.nextElementSibling as HTMLInputElement | null)?.focus();
                                    }
                                  }}
                                  className="flex-1 min-w-0 h-7 sm:h-5 bg-transparent border-b border-dashed border-[#A33A32]/40 text-[#A33A32] placeholder:text-[#A33A32]/45 pl-handwritten-red text-[12px] outline-none focus:bg-yellow-50/70 focus:border-solid select-text"
                                />
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  step="0.01"
                                  value={quickExpAmt}
                                  placeholder="₹ Amt"
                                  onChange={(e) => setQuickExpAmt(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      saveQuickExpenseMutation.mutate();
                                    }
                                  }}
                                  className="w-20 h-7 sm:h-5 bg-transparent border-b border-dashed border-[#A33A32]/40 text-right text-[#A33A32] placeholder:text-[#A33A32]/45 pl-handwritten-red font-bold text-[12px] outline-none focus:bg-yellow-50/70 focus:border-solid select-text"
                                />
                                <button
                                  type="button"
                                  disabled={saveQuickExpenseMutation.isPending || !quickExpName.trim() || !(Number(quickExpAmt) > 0)}
                                  onClick={() => saveQuickExpenseMutation.mutate()}
                                  className="h-7 sm:h-5 px-2 rounded bg-[#A33A32] text-white font-sans font-semibold text-[10px] hover:bg-[#8c2e27] cursor-pointer disabled:opacity-40 shrink-0"
                                >
                                  + Exp
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setExpenseSheetOpen(true)}
                                  className="h-7 sm:h-5 px-2 rounded border border-[#A33A32]/40 bg-white/80 text-[#A33A32] font-sans font-semibold text-[10px] hover:bg-[#A33A32]/10 cursor-pointer shrink-0"
                                  title="Open fast multi-row expense form"
                                >
                                  Bulk
                                </button>
                              </div>

                              {/* Inline Cash Deposited (auto-linked from Cash & Bank when recorded there) */}
                              <div className="flex items-center gap-1.5 pt-0.5 text-[11px]">
                                <span className="text-[10px] font-mono font-bold text-emerald-800 shrink-0 pl-1">
                                  Deposit:
                                </span>
                                {bankDepositsTotal > 0 ? (
                                  <Link
                                    to="/dashboard/bank-accounts"
                                    className="flex-1 min-w-0 text-right font-mono font-bold text-teal-900 hover:underline pr-1"
                                    title="Linked automatically from Cash & Bank deposits for this date"
                                  >
                                    ₹{Math.round(bankDepositsTotal).toLocaleString("en-IN")} (from Cash &amp; Bank)
                                  </Link>
                                ) : (
                                  <input
                                    type="number"
                                    inputMode="numeric"
                                    min={0}
                                    value={prevDeposit || ""}
                                    placeholder="Cash deposited to bank (₹)..."
                                    onChange={(e) => {
                                      const val = parseInt(e.target.value) || 0;
                                      setPrevDeposit(val);
                                      saveDenominations(notes, cashHome, val, ledgerInterest);
                                    }}
                                    className="flex-1 min-w-0 h-7 sm:h-5 bg-transparent border-b border-dashed border-emerald-800/40 text-right text-emerald-900 placeholder:text-emerald-800/45 pl-handwritten font-bold text-[12px] outline-none focus:bg-yellow-50/70 focus:border-solid select-text pr-1"
                                  />
                                )}
                                <button
                                  type="button"
                                  onClick={openDepositSheet}
                                  className="h-7 sm:h-5 px-2 rounded border border-emerald-700/40 bg-white/80 text-emerald-800 font-sans font-semibold text-[10px] hover:bg-emerald-50 cursor-pointer shrink-0"
                                  title="Record cash deposit into a bank account"
                                >
                                  To Bank
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Bottom Cash Denomination Breakdown */}
                      <div
                        data-tour="register-denominations"
                        className={`mt-4 sm:mt-2 border-t-2 border-[#A33A32]/50 pt-2 grid gap-4 text-[#2B2621] ${isWideLayout ? "grid-cols-[1.25fr_1fr]" : "grid-cols-1 sm:grid-cols-[1.25fr_1fr]"
                          }`}
                      >
                        <div
                          className={`${isWideLayout
                            ? "border-r border-[#A33A32]/25 pr-3"
                            : "sm:border-r border-[#A33A32]/25 sm:pr-3"
                            } text-[11px] leading-5`}
                        >
                          <div className="border-b border-[#A33A32]/25 mb-1 text-[12px] pl-handwritten-red font-bold">
                            Cash Collection Counts
                          </div>

                          <div className="space-y-0.5 sm:space-y-[0px] pl-handwritten">
                            {DENOMINATIONS.map(({ value, key }, idx) => (
                              <div key={key} className="grid grid-cols-[34px_10px_1fr_10px_auto] items-center gap-1 h-7 sm:h-[20px]">
                                <span className="text-right">{value}</span>
                                <span className="text-center">×</span>
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  disabled={isLocked}
                                  data-denom-group="book"
                                  data-denom-idx={idx}
                                  value={notes[key] || ""}
                                  placeholder="0"
                                  onChange={(e) => {
                                    const updated = { ...notes, [key]: parseInt(e.target.value) || 0 };
                                    setNotes(updated);
                                    saveDenominations(updated);
                                  }}
                                  onKeyDown={onDenomEnter("book", idx)}
                                  className="bg-transparent border-b border-dashed border-[#1C2B4A]/25 text-black font-bold text-center w-full h-6 sm:h-4 outline-none hover:bg-yellow-50/50 focus:bg-yellow-50 focus:border-solid pl-handwritten text-[13px] select-text"
                                />
                                <span className="text-center">=</span>
                                <span className="pl-handwritten-strong font-bold text-neutral-800 pr-1 text-[13px] text-right min-w-[64px]">
                                  {(notes[key] * value).toLocaleString("en-IN")}
                                </span>
                              </div>
                            ))}
                            <div className="grid grid-cols-[34px_10px_1fr_10px_auto] items-center gap-1 h-7 sm:h-[20px] border-t border-[#A33A32]/30 font-bold">
                              <span className="col-span-4 text-right pr-1 text-[#A33A32]">Total</span>
                              <span className="pl-handwritten-strong text-neutral-900 text-[13px] text-right min-w-[64px]">
                                {totalCashCounted.toLocaleString("en-IN")}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-col justify-end text-[11px] leading-4 select-none pl-0 sm:pl-1 font-handwritten">
                          <div className="grid grid-cols-[1fr_auto] items-center gap-1 h-6 sm:h-[20px]">
                            <span className="truncate">Cash Collection:</span>
                            <span className="pl-handwritten-strong font-bold text-neutral-800 text-[13px] text-right">
                              {totalCashCounted.toLocaleString("en-IN")}
                            </span>
                          </div>
                          <div className="grid grid-cols-[1fr_auto] items-center gap-1 h-6 sm:h-[20px]">
                            <span className="text-[#103F91] truncate">
                              Slips &amp; Credit{totalAutoUpiAmount > 0 ? " (incl. UPI)" : ""}{debitAdjustmentsTotal > 0 ? " + Dr" : ""}:
                            </span>
                            <span className="pl-handwritten-strong font-bold text-neutral-800 text-[13px] text-right">
                              {Math.round(totalVouchersAndUpi).toLocaleString("en-IN")}
                            </span>
                          </div>
                          <div className="grid grid-cols-[1fr_auto] items-center gap-1 border-b border-[#A33A32]/25 h-6 sm:h-[20px]">
                            <span className="text-[#A33A32] truncate">Expenses:</span>
                            <span className="pl-handwritten-strong font-bold text-neutral-800 text-[13px] text-right">
                              {Math.round(totalExpensesAmount).toLocaleString("en-IN")}
                            </span>
                          </div>

                          <div className="grid grid-cols-[1fr_auto] items-center gap-1 h-7 sm:h-[20px]">
                            <span className="truncate">Cash Sent Home:</span>
                            <input
                              type="number"
                              inputMode="numeric"
                              disabled={isLocked}
                              value={cashHome || ""}
                              placeholder="0"
                              onChange={(e) => {
                                const val = parseInt(e.target.value) || 0;
                                setCashHome(val);
                                saveDenominations(notes, val, prevDeposit, ledgerInterest);
                              }}
                              className="bg-transparent border-b border-dashed border-[#1C2B4A]/25 text-black font-bold text-right w-24 h-6 sm:h-4 outline-none hover:bg-yellow-50/50 focus:bg-yellow-50 focus:border-solid pl-handwritten text-[13px] select-text"
                            />
                          </div>

                          <div className="grid grid-cols-[1fr_auto] items-center gap-1 border-b border-[#A33A32]/20 h-7 sm:h-[20px]">
                            <span className="truncate">
                              Deposited to Bank:
                              {bankDepositsTotal > 0 && (
                                <Link
                                  to="/dashboard/bank-accounts"
                                  className="ml-1 text-[9px] font-sans font-semibold text-teal-800 underline"
                                >
                                  (Cash &amp; Bank)
                                </Link>
                              )}
                            </span>
                            {bankDepositsTotal > 0 ? (
                              <span
                                className="pl-handwritten-strong font-bold text-teal-900 text-[13px] text-right"
                                title="Linked automatically from Cash & Bank deposits for this date"
                              >
                                {Math.round(bankDepositsTotal).toLocaleString("en-IN")}
                              </span>
                            ) : (
                              <input
                                type="number"
                                inputMode="numeric"
                                disabled={isLocked}
                                value={prevDeposit || ""}
                                placeholder="0"
                                onChange={(e) => {
                                  const val = parseInt(e.target.value) || 0;
                                  setPrevDeposit(val);
                                  saveDenominations(notes, cashHome, val, ledgerInterest);
                                }}
                                className="bg-transparent border-b border-dashed border-[#1C2B4A]/25 text-black font-bold text-right w-24 h-6 sm:h-4 outline-none hover:bg-yellow-50/50 focus:bg-yellow-50 focus:border-solid pl-handwritten text-[13px] select-text"
                              />
                            )}
                          </div>

                          <div className="grid grid-cols-[1fr_auto] items-center gap-1 font-bold text-red-800 border-t-2 border-double border-[#A33A32]/50 h-7 sm:h-[20px]">
                            <span className="pl-handwritten-red truncate">Grand Total:</span>
                            <span className="pl-handwritten-strong underline decoration-double decoration-[#A33A32] text-neutral-900 text-[13px] text-right">
                              {grandTotalLeft.toLocaleString("en-IN")}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* ========================================================
                RIGHT PAGE: EDITABLE OPENING / CLOSING / NET + CASH INCOME / LOAN
               ======================================================== */}
                    <div
                      className={`pl-register-page-right flex-col select-none ${mobileBookView === "left" ? "hidden lg:flex" : "flex"
                        }`}
                    >
                      <div
                        onClick={() => triggerPageTurn("next")}
                        className={`pl-page-corner-right no-print ${isWideLayout ? "block" : "hidden lg:block"}`}
                        title="Click to turn to next page/day"
                      />

                      <div className="pl-register-page-header">
                        <div className="text-center flex-1 flex flex-col items-center min-w-0">
                          <span className="pl-handwritten-header pl-handwritten-red tracking-wide sm:tracking-widest font-bold truncate max-w-full">
                            Nozzle Readings &amp; Sales
                          </span>
                          <div className="text-[10px] font-mono font-bold inline-block px-2 sm:px-4 text-neutral-800 truncate max-w-full">
                            {formattedDateHeader}{" "}
                            <span className="hidden sm:inline text-[9px] text-neutral-500 font-normal no-print">
                              (Open / Close / Net editable · Enter jumps across row)
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Editable Nozzle Readings inside the book lines */}
                      {mismatchedOpenings.length > 0 && !isLocked && (
                        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/50 bg-amber-50 px-2 py-1 text-[10px] font-sans text-amber-900 no-print">
                          <span>
                            ⚠ {mismatchedOpenings.length} nozzle opening(s) don&apos;t match last day&apos;s closing.
                          </span>
                          <button
                            type="button"
                            onClick={syncOpeningsFromLastClosing}
                            className="rounded border border-amber-600/40 bg-white px-2 py-0.5 font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
                          >
                            Sync from Last Closing
                          </button>
                        </div>
                      )}
                      <div data-tour="register-nozzles" className="text-[12px] relative mt-[0px]">
                        {activeNozzles.length === 0 ? (
                          <div className="py-8 text-center text-xs text-neutral-600 font-sans">
                            No nozzles configured yet.{" "}
                            <Link to="/dashboard/inventory" className="text-[#A33A32] underline font-semibold">
                              Add Tanks &amp; Nozzles in Inventory →
                            </Link>
                          </div>
                        ) : useCompactNozzleCards ? (
                          /* Mobile Single-Page 2-Column Touch-Friendly Nozzle Cards */
                          <div className="space-y-3 pb-2">
                            {Object.entries(groupedDispensers).map(([dispName, dispNozzles]) => (
                              <div key={dispName} className="space-y-1.5 border-b border-[#A33A32]/25 pb-2.5">
                                <div className="flex items-center justify-between text-[11px] font-bold text-[#A33A32]">
                                  <span className="pl-handwritten-red font-bold text-[13px]">{dispName}</span>
                                  <span className="text-[9px] font-mono text-neutral-500">Open → Close → Net L</span>
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                  {dispNozzles.map((noz) => (
                                    <div
                                      key={noz.nozzle_uuid}
                                      className="rounded-lg border border-[#A33A32]/20 bg-white/45 p-2 space-y-1.5"
                                    >
                                      <div className="text-center pl-handwritten-strong text-[#103F91] font-bold text-[13px] border-b border-[#A33A32]/15 pb-0.5 truncate">
                                        {noz.nozzle_name}
                                      </div>
                                      <label className="flex items-center justify-between gap-1 text-[10px] font-mono text-neutral-600">
                                        <span>Open</span>
                                        <input
                                          ref={(el) => {
                                            openingInputRefs.current[noz.idx] = el;
                                          }}
                                          data-nozzle-row="open"
                                          data-nozzle-idx={noz.idx}
                                          type="number"
                                          inputMode="decimal"
                                          step="0.01"
                                          disabled={isLocked}
                                          value={noz.opening_str}
                                          placeholder="Opening"
                                          onChange={(e) =>
                                            handleNozzleFieldChange(
                                              noz.nozzle_uuid,
                                              "opening",
                                              e.target.value,
                                              noz.opening_reading,
                                              noz.meter_capacity
                                            )
                                          }
                                          onKeyDown={onNozzleEnter("open", noz.idx, false)}
                                          className="w-24 h-7 bg-white/80 rounded border border-[#103F91]/25 px-1 text-right text-[#103F91] outline-none focus:border-[#103F91] pl-handwritten text-[13px] select-text"
                                        />
                                      </label>
                                      {rateChanged6am && (
                                        <label className="flex items-center justify-between gap-1 text-[10px] font-mono text-[#A33A32]">
                                          <span>6 AM</span>
                                          <input
                                            type="number"
                                            inputMode="decimal"
                                            step="0.01"
                                            disabled={isLocked}
                                            value={noz.interim_str}
                                            placeholder="6 AM"
                                            onChange={(e) =>
                                              handleNozzleFieldChange(
                                                noz.nozzle_uuid,
                                                "interim6am",
                                                e.target.value,
                                                noz.opening_reading,
                                                noz.meter_capacity
                                              )
                                            }
                                            className="w-24 h-7 bg-white/80 rounded border border-[#A33A32]/30 px-1 text-right text-[#A33A32] outline-none text-[12px] select-text"
                                          />
                                        </label>
                                      )}
                                      <label className="flex items-center justify-between gap-1 text-[10px] font-mono text-[#103F91] font-bold">
                                        <span>Close</span>
                                        <input
                                          ref={(el) => {
                                            closingInputRefs.current[noz.idx] = el;
                                          }}
                                          data-nozzle-row="close"
                                          data-nozzle-idx={noz.idx}
                                          type="number"
                                          inputMode="decimal"
                                          step="0.01"
                                          disabled={isLocked}
                                          value={noz.closing_str}
                                          placeholder="Closing"
                                          onChange={(e) =>
                                            handleNozzleFieldChange(
                                              noz.nozzle_uuid,
                                              "closing",
                                              e.target.value,
                                              noz.opening_reading,
                                              noz.meter_capacity
                                            )
                                          }
                                          onKeyDown={onNozzleEnter("close", noz.idx, true)}
                                          className="w-24 h-7 bg-white/90 rounded border border-[#103F91]/45 px-1 text-right text-[#103F91] font-bold outline-none focus:border-[#103F91] pl-handwritten-strong text-[13px] select-text"
                                        />
                                      </label>
                                      <label className="flex items-center justify-between gap-1 text-[10px] font-mono text-emerald-800 font-bold">
                                        <span>Net L</span>
                                        <input
                                          ref={(el) => {
                                            netInputRefs.current[noz.idx] = el;
                                          }}
                                          data-nozzle-row="net"
                                          data-nozzle-idx={noz.idx}
                                          type="number"
                                          inputMode="decimal"
                                          step="0.01"
                                          min="0"
                                          disabled={isLocked}
                                          value={noz.net_str}
                                          placeholder="Net L"
                                          onChange={(e) =>
                                            handleNozzleFieldChange(
                                              noz.nozzle_uuid,
                                              "net",
                                              e.target.value,
                                              noz.opening_reading,
                                              noz.meter_capacity
                                            )
                                          }
                                          onKeyDown={onNozzleEnter("net", noz.idx, true)}
                                          className="w-24 h-7 bg-emerald-50/70 rounded border border-emerald-700/35 px-1 text-right text-emerald-800 font-bold outline-none focus:border-emerald-800 pl-handwritten-strong text-[13px] select-text"
                                        />
                                      </label>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          /* Paired 2×2 Paper-Register Layout: [MPD 1 (2×2) | MPD 2 (2×2)] then below [MPD 3 (2×2) | MPD 4 (2×2)] */
                          (() => {
                            const entries = Object.entries(groupedDispensers);
                            const dispPairs: [string, typeof activeNozzles][][] = [];
                            for (let i = 0; i < entries.length; i += 2) {
                              dispPairs.push(entries.slice(i, i + 2));
                            }
                            return (
                              <div className="space-y-3">
                                {dispPairs.map((pair, pairIdx) => (
                                  <div
                                    key={`disp-pair-${pairIdx}`}
                                    className={`grid grid-cols-2 divide-x divide-[#A33A32]/25 ${pairIdx > 0 ? "border-t border-[#A33A32]/35 pt-2" : ""
                                      }`}
                                  >
                                    {pair.map(([dispName, dispNozzles], slotIdx) => {
                                      const rows: (typeof dispNozzles)[] = [];
                                      for (let i = 0; i < dispNozzles.length; i += 2) {
                                        rows.push(dispNozzles.slice(i, i + 2));
                                      }
                                      return (
                                        <div
                                          key={dispName}
                                          className={slotIdx === 0 ? "pr-2" : "pl-2"}
                                        >
                                          <div className="text-center pl-handwritten-strong font-bold text-[#A33A32] text-[10px] leading-tight mb-0.5 select-none">
                                            {dispName}
                                          </div>
                                          {rows.map((rowNozzles, rowIdx) => (
                                            <div
                                              key={`${dispName}-r-${rowIdx}`}
                                              className={
                                                rowIdx > 0
                                                  ? "mt-1.5 pt-1 border-t border-dashed border-[#A33A32]/20"
                                                  : ""
                                              }
                                            >
                                              {/* Nozzle Names */}
                                              <div className="grid grid-cols-2 h-[20px] items-center text-center pl-handwritten-strong text-[#103F91] font-bold">
                                                {rowNozzles.map((noz) => (
                                                  <div
                                                    key={noz.nozzle_uuid}
                                                    className="h-full flex items-center justify-center truncate"
                                                  >
                                                    {noz.nozzle_name}
                                                  </div>
                                                ))}
                                                {Array.from({ length: Math.max(0, 2 - rowNozzles.length) }).map((_, i) => (
                                                  <div key={`ph1-${i}`} className="h-full" />
                                                ))}
                                              </div>

                                              {/* Editable Closing Readings (on top, matching paper register) */}
                                              <div className="grid grid-cols-2 h-[20px] items-center text-center pl-handwritten-strong text-[#103F91] font-bold">
                                                {rowNozzles.map((noz) => (
                                                  <div
                                                    key={noz.nozzle_uuid}
                                                    className="h-full flex items-center justify-center px-0.5"
                                                  >
                                                    <input
                                                      ref={(el) => {
                                                        closingInputRefs.current[noz.idx] = el;
                                                      }}
                                                      data-nozzle-row="close"
                                                      data-nozzle-idx={noz.idx}
                                                      type="number"
                                                      inputMode="decimal"
                                                      step="0.01"
                                                      disabled={isLocked}
                                                      value={noz.closing_str}
                                                      placeholder="Closing"
                                                      title="Closing reading (Enter → next nozzle closing)"
                                                      onChange={(e) =>
                                                        handleNozzleFieldChange(
                                                          noz.nozzle_uuid,
                                                          "closing",
                                                          e.target.value,
                                                          noz.opening_reading,
                                                          noz.meter_capacity
                                                        )
                                                      }
                                                      onKeyDown={onNozzleEnter("close", noz.idx, true)}
                                                      className="w-full max-w-[88px] h-4 bg-transparent border-b border-dashed border-[#103F91]/40 text-center text-[#103F91] font-bold outline-none focus:bg-yellow-50/70 focus:border-solid pl-handwritten-strong text-[13px] select-text"
                                                    />
                                                  </div>
                                                ))}
                                                {Array.from({ length: Math.max(0, 2 - rowNozzles.length) }).map((_, i) => (
                                                  <div key={`ph2-${i}`} className="h-full" />
                                                ))}
                                              </div>

                                              {/* Optional 6 AM Interim Reading */}
                                              {rateChanged6am && (
                                                <div className="grid grid-cols-2 h-[20px] items-center text-center pl-handwritten text-[#A33A32] text-[11px]">
                                                  {rowNozzles.map((noz) => (
                                                    <div
                                                      key={noz.nozzle_uuid}
                                                      className="h-full flex items-center justify-center px-0.5"
                                                    >
                                                      <input
                                                        data-nozzle-row="interim"
                                                        data-nozzle-idx={noz.idx}
                                                        type="number"
                                                        inputMode="decimal"
                                                        step="0.01"
                                                        disabled={isLocked}
                                                        value={noz.interim_str}
                                                        placeholder="6 AM"
                                                        onChange={(e) =>
                                                          handleNozzleFieldChange(
                                                            noz.nozzle_uuid,
                                                            "interim6am",
                                                            e.target.value,
                                                            noz.opening_reading,
                                                            noz.meter_capacity
                                                          )
                                                        }
                                                        onKeyDown={onNozzleEnter("interim", noz.idx, false)}
                                                        className="w-full max-w-[88px] h-4 bg-transparent border-b border-dashed border-[#A33A32]/40 text-center text-[#A33A32] outline-none focus:bg-yellow-50/70 text-[11px] select-text"
                                                      />
                                                    </div>
                                                  ))}
                                                  {Array.from({ length: Math.max(0, 2 - rowNozzles.length) }).map((_, i) => (
                                                    <div key={`ph6-${i}`} className="h-full" />
                                                  ))}
                                                </div>
                                              )}

                                              {/* Editable Opening Readings (below Closing) */}
                                              <div className="grid grid-cols-2 h-[20px] items-center text-center pl-handwritten text-[#103F91]">
                                                {rowNozzles.map((noz) => (
                                                  <div
                                                    key={noz.nozzle_uuid}
                                                    className="h-full flex items-center justify-center px-0.5"
                                                  >
                                                    <input
                                                      ref={(el) => {
                                                        openingInputRefs.current[noz.idx] = el;
                                                      }}
                                                      data-nozzle-row="open"
                                                      data-nozzle-idx={noz.idx}
                                                      type="number"
                                                      inputMode="decimal"
                                                      step="0.01"
                                                      disabled={isLocked}
                                                      value={noz.opening_str}
                                                      placeholder="Opening"
                                                      title="Opening reading (Enter → next nozzle opening)"
                                                      onChange={(e) =>
                                                        handleNozzleFieldChange(
                                                          noz.nozzle_uuid,
                                                          "opening",
                                                          e.target.value,
                                                          noz.opening_reading,
                                                          noz.meter_capacity
                                                        )
                                                      }
                                                      onKeyDown={onNozzleEnter("open", noz.idx, false)}
                                                      className="w-full max-w-[88px] h-4 bg-transparent border-b border-dashed border-[#103F91]/25 text-center text-[#103F91] outline-none focus:bg-yellow-50/70 focus:border-solid pl-handwritten text-[12px] select-text"
                                                    />
                                                  </div>
                                                ))}
                                                {Array.from({ length: Math.max(0, 2 - rowNozzles.length) }).map((_, i) => (
                                                  <div key={`ph3-${i}`} className="h-full" />
                                                ))}
                                              </div>

                                              {/* Editable Net Liters Sold */}
                                              <div className="grid grid-cols-2 h-[20px] items-center text-center pl-handwritten-strong text-[#103F91] font-bold">
                                                {rowNozzles.map((noz) => (
                                                  <div
                                                    key={noz.nozzle_uuid}
                                                    className="h-full flex items-center justify-center px-0.5"
                                                  >
                                                    <input
                                                      ref={(el) => {
                                                        netInputRefs.current[noz.idx] = el;
                                                      }}
                                                      data-nozzle-row="net"
                                                      data-nozzle-idx={noz.idx}
                                                      type="number"
                                                      inputMode="decimal"
                                                      step="0.01"
                                                      min="0"
                                                      disabled={isLocked}
                                                      value={noz.net_str}
                                                      placeholder="Net L"
                                                      title="Net liters sold — typing Net auto-computes Closing!"
                                                      onChange={(e) =>
                                                        handleNozzleFieldChange(
                                                          noz.nozzle_uuid,
                                                          "net",
                                                          e.target.value,
                                                          noz.opening_reading,
                                                          noz.meter_capacity
                                                        )
                                                      }
                                                      onKeyDown={onNozzleEnter("net", noz.idx, true)}
                                                      className="w-full max-w-[88px] h-4 bg-transparent border-b border-dashed border-[#103F91]/40 text-center text-emerald-800 font-bold outline-none focus:bg-yellow-50/70 focus:border-solid pl-handwritten-strong text-[12px] select-text"
                                                    />
                                                  </div>
                                                ))}
                                                {Array.from({ length: Math.max(0, 2 - rowNozzles.length) }).map((_, i) => (
                                                  <div key={`ph4-${i}`} className="h-full" />
                                                ))}
                                              </div>
                                            </div>
                                          ))}
                                        </div>
                                      );
                                    })}
                                  </div>
                                ))}
                              </div>
                            );
                          })()
                        )}
                      </div>

                      {/* Fuel type calculation equations */}
                      <div className={isWideLayout ? "pr-8" : "pr-1 sm:pr-8"}>
                        <div className="h-2 sm:h-[20px]" />

                        {[
                          { label: "H.S.D", fuelKey: "DIESEL" as const, summary: hsdSummary, rate: hsdRate, amt: hsdAmt },
                          { label: "M.S", fuelKey: "PETROL" as const, summary: msSummary, rate: msRate, amt: msAmt },
                          { label: "Speed", fuelKey: "SPEED" as const, summary: speedSummary, rate: msRate2, amt: speedAmt },
                        ].map(({ label, fuelKey, summary, rate, amt }) => (
                          <div
                            key={label}
                            className={`flex ${isWideLayout ? "flex-nowrap h-[20px]" : "flex-wrap sm:flex-nowrap min-h-[24px] sm:h-[20px] py-0.5 sm:py-0"
                              } items-center gap-x-1 pl-handwritten text-[#103F91] text-[12px] sm:text-[13px]`}
                          >
                            <span className="font-bold text-[#A33A32] w-[44px] sm:w-[50px] shrink-0">{label}</span>
                            <span>= {summary.rawQty.toLocaleString()}</span>
                            <span className="inline-flex items-center">
                              -{" "}
                              <input
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="0.5"
                                disabled={isLocked}
                                value={summary.testing || ""}
                                placeholder="0"
                                title="Testing liters (editable)"
                                onChange={(e) => updateFuelTesting(fuelKey, e.target.value)}
                                className="w-10 h-5 sm:h-4 mx-0.5 bg-transparent border-b border-dashed border-[#103F91]/40 text-center text-[#103F91] font-semibold outline-none focus:bg-yellow-50/70 focus:border-solid text-[12px] select-text"
                              />
                            </span>
                            <span>= {summary.netVol.toLocaleString()} L</span>
                            <span className="text-[#A33A32]">× {rate}</span>
                            <span className="ml-auto font-bold pl-handwritten-strong text-[13px] pr-1">
                              {formatLedgerAmount(amt)}
                            </span>
                          </div>
                        ))}

                        <div className="h-2 sm:h-[20px]" />

                        {/* Cash Income, Recoveries & Inline Cash Income / Money Lended */}
                        <div className="border-t border-[#A33A32]/30">
                          {activeVouchers
                            .filter((row) => row.paymentMode === "CASH")
                            .map((row) => (
                              <div key={row.uuid} className="flex items-center min-h-[24px] sm:h-[20px] pl-handwritten text-[12px]">
                                <span className="truncate flex-1 pr-2">{row.customer_name} [CASH]</span>
                                <span className="pl-handwritten-strong font-bold text-[13px] pr-1 shrink-0">
                                  {formatLedgerAmount(row.amount)}
                                </span>
                              </div>
                            ))}
                          {unpairedCashOtherIncomes.map((row) => (
                            <div key={row.uuid} className="group flex items-center min-h-[24px] sm:h-[20px] pl-handwritten text-[12px]">
                              <span className="truncate flex-1 pr-2">
                                {row.customer_name}
                                {!isLocked && (
                                  <button
                                    type="button"
                                    onClick={() => deleteIncomeMutation.mutate(row.uuid)}
                                    className="opacity-70 lg:opacity-0 lg:group-hover:opacity-100 text-rose-600 ml-1 no-print cursor-pointer"
                                    title="Delete income"
                                  >
                                    <Trash2 size={12} className="inline" />
                                  </button>
                                )}
                              </span>
                              <span className="pl-handwritten-strong font-bold text-[13px] pr-1 shrink-0">
                                {formatLedgerAmount(row.amount)}
                              </span>
                            </div>
                          ))}
                          {cashPaymentsForDate.length > 0 && (
                            <div className="flex items-center min-h-[22px] sm:h-[18px] text-[10px] font-sans font-bold uppercase tracking-wide text-emerald-800 border-t border-dashed border-[#A33A32]/25 pt-0.5">
                              <span className="flex-1">Customer Cash Payments (Jama)</span>
                              <span className="font-mono pr-1">{formatLedgerAmount(totalCashPayments)}</span>
                            </div>
                          )}
                          {cashPaymentsForDate.map((p) => {
                            const interestRows = cashInterestByPaymentUuid.get(p.uuid) ?? [];
                            return (
                              <div key={p.uuid}>
                                <div className="flex items-center min-h-[24px] sm:h-[20px] pl-handwritten text-[12px]">
                                  <span className="truncate flex-1 pr-2">Jama: {p.customer_name} [CASH]</span>
                                  <span className="pl-handwritten-strong font-bold text-[13px] pr-1 shrink-0">
                                    {formatLedgerAmount(p.amount)}
                                  </span>
                                </div>
                                {interestRows.map((inc) => (
                                  <div key={inc.uuid} className="group flex items-center min-h-[24px] sm:h-[20px] pl-handwritten text-[12px] text-emerald-900">
                                    <span className="truncate flex-1 pl-3 pr-2">
                                      ↳ {p.customer_name} — Interest [CASH]
                                      {!isLocked && (
                                        <button
                                          type="button"
                                          onClick={() => deleteIncomeMutation.mutate(inc.uuid)}
                                          className="opacity-70 lg:opacity-0 lg:group-hover:opacity-100 text-rose-600 ml-1 no-print cursor-pointer"
                                          title="Delete interest income"
                                        >
                                          <Trash2 size={12} className="inline" />
                                        </button>
                                      )}
                                    </span>
                                    <span className="pl-handwritten-strong font-bold text-[13px] pr-1 shrink-0">
                                      {formatLedgerAmount(inc.amount)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            );
                          })}

                          {/* Non-cash Credit Adjustments from Customer Ledger (RIGHT side, does not change Cash) */}
                          {creditAdjustments.length > 0 && (
                            <div className="pt-1 border-t border-dashed border-[#A33A32]/25 space-y-0.5">
                              <div className="flex items-center justify-between gap-2 min-h-[22px] sm:h-[18px] text-[10px] font-sans font-bold uppercase tracking-wide text-emerald-800">
                                <span className="flex-1 truncate">Ledger Credit Adjustments (Non-cash)</span>
                                <span className="font-mono tabular-nums pr-1 shrink-0">
                                  {formatLedgerAmount(creditAdjustmentsTotal)}
                                </span>
                              </div>
                              {creditAdjustments.map((adj) => (
                                <div key={adj.uuid} className="flex items-center min-h-[24px] sm:h-[20px] pl-handwritten text-[12px] text-emerald-900">
                                  <span className="truncate flex-1 pr-2">
                                    Cr: {adj.customer_name}
                                    {adj.remarks ? ` — ${adj.remarks}` : ""}
                                  </span>
                                  <span className="pl-handwritten-strong font-bold text-[13px] pr-1 shrink-0">
                                    {formatLedgerAmount(adj.amount)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Inline Right-Page Cash Income / Money Lended Entry */}
                          {!isLocked && (
                            <div
                              className={`flex ${isWideLayout ? "flex-nowrap h-[24px]" : "flex-wrap sm:flex-nowrap min-h-[28px] sm:h-[24px] py-1 sm:py-0"
                                } items-center gap-1.5 pl-handwritten text-[12px] no-print`}
                            >
                              <select
                                value={rightMode}
                                onChange={(e) => setRightMode(e.target.value as RightEntryMode)}
                                className="h-7 sm:h-5 rounded border border-[#103F91]/30 bg-white/80 px-1 text-[10px] font-sans font-semibold text-[#103F91] outline-none"
                              >
                                <option value="INCOME">+ Cash Income</option>
                                <option value="LEND_CASH">− Money Lended</option>
                              </select>
                              <input
                                ref={rightDescRef}
                                type="text"
                                value={rightDesc}
                                placeholder={
                                  rightMode === "LEND_CASH"
                                    ? "Customer (Loan)..."
                                    : "Lube, Scrap..."
                                }
                                onChange={(e) => setRightDesc(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    focusAndScroll(rightAmtRef.current);
                                  }
                                }}
                                className={`flex-1 min-w-[120px] h-7 sm:h-4 bg-transparent border-b border-dashed border-[#1C2B4A]/35 text-[12px] outline-none focus:bg-yellow-50/70 focus:border-solid select-text ${rightMode === "LEND_CASH"
                                  ? "text-[#A33A32] pl-handwritten-red placeholder:text-[#A33A32]/45"
                                  : "text-[#103F91] pl-handwritten placeholder:text-[#103F91]/45"
                                  }`}
                              />
                              <input
                                ref={rightAmtRef}
                                type="number"
                                inputMode="decimal"
                                value={rightAmt}
                                placeholder="₹ Amt"
                                onChange={(e) => setRightAmt(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    saveRightBookEntryMutation.mutate();
                                  }
                                }}
                                className="w-20 h-7 sm:h-4 bg-transparent border-b border-dashed border-[#1C2B4A]/35 text-right text-[#103F91] placeholder:text-[#103F91]/45 pl-handwritten-strong font-bold text-[12px] outline-none focus:bg-yellow-50/70 focus:border-solid select-text"
                              />
                              <button
                                type="button"
                                disabled={saveRightBookEntryMutation.isPending || !rightDesc || !rightAmt}
                                onClick={() => saveRightBookEntryMutation.mutate()}
                                className="h-7 sm:h-5 px-2 rounded bg-[#103F91] text-white font-sans font-semibold text-[10px] cursor-pointer disabled:opacity-35"
                                title="Save"
                              >
                                +
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="h-2 sm:h-[20px]" />

                        {ledgerInterest > 0 && (
                          <div className="flex justify-between items-center text-[12px] pl-handwritten h-6 sm:h-[20px]">
                            <span className="truncate pr-2">Ledger Interest</span>
                            <span className="pl-handwritten-strong font-bold text-[13px] pr-1 shrink-0">
                              {formatLedgerAmount(ledgerInterest)}
                            </span>
                          </div>
                        )}
                        <div className="flex flex-wrap justify-between items-center gap-1 text-[12px] border-t border-dashed border-[#A33A32]/30 pt-0.5 text-emerald-900 min-h-[22px] sm:h-[20px]">
                          <span className="inline-flex items-center gap-1.5 font-sans font-bold">
                            <Link
                              to="/dashboard/bank-accounts"
                              className="hover:underline"
                              title="Open Cash & Bank"
                            >
                              Cash Available (Cash &amp; Bank)
                            </Link>
                            {!isOperator && (
                              <>
                                <button
                                  type="button"
                                  disabled={!liquidSummary}
                                  onClick={() => {
                                    adjustCashMutation.reset();
                                    setEditCashAmount(String(cashAvailableForRegister));
                                    setEditCashReason("");
                                    setEditCashOpen(true);
                                  }}
                                  className="no-print inline-flex items-center gap-0.5 rounded border border-emerald-700/30 bg-emerald-50 px-1.5 py-0.2 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer disabled:opacity-40"
                                  title="Edit cash balance for this date"
                                >
                                  <Pencil size={9} /> Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCashBreakdownOpen(true)}
                                  className="no-print inline-flex items-center rounded border border-neutral-400/50 bg-white px-1.5 py-0.2 text-[10px] font-semibold text-neutral-700 hover:bg-neutral-100 cursor-pointer"
                                  title="See exact formula and any entries added after last adjustment"
                                >
                                  Why?
                                </button>
                              </>
                            )}
                            {totalCashCounted > 0 && (
                              <span className="text-[10px] font-normal text-neutral-600">
                                (Drawer: ₹{Math.round(totalCashCounted).toLocaleString("en-IN")})
                              </span>
                            )}
                          </span>
                          <span className="font-mono font-bold text-[13px] pr-1">
                            ₹{cashAvailableForRegister.toLocaleString("en-IN")}
                          </span>
                        </div>

                        <div className="flex justify-between text-red-800 font-bold text-sm border-t-2 border-double border-[#A33A32]/50 h-7 sm:h-[20px] items-center">
                          <span className="pl-handwritten-red">Grand Total:</span>
                          <span className="pl-handwritten-strong underline decoration-double decoration-[#A33A32] text-neutral-900 text-[14px] pr-1">
                            {grandTotalRight.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* BELOW REGISTER 1: Interlinked Simple Entry Form (Desktop & Full-Book view) */}
      <div
        data-tour="register-structured-form"
        className={`surface-card overflow-hidden no-print ${mobileBookView === "cards" ? "hidden lg:block" : ""
          }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 bg-surface-2/60 border-b border-hairline px-4 py-3">
          <div className="min-w-0">
            <p className="pl-micro-label font-mono text-primary">QUICK SHIFT WORKSPACE</p>
            <h3 className="text-sm font-bold text-ink">
              {t("Simple Entry Form (Linked Live with Register Above)")}
            </h3>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowStructuredForm((p) => !p)}
            className="h-8 text-xs shrink-0"
          >
            {showStructuredForm ? (
              <>
                <ChevronUp className="h-3.5 w-3.5 mr-1" /> {t("Hide Form")}
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5 mr-1" /> {t("Show Simple Form")}
              </>
            )}
          </Button>
        </div>

        {showStructuredForm && (
          <div className="p-3 sm:p-4 space-y-3">
            {/* Sub-header pill tabs inside Simple Form */}
            <div className="flex items-center gap-1.5 rounded-xl border border-hairline bg-surface-2 p-1 overflow-x-auto no-scrollbar">
              {(
                [
                  { id: "meters", label: t("Meter Readings (Open / Close / Net)") },
                  { id: "entries", label: t("Add Slip, Credit, UPI, Income, Expense or Loan") },
                  { id: "cash", label: t("Notes & Bank Deposit") },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStructuredTab(tab.id)}
                  className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs transition whitespace-nowrap cursor-pointer ${structuredTab === tab.id
                    ? "bg-[#F97316] text-white font-semibold shadow-xs"
                    : "text-ink-muted hover:text-ink font-medium hover:bg-surface-1"
                    }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {structuredTab === "meters" && (
              <div className="space-y-3">
                {activeNozzles.length === 0 ? (
                  <p className="text-xs text-ink-muted py-2">No nozzles configured.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    {activeNozzles.map((noz) => (
                      <div
                        key={`form-${noz.nozzle_uuid}`}
                        className="rounded-lg border border-hairline bg-surface-2/60 p-2.5 space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between font-bold text-ink">
                          <span>{noz.nozzle_name}</span>
                          <span className="text-[10px] font-mono text-fuel-amber">{noz.dispenser_name}</span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          <label className="space-y-0.5">
                            <span className="text-[10px] text-ink-muted block">{t("Opening")}</span>
                            <Input
                              type="number"
                              inputMode="decimal"
                              step="0.01"
                              disabled={isLocked}
                              value={noz.opening_str}
                              onChange={(e) =>
                                handleNozzleFieldChange(
                                  noz.nozzle_uuid,
                                  "opening",
                                  e.target.value,
                                  noz.opening_reading,
                                  noz.meter_capacity
                                )
                              }
                              className="h-8 font-mono text-xs px-1.5"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[10px] text-ink-muted block">{t("Closing")}</span>
                            <Input
                              type="number"
                              inputMode="decimal"
                              step="0.01"
                              disabled={isLocked}
                              value={noz.closing_str}
                              onChange={(e) =>
                                handleNozzleFieldChange(
                                  noz.nozzle_uuid,
                                  "closing",
                                  e.target.value,
                                  noz.opening_reading,
                                  noz.meter_capacity
                                )
                              }
                              className="h-8 font-mono text-xs px-1.5"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[10px] text-emerald-500 block font-semibold">{t("Net L")}</span>
                            <Input
                              type="number"
                              inputMode="decimal"
                              step="0.01"
                              min={0}
                              disabled={isLocked}
                              value={noz.net_str}
                              onKeyDown={blockInvalidNetKey}
                              onChange={(e) =>
                                handleNozzleFieldChange(
                                  noz.nozzle_uuid,
                                  "net",
                                  e.target.value,
                                  noz.opening_reading,
                                  noz.meter_capacity
                                )
                              }
                              className="h-8 font-mono text-xs px-1.5"
                            />
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {!isLocked && activeNozzles.length > 0 && (
                  <div className="flex justify-end">
                    <Button
                      size="sm"
                      disabled={saveReadingsMutation.isPending}
                      onClick={() => saveReadingsMutation.mutate()}
                    >
                      <Save className="h-3.5 w-3.5 mr-1.5" />
                      {saveReadingsMutation.isPending ? t("Saving...") : t("Save Readings")}
                    </Button>
                  </div>
                )}
              </div>
            )}
            {structuredTab === "entries" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end text-xs">
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-ink-muted block">{t("Type")}</span>
                  <select
                    disabled={isLocked}
                    value={leftMode}
                    onChange={(e) => setLeftMode(e.target.value as LeftEntryMode)}
                    className="h-9 w-full rounded-md border border-hairline bg-surface-2 px-2 text-xs text-ink font-semibold outline-none"
                  >
                    <option value="CREDIT">{t("Credit")}</option>
                    <option value="CASH">{t("Cash Slip")}</option>
                    <option value="INC_CASH">{t("Inc ₹")}</option>
                    <option value="UPI">{t("UPI")}</option>
                    <option value="BANK">POS / Bank</option>
                    <option value="CARD">Card</option>
                    <option value="BPCL">BPCL Card</option>
                    <option value="FUEL_EXP">Fuel Exp</option>
                    <option value="EXP_CASH">{t("Exp ₹")}</option>
                    <option value="EXP_BANK">{t("Exp Bk")}</option>
                    <option value="LEND_CASH">{t("Loan")}</option>
                  </select>
                </label>

                {(leftMode === "CREDIT" || leftMode === "CASH" || leftMode === "UPI" || leftMode === "BANK" || leftMode === "CARD" || leftMode === "BPCL" || leftMode === "FUEL_EXP") && (
                  <label className="space-y-1">
                    <span className="text-[11px] font-medium text-ink-muted block">{t("Fuel Type")}</span>
                    <select
                      disabled={isLocked}
                      value={leftFuel}
                      onChange={(e) => setLeftFuel(e.target.value as FuelType)}
                      className="h-9 w-full rounded-md border border-hairline bg-surface-2 px-2 text-xs text-ink outline-none"
                    >
                      <option value="DIESEL">{t("Diesel")}</option>
                      <option value="PETROL">{t("Petrol")}</option>
                      <option value="SPEED">{t("Speed")}</option>
                    </select>
                  </label>
                )}

                {leftMode === "FUEL_EXP" && (
                  <>
                    <label className="space-y-1">
                      <span className="text-[11px] font-medium text-ink-muted block">Owner / Staff</span>
                      <select
                        disabled={isLocked}
                        value={leftFuelExpEmpUuid}
                        onChange={(e) => setLeftFuelExpEmpUuid(e.target.value)}
                        className="h-9 w-full rounded-md border border-hairline bg-surface-2 px-2 text-xs text-ink outline-none"
                      >
                        <option value="">Owner (Paid by us)</option>
                        {activeStaff.map((s) => (
                          <option key={`ffe-${s.uuid}`} value={s.uuid}>
                            {s.full_name} ({s.role})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] font-medium text-ink-muted block">Vehicle Name / No. (optional)</span>
                      <Input
                        disabled={isLocked}
                        value={leftVehicle}
                        onChange={(e) => setLeftVehicle(e.target.value)}
                        placeholder="e.g. RJ27 AB 1234 / Splendor"
                        className="h-9 text-xs"
                      />
                    </label>
                  </>
                )}

                {leftMode === "BANK" && bankAccounts && bankAccounts.length > 0 && (
                  <label className="space-y-1">
                    <span className="text-[11px] font-medium text-ink-muted block">Bank Account (POS / Direct)</span>
                    <select
                      disabled={isLocked}
                      value={leftDirectBankUuid || settlementBankUuid || bankAccounts[0]?.uuid || ""}
                      onChange={(e) => selectPosBank(e.target.value)}
                      className="h-9 w-full rounded-md border border-hairline bg-surface-2 px-2 text-xs text-ink outline-none"
                    >
                      {bankAccounts.map((acc) => (
                        <option key={`fbank-${acc.uuid}`} value={acc.uuid}>
                          {acc.bank_name} — {acc.account_name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {leftMode === "UPI" && upiAccounts && upiAccounts.length > 0 && (
                  <label className="space-y-1">
                    <span className="text-[11px] font-medium text-ink-muted block">UPI Account</span>
                    <select
                      disabled={isLocked}
                      value={leftUpiUuid}
                      onChange={(e) => {
                        const uuid = e.target.value;
                        setLeftUpiUuid(uuid);
                        const matched = upiAccounts.find((u) => u.uuid === uuid);
                        setLeftUpiBankUuid(matched?.bank_account_uuid || "");
                      }}
                      className="h-9 w-full rounded-md border border-hairline bg-surface-2 px-2 text-xs text-ink outline-none"
                    >
                      {upiAccounts.map((u) => (
                        <option key={`fupi-${u.uuid}`} value={u.uuid}>
                          {u.name} ({u.provider})
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-ink-muted block">{t("Qty")} (L)</span>
                  <Input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    disabled={
                      isLocked ||
                      leftMode === "INC_CASH" ||
                      leftMode === "EXP_CASH" ||
                      leftMode === "EXP_BANK" ||
                      leftMode === "LEND_CASH"
                    }
                    value={leftQty}
                    placeholder="0.00"
                    onChange={(e) => setLeftQty(e.target.value)}
                    className="h-9 font-mono text-xs"
                  />
                </label>

                <label className="space-y-1 lg:col-span-2 relative">
                  <span className="text-[11px] font-medium text-ink-muted block">
                    {t("Particulars / Accounts")}
                  </span>
                  <Input
                    type="text"
                    disabled={isLocked}
                    value={leftParticulars}
                    placeholder={
                      leftMode === "CREDIT" || leftMode === "LEND_CASH"
                        ? "Type customer name (autocomplete)..."
                        : "Customer / Description..."
                    }
                    onFocus={() => setLeftCustomerSuggestOpen(true)}
                    onBlur={() => setTimeout(() => setLeftCustomerSuggestOpen(false), 150)}
                    onChange={(e) => {
                      setLeftParticulars(e.target.value);
                      setLeftCustomerUuid(null);
                      setLeftCustomerSuggestOpen(true);
                    }}
                    className="h-9 text-xs"
                  />
                  {renderCustomerDropdown()}
                </label>

                <div className="flex items-end gap-2">
                  <label className="space-y-1 flex-1">
                    <span className="text-[11px] font-medium text-ink-muted block">{t("Amount (₹)")}</span>
                    <Input
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      disabled={isLocked}
                      value={leftAmt}
                      placeholder="0.00"
                      onChange={(e) => setLeftAmt(e.target.value)}
                      className="h-9 font-mono text-xs"
                    />
                  </label>
                  <Button
                    size="sm"
                    disabled={isLocked || saveLeftBookEntryMutation.isPending}
                    onClick={() => saveLeftBookEntryMutation.mutate()}
                    className="h-9 shrink-0"
                  >
                    {t("+ Add")}
                  </Button>
                </div>
              </div>
            )}

            {structuredTab === "cash" && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {DENOMINATIONS.map(({ value, key }, idx) => (
                    <label
                      key={`fc-${key}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-hairline bg-surface-2/60 px-2.5 py-1.5"
                    >
                      <span className="font-mono font-bold text-ink">₹{value}</span>
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        disabled={isLocked}
                        data-denom-group="structured"
                        data-denom-idx={idx}
                        value={notes[key] || ""}
                        placeholder="0"
                        onChange={(e) => {
                          const updated = { ...notes, [key]: parseInt(e.target.value) || 0 };
                          setNotes(updated);
                          saveDenominations(updated);
                        }}
                        onKeyDown={onDenomEnter("structured", idx)}
                        className="h-7 w-16 font-mono text-xs text-right"
                      />
                    </label>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2.5 items-end">
                  <label className="space-y-1">
                    <span className="text-[11px] text-ink-muted block">{t("Cash Sent Home:")}</span>
                    <Input
                      type="number"
                      inputMode="numeric"
                      disabled={isLocked}
                      value={cashHome || ""}
                      placeholder="0"
                      onChange={(e) => {
                        const val = parseInt(e.target.value) || 0;
                        setCashHome(val);
                        saveDenominations(notes, val, prevDeposit, ledgerInterest);
                      }}
                      className="h-9 font-mono text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-ink-muted block">{t("Deposited to Bank:")}</span>
                    <Input
                      type="number"
                      inputMode="numeric"
                      disabled={isLocked}
                      value={prevDeposit || ""}
                      placeholder="0"
                      onChange={(e) => {
                        const val = parseInt(e.target.value) || 0;
                        setPrevDeposit(val);
                        saveDenominations(notes, cashHome, val, ledgerInterest);
                      }}
                      className="h-9 font-mono text-xs"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* BELOW REGISTER 2: Shift Profit & Expected Cash Reconciliation Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 tabular-nums no-print">
        <div className="surface-card border-l-4 border-l-[#F97316] p-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="pl-micro-label block">Expected Drawer Cash</span>
            <p className="mt-0.5 font-mono text-lg font-bold text-ink">
              {formatCurrency(expectedCash)}
            </p>
            <span className="text-[11px] text-ink-muted">
              Credit {formatCurrency(pipelineSnapshot?.vouchers?.credit_sales ?? 0)} · Digital{" "}
              {formatCurrency(
                (pipelineSnapshot?.vouchers?.upi_sales ?? 0) +
                (pipelineSnapshot?.vouchers?.card_sales ?? 0)
              )}
            </span>
            <div className="text-base sm:text-lg font-bold text-ink mt-0.5 truncate">
              {formatCurrency(totalCalculatedFuelSales)}
            </div>
            <div className="text-[10px] sm:text-[11px] text-ink-muted truncate">
              {totalLitersLive.toFixed(1)} L (auto-updates tanks)
            </div>
          </div>
          <StatusBadge
            variant={cashVariance < -10 ? "SHORTAGE" : cashVariance > 10 ? "EXCESS" : "MATCHED"}
            label={
              cashVariance < -10
                ? `SHORTAGE ${formatCurrency(cashVariance)}`
                : cashVariance > 10
                  ? `EXCESS +${formatCurrency(cashVariance)}`
                  : "MATCHED"
            }
          />
        </div>

        <div className="surface-card border-l-4 border-l-emerald-600 p-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="pl-micro-label block">{t("Net Profit")} (Est.)</span>
            <p
              className={`mt-0.5 font-mono text-lg font-bold ${(profit?.net_profit ?? 0) >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}
            >
              {formatCurrency(profit?.net_profit ?? 0)}
            </p>
            <div className="text-[11px] text-ink-muted truncate">
              {profit?.margin_source === "UNCONFIGURED" ? (
                <Link to="/dashboard/money?tab=profit" className="text-[#F97316] hover:underline font-semibold">
                  Set ₹/L commission →
                </Link>
              ) : (
                <>
                  Margin {formatCurrency(profit?.fuel_gross_margin ?? 0)} − Exp{" "}
                  {formatCurrency(profit?.total_expenses ?? totalExpensesAmount)}
                </>
              )}
            </div>
          </div>
          <TrendingUp className="h-5 w-5 text-emerald-600 shrink-0" />
        </div>

        {/* BELOW REGISTER 3: Hyper Shift 8 PM Closing & Tank Dip */}
        <div className="surface-card overflow-hidden no-print">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-surface-2/60 border-b border-hairline px-4 py-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="pl-micro-label font-mono text-primary">8 PM HYPER SHIFT CLOSING</span>
              <StatusBadge variant={isLocked ? "LOCKED" : "OPEN"} showDot />
            </div>
            <span className="text-[11px] font-mono text-ink-muted tabular-nums">
              Counted Drawer: <strong className="text-ink">{formatCurrency(totalCashCounted)}</strong>
            </span>
          </div>
          <div className="p-3.5 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-md border border-hairline bg-surface-2 cursor-pointer text-xs text-ink-muted hover:text-ink">
                  <input
                    type="checkbox"
                    checked={rateChanged6am}
                    disabled={isLocked}
                    onChange={(e) => setRateChanged6am(e.target.checked)}
                    className="accent-fuel-amber"
                  />
                  {t("6 AM Rate?")}
                </label>

                {(closingDraft?.tank_dips?.length ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowDips((p) => !p)}
                    className="inline-flex items-center gap-1 px-2.5 h-8 rounded-md border border-hairline bg-surface-2 text-xs text-ink-muted hover:text-ink cursor-pointer"
                  >
                    {showDips ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    {t("Tank Dip")}
                  </button>
                )}

                <button
                  type="button"
                  disabled={isLocked}
                  onClick={handleAutoFillFromShift}
                  className="inline-flex items-center gap-1 px-2.5 h-8 rounded-md border border-fuel-amber/30 bg-fuel-amber/10 text-xs font-semibold text-fuel-amber hover:bg-fuel-amber/20 cursor-pointer disabled:opacity-40"
                >
                  <Sparkles size={12} /> {t("Sync 8 PM Shift Notes")}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-ink-muted">{t("Float:")}</span>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    disabled={isLocked}
                    value={cashToNextDay}
                    onChange={(e) => setCashToNextDay(e.target.value)}
                    className="h-8 w-20 font-mono text-xs"
                  />
                </div>
                <div className="flex-1 min-w-[160px] sm:flex-initial sm:w-44">
                  <BankAccountSelect
                    value={settlementBankUuid}
                    onChange={setSettlementBankUuid}
                    label=""
                    autoSelectDefault
                  />
                </div>
                <div data-tour="register-lock-whatsapp" className="flex items-center gap-2.5 w-full sm:w-auto">
                  {isLocked && isAdmin ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={reopenMutation.isPending}
                      onClick={handleReopenDay}
                      className="h-10 sm:h-8 flex-1 sm:flex-initial border-amber-500/40 text-amber-500 font-semibold"
                    >
                      <Unlock className="h-3.5 w-3.5 mr-1.5" /> {t("Reopen")}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      disabled={isLocked || closeDayMutation.isPending}
                      onClick={handleLockDay}
                      className="h-10 sm:h-8 flex-1 sm:flex-initial font-semibold"
                    >
                      <Lock className="h-3.5 w-3.5 mr-1.5" />
                      {isLocked ? t("Locked") : closeDayMutation.isPending ? t("Saving...") : t("Save & Lock Day")}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    type="button"
                    variant={isLocked ? "default" : "outline"}
                    onClick={handleSendWhatsAppSummary}
                    className={`h-10 sm:h-8 flex-1 sm:flex-initial font-semibold ${isLocked ? "bg-emerald-600 hover:bg-emerald-700 text-white" : ""}`}
                  >
                    <MessageCircle className="h-3.5 w-3.5 mr-1.5" /> {t("WhatsApp")}
                  </Button>
                </div>
              </div>
            </div>

            {/* Inline Optional Tank Dip Check */}
            {showDips && (closingDraft?.tank_dips?.length ?? 0) > 0 && (
              <div className="pt-2 border-t border-hairline grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-2 items-center">
                {closingDraft!.tank_dips.map((td) => {
                  const dipStr = tankDips[td.tank_uuid] ?? "";
                  const dipNum = Number(dipStr);
                  const hasDip = dipStr !== "" && !Number.isNaN(dipNum);
                  const varL = hasDip
                    ? Math.round((dipNum - Number(td.book_stock ?? 0)) * 10) / 10
                    : td.variance_liters;
                  return (
                    <div
                      key={td.tank_uuid}
                      className="flex items-center gap-2 rounded-md border border-hairline bg-surface-2 px-2.5 py-1.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-ink truncate">{td.tank_name}</div>
                        <div className="text-[10px] text-ink-muted font-mono">
                          Book: {Number(td.book_stock ?? 0).toFixed(0)} L
                          {varL != null && (
                            <span
                              className={`ml-1.5 font-bold ${varL < -50 ? "text-rose-500" : "text-emerald-500"
                                }`}
                            >
                              ({varL >= 0 ? "+" : ""}
                              {Number(varL).toFixed(0)} L)
                            </span>
                          )}
                        </div>
                      </div>
                      <Input
                        type="number"
                        disabled={isLocked}
                        placeholder="Dip L"
                        value={dipStr}
                        onChange={(e) => setTankDips((p) => ({ ...p, [td.tank_uuid]: e.target.value }))}
                        className="h-7 w-20 font-mono text-xs"
                      />
                    </div>
                  );
                })}
                {!isLocked && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={saveDipsMutation.isPending}
                    onClick={() => saveDipsMutation.mutate()}
                    className="h-8 w-fit"
                  >
                    {saveDipsMutation.isPending ? t("Saving...") : "Save Dips"}
                  </Button>
                )}
              </div>
            )}

            {/* Per-UPI Account Breakdown (Paytm, PhonePe, GPay, etc.) */}
            <UpiCollectionBreakdown date={date} />
          </div>

          {/* Per-UPI Account Breakdown (Paytm, PhonePe, GPay, etc.) */}
          <UpiCollectionBreakdown date={date} />
        </div>
      </div>

      {/* Mobile 8 PM Closing & Summary Bottom Sheet */}
      <ResponsiveSheet
        open={mobileCloseSheetOpen}
        onOpenChange={setMobileCloseSheetOpen}
        title={isLocked ? "Day Locked — 8 PM Summary" : "8 PM Hyper Shift Closing"}
        description="Review today's fuel sales and cash variance before locking the register."
      >
        <div className="space-y-4 py-1">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="surface-card p-3">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                Fuel Sold
              </span>
              <p className="mt-0.5 font-mono text-base font-bold text-ink tabular-nums">
                {formatCurrency(totalCalculatedFuelSales)}
              </p>
            </div>
            <div className="surface-card p-3">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                Cash Variance
              </span>
              <p
                className={`mt-0.5 font-mono text-base font-bold tabular-nums ${Math.abs(cashVariance) <= 10
                  ? "text-emerald-600 dark:text-emerald-400"
                  : cashVariance < 0
                    ? "text-rose-600 dark:text-rose-400"
                    : "text-amber-600 dark:text-amber-400"
                  }`}
              >
                {cashVariance >= 0 ? "+" : ""}
                {formatCurrency(cashVariance)}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {!isLocked && (
              <Button
                type="button"
                disabled={closeDayMutation.isPending}
                onClick={() => {
                  setMobileCloseSheetOpen(false);
                  handleLockDay();
                }}
                className="w-full min-h-[44px] bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-sm"
              >
                <Lock className="h-4 w-4 mr-2" />
                {closeDayMutation.isPending ? t("Saving...") : t("Save & Lock Day")}
              </Button>
            )}
            {isLocked && isAdmin && (
              <Button
                type="button"
                variant="outline"
                disabled={reopenMutation.isPending}
                onClick={() => {
                  setMobileCloseSheetOpen(false);
                  handleReopenDay();
                }}
                className="w-full min-h-[44px] border-amber-500/40 text-amber-600 dark:text-amber-400 font-bold text-sm"
              >
                <Unlock className="h-4 w-4 mr-2" />
                {reopenMutation.isPending ? t("Reopening...") : t("Reopen Day")}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                handleSendWhatsAppSummary();
                setMobileCloseSheetOpen(false);
              }}
              className="w-full min-h-[44px] border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold text-sm"
            >
              <MessageCircle className="h-4 w-4 mr-2" />
              Send 8 PM Summary on WhatsApp
            </Button>
          </div>
        </div>
      </ResponsiveSheet>

      {canManageSlips && (
        <VoucherDialog
          open={Boolean(editingVoucher)}
          onOpenChange={(o) => !o && setEditingVoucher(null)}
          voucher={editingVoucher ?? undefined}
          onSaved={() => invalidateAll()}
        />
      )}

      <InvoiceImageDialog
        open={Boolean(imageVoucher)}
        onOpenChange={(o) => !o && setImageVoucher(null)}
        imageUrl={invoiceImageUrl(imageVoucher?.image_path)}
        invoiceNumber={imageVoucher?.invoice_number}
      />

      {canManageSlips && (
        <ResponsiveSheet
          open={upiSheetOpen}
          onOpenChange={setUpiSheetOpen}
          title={`UPI & POS / Direct Bank — ${date.split("-").reverse().join("-")}`}
          dialogClassName="max-w-lg bg-surface-1 p-5 shadow-xl"
        >
          <div className="space-y-5 text-sm">
            {/* Simple Direct UPI Entry: Qty + Amount per handle (PhonePe / Paytm) */}
            {(upiAccounts ?? []).length > 0 && (
              <div className="space-y-2 rounded-xl border border-emerald-500/35 bg-emerald-500/5 p-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                  Quick Direct UPI (Qty + Amount)
                </h4>
                <div className="space-y-2">
                  {(upiAccounts ?? []).map((u) => {
                    const draft = directUpiDrafts[u.uuid] ?? { qty: "", amt: "" };
                    return (
                      <div key={`dupi-${u.uuid}`} className="flex items-center gap-2 text-xs">
                        <span className="font-bold text-ink min-w-[100px] truncate">{u.name}</span>
                        <Input
                          type="number"
                          step="0.01"
                          placeholder="Qty (L)"
                          value={draft.qty}
                          onChange={(e) =>
                            setDirectUpiDrafts((prev) => ({
                              ...prev,
                              [u.uuid]: { qty: e.target.value, amt: draft.amt },
                            }))
                          }
                          className="h-9 w-20 text-right font-mono text-xs"
                        />
                        <Input
                          type="number"
                          step="0.01"
                          placeholder="Amount (₹)"
                          value={draft.amt}
                          onChange={(e) =>
                            setDirectUpiDrafts((prev) => ({
                              ...prev,
                              [u.uuid]: { qty: draft.qty, amt: e.target.value },
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && Number(draft.amt) > 0) {
                              e.preventDefault();
                              saveDirectUpiMutation.mutate({
                                upiUuid: u.uuid,
                                qtyStr: draft.qty,
                                amtStr: draft.amt,
                              });
                            }
                          }}
                          className="h-9 flex-1 text-right font-mono text-xs font-bold"
                        />
                        <Button
                          type="button"
                          size="sm"
                          disabled={saveDirectUpiMutation.isPending || !(Number(draft.amt) > 0)}
                          onClick={() =>
                            saveDirectUpiMutation.mutate({
                              upiUuid: u.uuid,
                              qtyStr: draft.qty,
                              amtStr: draft.amt,
                            })
                          }
                          className="h-9 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shrink-0"
                        >
                          Save
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Quick Direct POS / Bank (Qty + Amount) */}
            <div className="space-y-2 rounded-xl border border-blue-500/35 bg-blue-500/5 p-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-blue-800 dark:text-blue-300">
                Quick Direct POS / Bank (Qty + Amount)
              </h4>
              {(bankAccounts ?? []).length === 0 ? (
                <p className="text-xs text-ink-muted">Add a bank account in Money tab first.</p>
              ) : (
                <div className="space-y-2">
                  <select
                    value={leftDirectBankUuid || settlementBankUuid || bankAccounts?.[0]?.uuid || ""}
                    onChange={(e) => selectPosBank(e.target.value)}
                    className="h-9 w-full rounded-md border border-hairline bg-surface-1 px-2 text-xs text-ink font-semibold"
                  >
                    {(bankAccounts ?? []).map((acc) => (
                      <option key={`qbank-${acc.uuid}`} value={acc.uuid}>
                        {acc.bank_name} — {acc.account_name}
                      </option>
                    ))}
                  </select>
                  <p className="text-[10px] text-blue-700/80 dark:text-blue-300/80">
                    Remembered automatically as your default POS bank for this pump.
                  </p>
                  <div className="flex items-center gap-2 text-xs">
                    <Input
                      type="text"
                      placeholder="Label (e.g. POS Machine)"
                      value={directBankDraft.label}
                      onChange={(e) =>
                        setDirectBankDraft((prev) => ({ ...prev, label: e.target.value }))
                      }
                      className="h-9 flex-1 text-xs"
                    />
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="Qty (L)"
                      value={directBankDraft.qty}
                      onChange={(e) =>
                        setDirectBankDraft((prev) => ({ ...prev, qty: e.target.value }))
                      }
                      className="h-9 w-20 text-right font-mono text-xs"
                    />
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="Amount (₹)"
                      value={directBankDraft.amt}
                      onChange={(e) =>
                        setDirectBankDraft((prev) => ({ ...prev, amt: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && Number(directBankDraft.amt) > 0) {
                          e.preventDefault();
                          saveDirectBankMutation.mutate();
                        }
                      }}
                      className="h-9 w-28 text-right font-mono text-xs font-bold"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={saveDirectBankMutation.isPending || !(Number(directBankDraft.amt) > 0)}
                      onClick={() => saveDirectBankMutation.mutate()}
                      className="h-9 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shrink-0"
                    >
                      Save
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Existing UPI vouchers for the day */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                Today&apos;s POS / Direct Bank Entries
              </h4>
              {posBankVouchers.length === 0 ? (
                <p className="text-xs text-ink-muted">No POS / Direct Bank entries for this date.</p>
              ) : (
                <div className="divide-y divide-hairline rounded-lg border border-hairline bg-surface-2/50">
                  {posBankVouchers.map((r) => (
                    <div key={`pbank-${r.uuid}`} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-ink truncate">{r.customer_name}</p>
                        <p className="text-[11px] text-ink-muted font-mono">
                          {r.quantity_liters > 0 ? `${fmtTrim(r.quantity_liters)} L · ` : ""}
                          {r.voucher.remarks || "POS / Direct Bank"}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono font-bold text-ink">{formatCurrency(r.amount)}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setUpiSheetOpen(false);
                            setEditingVoucher(r.voucher);
                          }}
                          className="p-1.5 rounded border border-hairline bg-surface-1 text-ink hover:text-fuel-amber cursor-pointer"
                          title="Edit POS / Direct Bank entry"
                        >
                          <Pencil size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteVoucherMutation.mutate(r.uuid)}
                          className="p-1.5 rounded border border-hairline bg-surface-1 text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                          title="Delete POS / Direct Bank entry"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                Today&apos;s UPI Entries
              </h4>
              {activeVouchers.filter((r) => r.paymentMode === "UPI" || (r.paymentMode === "SPLIT" && Number(r.voucher.upi_amount ?? 0) > 0)).length === 0 ? (
                <p className="text-xs text-ink-muted">No UPI voucher entries for this date.</p>
              ) : (
                <div className="divide-y divide-hairline rounded-lg border border-hairline bg-surface-2/50">
                  {activeVouchers
                    .filter((r) => r.paymentMode === "UPI" || (r.paymentMode === "SPLIT" && Number(r.voucher.upi_amount ?? 0) > 0))
                    .map((r) => (
                      <div key={r.uuid} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-ink truncate">{r.customer_name}</p>
                          <p className="text-[11px] text-ink-muted font-mono">
                            {r.voucher.remarks || r.paymentMode}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-mono font-bold text-ink">
                            {formatCurrency(
                              r.paymentMode === "SPLIT"
                                ? Number(r.voucher.upi_amount ?? 0)
                                : r.amount
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setUpiSheetOpen(false);
                              setEditingVoucher(r.voucher);
                            }}
                            className="p-1.5 rounded border border-hairline bg-surface-1 text-ink hover:text-fuel-amber cursor-pointer"
                            title="Edit UPI entry"
                          >
                            <Pencil size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteVoucherMutation.mutate(r.uuid)}
                            className="p-1.5 rounded border border-hairline bg-surface-1 text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                            title="Delete UPI entry"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>

            {/* Add another UPI entry for this date */}
            <div className="space-y-2 border-t border-hairline pt-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                Add New UPI Entry
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Input
                  placeholder="Description (e.g. PhonePe shift)"
                  value={newUpiEntryDesc}
                  onChange={(e) => setNewUpiEntryDesc(e.target.value)}
                  className="text-xs"
                />
                <Input
                  type="number"
                  step="0.01"
                  placeholder="Amount (₹)"
                  value={newUpiEntryAmt}
                  onChange={(e) => setNewUpiEntryAmt(e.target.value)}
                  className="text-xs font-mono"
                />
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={newUpiEntryAccountUuid}
                  onChange={(e) => setNewUpiEntryAccountUuid(e.target.value)}
                  className="flex-1 h-9 rounded-md border border-hairline bg-surface-2 px-2.5 text-xs text-ink"
                >
                  <option value="">General / Unassigned UPI</option>
                  {(upiAccounts ?? []).map((u) => (
                    <option key={u.uuid} value={u.uuid}>
                      {u.name} ({u.provider})
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  size="sm"
                  disabled={addQuickUpiEntryMutation.isPending || !newUpiEntryAmt}
                  onClick={() => addQuickUpiEntryMutation.mutate()}
                  className="h-9 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shrink-0"
                >
                  <Plus size={14} className="mr-1" /> Add
                </Button>
              </div>
            </div>

            {/* Customer UPI Payments for this date */}
            <div className="space-y-2 border-t border-hairline pt-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                Customer UPI Payments (Jama)
              </h4>
              {upiPaymentsForDate.length > 0 && (
                <div className="divide-y divide-hairline rounded-lg border border-hairline bg-surface-2/50">
                  {upiPaymentsForDate.map((p) => (
                    <div key={`sh-upip-${p.uuid}`} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                      <span className="font-semibold text-ink truncate">{p.customer_name}</span>
                      <span className="font-mono font-bold text-ink shrink-0">{formatCurrency(p.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={newUpiPayCustUuid}
                  onChange={(e) => setNewUpiPayCustUuid(e.target.value)}
                  className="h-9 rounded-md border border-hairline bg-surface-2 px-2.5 text-xs text-ink"
                >
                  <option value="">-- Select Customer --</option>
                  {(upiCustomersData?.items ?? []).map((cust) => (
                    <option key={cust.uuid} value={cust.uuid}>
                      {cust.name}
                    </option>
                  ))}
                </select>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="Amount (₹)"
                  value={newUpiPayAmt}
                  onChange={(e) => setNewUpiPayAmt(e.target.value)}
                  className="text-xs font-mono h-9"
                />
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={newUpiPayHandleUuid}
                  onChange={(e) => setNewUpiPayHandleUuid(e.target.value)}
                  className="flex-1 h-9 rounded-md border border-hairline bg-surface-2 px-2.5 text-xs text-ink"
                >
                  <option value="">General / Unassigned UPI</option>
                  {(upiAccounts ?? []).map((u) => (
                    <option key={u.uuid} value={u.uuid}>
                      {u.name} ({u.provider})
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  size="sm"
                  disabled={addCustomerUpiPaymentMutation.isPending || !newUpiPayCustUuid || !newUpiPayAmt}
                  onClick={() => addCustomerUpiPaymentMutation.mutate()}
                  className="h-9 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold shrink-0"
                >
                  <Plus size={14} className="mr-1" /> Record
                </Button>
              </div>
            </div>

            {/* Add a new UPI QR / Handle */}
            <div className="space-y-2 border-t border-hairline pt-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                Create New UPI Account / Handle
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Input
                  placeholder="Label (e.g. Counter PhonePe)"
                  value={newUpiAccName}
                  onChange={(e) => setNewUpiAccName(e.target.value)}
                  className="text-xs"
                />
                <select
                  value={newUpiAccProvider}
                  onChange={(e) => setNewUpiAccProvider(e.target.value)}
                  className="h-9 rounded-md border border-hairline bg-surface-2 px-2.5 text-xs text-ink"
                >
                  <option value="PHONEPE">PhonePe</option>
                  <option value="PAYTM">Paytm</option>
                  <option value="GPAY">Google Pay</option>
                  <option value="BHIM">BHIM / Other</option>
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Input
                  placeholder="UPI ID (optional)"
                  value={newUpiAccId}
                  onChange={(e) => setNewUpiAccId(e.target.value)}
                  className="text-xs"
                />
                <select
                  value={newUpiAccBankUuid}
                  onChange={(e) => setNewUpiAccBankUuid(e.target.value)}
                  className="h-9 rounded-md border border-hairline bg-surface-2 px-2.5 text-xs text-ink"
                >
                  <option value="">-- Linked Bank --</option>
                  {(bankAccounts ?? []).map((b) => (
                    <option key={b.uuid} value={b.uuid}>
                      {b.account_name} ({b.bank_name})
                    </option>
                  ))}
                </select>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={createUpiAccountMutation.isPending || !newUpiAccName.trim()}
                onClick={() => createUpiAccountMutation.mutate()}
                className="w-full text-xs font-semibold"
              >
                <Plus size={14} className="mr-1" /> Save New UPI Handle
              </Button>
            </div>
          </div>
        </ResponsiveSheet>
      )}

      {/* Fast Multi-Row Expense Entry Sheet */}
      {expenseSheetOpen && (
        <ResponsiveSheet
          open={expenseSheetOpen}
          onOpenChange={setExpenseSheetOpen}
          title={`Fast Expenses (${date})`}
          description="Type all expenses fast — press Enter to jump to Amount, then next row. Save All once."
        >
          <div className="space-y-3">
            <div className="space-y-2 max-h-[55vh] overflow-y-auto pr-0.5">
              {bulkExpRows.map((row, idx) => (
                <div key={row.id} className="flex items-center gap-1.5">
                  <span className="w-5 text-[11px] font-mono text-ink-muted text-right shrink-0">
                    {idx + 1}.
                  </span>
                  <Input
                    ref={(el) => {
                      bulkExpInputRefs.current[`name-${row.id}`] = el;
                    }}
                    placeholder="Expense name (e.g. Tea, Bike fuel)"
                    value={row.name}
                    onChange={(e) =>
                      setBulkExpRows((prev) =>
                        prev.map((r) => (r.id === row.id ? { ...r, name: e.target.value } : r))
                      )
                    }
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                        e.preventDefault();
                        saveBulkExpensesMutation.mutate();
                        return;
                      }
                      if (e.key === "Enter") {
                        e.preventDefault();
                        bulkExpInputRefs.current[`amt-${row.id}`]?.focus();
                      }
                    }}
                    className="h-9 flex-1 min-w-0 text-xs"
                  />
                  <Input
                    ref={(el) => {
                      bulkExpInputRefs.current[`amt-${row.id}`] = el;
                    }}
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    placeholder="₹ Amt"
                    value={row.amount}
                    onChange={(e) =>
                      setBulkExpRows((prev) =>
                        prev.map((r) => (r.id === row.id ? { ...r, amount: e.target.value } : r))
                      )
                    }
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                        e.preventDefault();
                        saveBulkExpensesMutation.mutate();
                        return;
                      }
                      if (e.key === "Enter") {
                        e.preventDefault();
                        const next = bulkExpRows[idx + 1];
                        if (next) {
                          bulkExpInputRefs.current[`name-${next.id}`]?.focus();
                        } else {
                          const newId = bulkExpNextId.current++;
                          setBulkExpRows((prev) => [
                            ...prev,
                            { id: newId, name: "", amount: "", mode: "CASH" },
                          ]);
                          setTimeout(() => bulkExpInputRefs.current[`name-${newId}`]?.focus(), 20);
                        }
                      }
                    }}
                    className="h-9 w-24 font-mono text-xs text-right shrink-0"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setBulkExpRows((prev) =>
                        prev.map((r) =>
                          r.id === row.id
                            ? { ...r, mode: r.mode === "CASH" ? "BANK" : "CASH" }
                            : r
                        )
                      )
                    }
                    className={`h-9 px-2 rounded-md border text-[10px] font-mono font-bold shrink-0 cursor-pointer ${row.mode === "BANK"
                      ? "border-blue-500/40 bg-blue-500/10 text-blue-600 dark:text-blue-400"
                      : "border-hairline bg-surface-2 text-ink-muted"
                      }`}
                    title="Toggle Cash / Bank"
                  >
                    {row.mode}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setBulkExpRows((prev) =>
                        prev.length > 1 ? prev.filter((r) => r.id !== row.id) : makeBlankExpRows(bulkExpNextId.current++, 1)
                      )
                    }
                    className="h-9 w-7 flex items-center justify-center rounded-md text-ink-muted hover:text-rose-500 shrink-0 cursor-pointer"
                    title="Remove row"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-hairline">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const newId = bulkExpNextId.current++;
                  setBulkExpRows((prev) => [...prev, { id: newId, name: "", amount: "", mode: "CASH" }]);
                  setTimeout(() => bulkExpInputRefs.current[`name-${newId}`]?.focus(), 20);
                }}
                className="text-xs font-semibold"
              >
                <Plus size={13} className="mr-1" /> Add Row
              </Button>
              <div className="text-right">
                <p className="text-[11px] text-ink-muted">
                  {filledBulkExpRows.length} item{filledBulkExpRows.length === 1 ? "" : "s"}
                </p>
                <p className="text-sm font-mono font-bold text-[#A33A32]">
                  {formatCurrency(bulkExpTotal)}
                </p>
              </div>
            </div>

            <Button
              type="button"
              disabled={saveBulkExpensesMutation.isPending || filledBulkExpRows.length === 0}
              onClick={() => saveBulkExpensesMutation.mutate()}
              className="w-full h-10 bg-[#A33A32] hover:bg-[#8c2e27] text-white font-semibold"
            >
              <Save size={14} className="mr-1.5" />
              {saveBulkExpensesMutation.isPending
                ? "Saving..."
                : `Save All (${filledBulkExpRows.length})`}
            </Button>
          </div>
        </ResponsiveSheet>
      )}

      {/* Cash Deposited to Bank Sheet */}
      {depositSheetOpen && (
        <ResponsiveSheet
          open={depositSheetOpen}
          onOpenChange={(o) => {
            setDepositSheetOpen(o);
            if (!o) setEditingDepositUuid(null);
          }}
          title={editingDepositUuid ? `Edit Cash Deposit (${depositDateInput || date})` : `Cash Deposit to Bank (${depositDateInput || date})`}
          description="Updates Bank balance, Cash balance, and Register automatically across dates."
        >
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-ink">Deposit Date</span>
              <Input
                type="date"
                value={depositDateInput || date}
                onChange={(e) => setDepositDateInput(e.target.value)}
                className="h-10 font-mono text-sm"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-ink">Bank Account</span>
              <select
                value={depositBankUuid}
                onChange={(e) => setDepositBankUuid(e.target.value)}
                className="w-full h-10 rounded-md border border-hairline bg-surface-2 px-3 text-sm text-ink"
              >
                <option value="">-- Select Bank Account --</option>
                {(bankAccounts ?? []).map((b) => (
                  <option key={b.uuid} value={b.uuid}>
                    {b.account_name} ({b.bank_name})
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-ink">Deposit Amount (₹)</span>
              <Input
                type="number"
                inputMode="decimal"
                step="0.01"
                placeholder="e.g. 50000"
                value={depositAmountInput}
                onChange={(e) => setDepositAmountInput(e.target.value)}
                className="h-10 font-mono text-sm"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-ink">Slip / Ref # (optional)</span>
                <Input
                  placeholder="e.g. DEP-102"
                  value={depositRef}
                  onChange={(e) => setDepositRef(e.target.value)}
                  className="h-9 text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-ink">Remarks (optional)</span>
                <Input
                  placeholder="e.g. Evening bank drop"
                  value={depositRemarks}
                  onChange={(e) => setDepositRemarks(e.target.value)}
                  className="h-9 text-xs"
                />
              </label>
            </div>

            <p className="rounded-lg border border-hairline bg-surface-2/60 p-2.5 text-[11px] text-ink-muted">
              This deposit automatically appears on the Register Book under{" "}
              <strong>Cash Deposits (Cash &amp; Bank)</strong> and updates your Cash &amp; Bank balance.
            </p>

            <div className="flex gap-2">
              {editingDepositUuid && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={deleteDepositMutation.isPending}
                  onClick={() => {
                    if (!window.confirm("Delete this cash deposit and reverse bank/cash balances?")) return;
                    deleteDepositMutation.mutate(editingDepositUuid);
                  }}
                  className="h-10 border-red-300 text-red-700 hover:bg-red-50 font-semibold"
                >
                  <Trash2 size={14} className="mr-1" /> Delete
                </Button>
              )}
              <Button
                type="button"
                disabled={
                  recordBankDepositMutation.isPending ||
                  !depositBankUuid ||
                  !(Number(depositAmountInput) > 0)
                }
                onClick={() => recordBankDepositMutation.mutate()}
                className="flex-1 h-10 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
              >
                <Save size={14} className="mr-1.5" />
                {recordBankDepositMutation.isPending
                  ? "Saving..."
                  : editingDepositUuid
                    ? "Save Deposit Changes"
                    : "Record Bank Deposit"}
              </Button>
            </div>
          </div>
        </ResponsiveSheet>
      )}

      {cashBreakdownOpen && (
        <ResponsiveSheet
          open={cashBreakdownOpen}
          onOpenChange={(o) => {
            if (!o) setCashBreakdownOpen(false);
          }}
          title={`Cash Available Breakdown — ${date.split("-").reverse().join("-")}`}
          dialogClassName="max-w-md bg-surface-1 p-5 shadow-xl"
        >
          <div className="space-y-3 text-xs">
            {cashBreakdownLoading || !cashBreakdown ? (
              <p className="py-6 text-center text-ink-muted">Loading breakdown...</p>
            ) : (
              <>
                <div className="divide-y divide-hairline rounded-xl border border-hairline bg-surface-2 px-3">
                  {[
                    ["Previous day cash", cashBreakdown.prev_cash_available, ""],
                    ["Cash vouchers", cashBreakdown.cash_vouchers, "+"],
                    ["Split vouchers (cash part)", cashBreakdown.split_cash, "+"],
                    ["Cash Jama (customer payments)", cashBreakdown.cash_payments, "+"],
                    ["Split Jama (cash part)", cashBreakdown.split_cash_payments, "+"],
                    ["Cash income (incl. interest)", cashBreakdown.cash_income, "+"],
                    ["Bank withdrawals to cash", cashBreakdown.cash_withdrawals, "+"],
                    ["Cash expenses", cashBreakdown.cash_expenses, "−"],
                    ["Cash deposited to bank", cashBreakdown.cash_deposits_to_bank, "−"],
                    ["Manual Cash Adjustment (net)", cashBreakdown.cash_adjustment, cashBreakdown.cash_adjustment >= 0 ? "+" : "−"],
                  ].map(([label, val, sign]) => {
                    const num = Number(val);
                    if (label !== "Previous day cash" && label !== "Manual Cash Adjustment (net)" && num === 0) return null;
                    return (
                      <div key={String(label)} className="flex items-center justify-between py-2">
                        <span className="text-ink-muted">{label}</span>
                        <span
                          className={`font-mono font-semibold tabular-nums ${sign === "−" ? "text-rose-700" : sign === "+" ? "text-emerald-700" : "text-ink"
                            }`}
                        >
                          {sign && num !== 0 ? `${sign} ` : ""}₹{Math.abs(num).toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                        </span>
                      </div>
                    );
                  })}
                  <div className="flex items-center justify-between py-2.5 text-sm font-bold text-ink">
                    <span>Total Cash Available</span>
                    <span className="font-mono tabular-nums">
                      ₹{cashBreakdown.total_cash_available.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>

                {cashBreakdown.changed_after_adjustment.length > 0 && (
                  <div className="rounded-xl border border-amber-400/60 bg-amber-50 p-3 space-y-1.5 text-amber-950">
                    <p className="font-bold">
                      Entries added after your last Cash Adjustment (this is why it moved):
                    </p>
                    <div className="space-y-1 max-h-40 overflow-y-auto">
                      {cashBreakdown.changed_after_adjustment.map((item, idx) => (
                        <div key={idx} className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate">
                            <strong>{item.date}</strong> · {item.label}
                          </span>
                          <span className="font-mono font-bold shrink-0">
                            {item.effect}₹{item.amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {cashBreakdown.last_adjustment && (
                  <p className="text-[11px] text-ink-muted">
                    Last adjustment: <strong>{cashBreakdown.last_adjustment.description}</strong> (
                    {cashBreakdown.last_adjustment.delta >= 0 ? "+" : "−"}₹
                    {Math.abs(cashBreakdown.last_adjustment.delta).toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                    )
                  </p>
                )}

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setCashBreakdownOpen(false);
                      adjustCashMutation.reset();
                      setEditCashAmount(String(cashAvailableForRegister));
                      setEditCashReason("");
                      setEditCashOpen(true);
                    }}
                    className="flex-1 h-9 rounded-lg bg-[#C2410C] hover:bg-[#9A3412] text-white font-bold cursor-pointer"
                  >
                    Edit / Re-sync Cash
                  </button>
                  <button
                    type="button"
                    onClick={() => setCashBreakdownOpen(false)}
                    className="h-9 px-4 rounded-lg border border-hairline bg-surface-2 font-semibold cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </>
            )}
          </div>
        </ResponsiveSheet>
      )}

      {editCashOpen && (
        <ResponsiveSheet
          open={editCashOpen}
          onOpenChange={(o) => {
            if (!o) setEditCashOpen(false);
          }}
          title={`Edit Cash Balance — ${date.split("-").reverse().join("-")}`}
          dialogClassName="max-w-sm bg-surface-1 p-5 shadow-xl"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (adjustCashMutation.isPending || editCashAmount === "" || Number(editCashAmount) < 0) return;
              adjustCashMutation.mutate();
            }}
            className="space-y-3 text-sm"
          >
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-ink">
                Cash Balance as of {date.split("-").reverse().join("-")} (₹)
              </span>
              <Input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                required
                value={editCashAmount}
                onChange={(e) => setEditCashAmount(e.target.value)}
                className="h-10 font-mono text-base font-bold"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-ink">Reason (optional)</span>
              <Input
                placeholder="e.g. Opening cash correction"
                value={editCashReason}
                onChange={(e) => setEditCashReason(e.target.value)}
                className="h-9 text-xs"
              />
            </label>
            <p className="rounded-lg border border-hairline bg-surface-2/60 p-2.5 text-[11px] text-ink-muted">
              Saves an audited Cash Adjustment on this date — automatically updates later days and Cash &amp; Bank.
            </p>
            {adjustCashMutation.isError && (
              <p className="rounded-lg border border-red-300 bg-red-50 px-2.5 py-2 text-xs font-medium text-red-700">
                {(adjustCashMutation.error as any)?.response?.data?.detail ||
                  (adjustCashMutation.error as any)?.message ||
                  "Could not update cash balance."}
              </p>
            )}
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditCashOpen(false)}
                className="flex-1 h-10"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={adjustCashMutation.isPending || editCashAmount === "" || Number(editCashAmount) < 0}
                className="flex-1 h-10 bg-amber-600 hover:bg-amber-700 text-white font-semibold"
              >
                {adjustCashMutation.isPending ? "Saving..." : "Save Balance"}
              </Button>
            </div>
          </form>
        </ResponsiveSheet>
      )}
    </div>
  );
}
