import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Command, Search, ArrowRight, Sun, Maximize2, Zap, BookOpen, Landmark } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { usePreferences } from "@/lib/preferences";
import { useLanguage } from "@/i18n/LanguageContext";
import api from "@/api/client";
import { formatCurrency } from "@/lib/utils";

const QUICK_NAV = [
  { label: "PumpLedgerAI Home", path: "/dashboard" },
  { label: "Today's Closing (5-Step)", path: "/dashboard/day-closing" },
  { label: "Daily Register (Sales & DSR)", path: "/dashboard/register" },
  { label: "Slips & Camera Scan", path: "/dashboard/slips" },
  { label: "Quick Manual Slip", path: "/dashboard/slips?tab=quick" },
  { label: "Stored Slips & Invoices", path: "/dashboard/slips?tab=list" },
  { label: "Credit Customers (Udhaar)", path: "/dashboard/customers" },
  { label: "Vehicles", path: "/dashboard/customers?tab=vehicles" },
  { label: "Payments Received (Paisa Mila)", path: "/dashboard/customers?tab=payments" },
  { label: "Tank & Tanker (Inventory)", path: "/dashboard/inventory" },
  { label: "Money: Cash & Bank Balances", path: "/dashboard/money" },
  { label: "Money: Commission & Profit", path: "/dashboard/money?tab=profit" },
  { label: "Reports & CA", path: "/dashboard/money?tab=reports" },
  { label: "Settings & Staff", path: "/dashboard/settings" },
];

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CommandPalette({ open, onOpenChange }: Props) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const { sunlightMode, setSunlightMode, focusMode, setFocusMode } = usePreferences();
  const { t } = useLanguage();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const { data: customers = [] } = useQuery({
    queryKey: ["cmd-k-customers", query],
    queryFn: async () => {
      const res = await api.get("/v1/customers/search/autocomplete", {
        params: { q: query.trim(), limit: 5 },
      });
      return res.data as Array<{ uuid: string; name: string; outstanding_balance: number }>;
    },
    enabled: open && query.trim().length >= 2,
  });

  const filteredNav = QUICK_NAV.filter((n) =>
    n.label.toLowerCase().includes(query.trim().toLowerCase())
  );

  const go = (path: string) => {
    onOpenChange(false);
    navigate(path);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="w-[min(92vw,620px)] sm:max-w-2xl p-0 overflow-hidden gap-0"
      >
        <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
          <Search size={16} className="text-muted-foreground shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to page, search customer, or run action... (Cmd+K)"
            className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          <kbd className="hidden sm:inline-flex items-center gap-0.5 rounded border border-border px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground">
            <Command size={10} />K
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-3 text-xs">
          {/* Quick Actions */}
          <div>
            <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Quick Actions
            </div>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => go("/dashboard/slips")}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-muted text-left cursor-pointer"
              >
                <Zap size={14} className="text-fuel-amber" /> Scan / Add Slip
              </button>
              <button
                type="button"
                onClick={() => go("/dashboard/register")}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-muted text-left cursor-pointer"
              >
                <BookOpen size={14} className="text-[#C2410C]" /> Open Daily Register
              </button>
              <button
                type="button"
                onClick={() => go("/dashboard/money")}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-muted text-left cursor-pointer"
              >
                <Landmark size={14} className="text-emerald-500" /> Cash, Bank &amp; Profit
              </button>
              <button
                type="button"
                onClick={() => {
                  setSunlightMode(!sunlightMode);
                  onOpenChange(false);
                }}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-muted text-left cursor-pointer"
              >
                <Sun size={14} className="text-amber-500" />
                {sunlightMode ? "Disable Dhoop Mode" : "Enable Dhoop Mode"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setFocusMode(!focusMode);
                  onOpenChange(false);
                }}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-muted text-left cursor-pointer col-span-2"
              >
                <Maximize2 size={14} className="text-blue-400" />
                {focusMode ? "Exit Focus Fullscreen" : "Enter Focus Fullscreen"}
              </button>
            </div>
          </div>

          {/* Matching Customers */}
          {customers.length > 0 && (
            <div>
              <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Customers (Live Due)
              </div>
              {customers.map((c) => (
                <button
                  key={c.uuid}
                  type="button"
                  onClick={() => go(`/dashboard/customers/${c.uuid}/ledger`)}
                  className="w-full flex items-center justify-between rounded-lg px-2.5 py-2 hover:bg-muted text-left cursor-pointer"
                >
                  <span className="font-medium">{c.name}</span>
                  <span className="font-mono font-bold text-fuel-amber">
                    {formatCurrency(c.outstanding_balance)}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Pages */}
          <div>
            <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Screens
            </div>
            {filteredNav.map((n) => (
              <button
                key={n.path}
                type="button"
                onClick={() => go(n.path)}
                className="w-full flex items-center justify-between rounded-lg px-2.5 py-1.5 hover:bg-muted text-left cursor-pointer"
              >
                <span>{t(n.label)}</span>
                <ArrowRight size={12} className="text-muted-foreground" />
              </button>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
