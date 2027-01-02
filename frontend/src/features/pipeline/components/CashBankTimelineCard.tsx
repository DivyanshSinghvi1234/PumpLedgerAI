import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, CalendarDays, Clock, CreditCard, Trash2 } from "lucide-react";
import { toast } from "sonner";
import incomeService from "@/features/income/services/incomeService";
import type { IncomeKind } from "@/features/income/types/income";
import type { PaymentMode } from "@/features/payments/types/payment";
import { extractApiError } from "@/api/client";
import { pipelineService, type TimelineEvent } from "../services/pipelineService";
import { Card, CardContent, CardHeader, CardTitle } from "../../../components/ui/card";

interface Props {
  targetDate: string;
}

export function CashBankTimelineCard({ targetDate }: Props) {
  const queryClient = useQueryClient();
  const [movingUuid, setMovingUuid] = useState<string | null>(null);
  const [moveDate, setMoveDate] = useState(targetDate);

  const { data, isLoading } = useQuery({
    queryKey: ["daily-timeline", targetDate],
    queryFn: () => pipelineService.getTimeline(targetDate),
  });

  const invalidateMoney = () => {
    queryClient.invalidateQueries({ queryKey: ["daily-timeline"] });
    queryClient.invalidateQueries({ queryKey: ["incomes"] });
    queryClient.invalidateQueries({ queryKey: ["bank-accounts-summary"] });
    queryClient.invalidateQueries({ queryKey: ["registerPayments"] });
    queryClient.invalidateQueries({ queryKey: ["daily-snapshot"] });
    queryClient.invalidateQueries({ queryKey: ["cash-breakdown"] });
  };

  const deleteIncMutation = useMutation({
    mutationFn: (uuid: string) => incomeService.deleteIncome(uuid),
    onSuccess: () => {
      toast.success("Entry removed");
      invalidateMoney();
    },
    onError: (err) => toast.error(extractApiError(err, "Could not delete entry")),
  });

  const moveIncMutation = useMutation({
    mutationFn: ({ ev, newDate }: { ev: TimelineEvent; newDate: string }) =>
      incomeService.updateIncome(ev.uuid, {
        kind: (ev.category as IncomeKind) || (ev.direction === "OUT" ? "EXPENSE" : "INCOME"),
        income_date: newDate,
        description: ev.subtitle || ev.title,
        amount: ev.amount,
        category: ev.title,
        payment_mode: (ev.mode as PaymentMode) || "CASH",
      }),
    onSuccess: (_res, vars) => {
      toast.success(`Moved entry to ${vars.newDate}`);
      setMovingUuid(null);
      invalidateMoney();
    },
    onError: (err) => toast.error(extractApiError(err, "Could not move entry date")),
  });

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-indigo-500" />
            Live Cash & Bank Flow Timeline
          </span>
          {data && (
            <span className="text-xs font-normal text-slate-500">
              {data.count} event(s) on {data.date}
            </span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="space-y-2">
            <div className="h-9 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
            <div className="h-9 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
          </div>
        ) : !data || data.events.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No cash or bank movements recorded for {targetDate}.
          </p>
        ) : (
          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {data.events.map((ev) => {
              const isIncomeRow = ev.id.startsWith("INC-");
              const isMoving = movingUuid === ev.uuid;
              return (
                <div key={ev.id} className="py-2 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {ev.direction === "IN" ? (
                        <ArrowDownLeft className="h-4 w-4 text-emerald-500 shrink-0" />
                      ) : ev.direction === "OUT" ? (
                        <ArrowUpRight className="h-4 w-4 text-rose-500 shrink-0" />
                      ) : (
                        <CreditCard className="h-4 w-4 text-amber-500 shrink-0" />
                      )}
                      <div className="truncate">
                        <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {ev.title}
                          <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                            {ev.mode}
                          </span>
                        </div>
                        {ev.subtitle && (
                          <div className="text-slate-500 truncate">{ev.subtitle}</div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div
                        className={`font-semibold tabular-nums ${
                          ev.direction === "IN"
                            ? "text-emerald-600 dark:text-emerald-400"
                            : ev.direction === "OUT"
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-amber-600 dark:text-amber-400"
                        }`}
                      >
                        {ev.direction === "OUT" ? "−" : "+"}₹
                        {ev.amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </div>
                      {isIncomeRow && !ev.bank_account_id && (
                        <button
                          type="button"
                          onClick={() => {
                            setMovingUuid(isMoving ? null : ev.uuid);
                            setMoveDate(data.date);
                          }}
                          className="p-1 rounded hover:bg-slate-100 text-slate-500 hover:text-slate-900 cursor-pointer"
                          title="Change date"
                        >
                          <CalendarDays className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {isIncomeRow && (
                        <button
                          type="button"
                          disabled={deleteIncMutation.isPending}
                          onClick={() => {
                            if (window.confirm(`Delete "${ev.subtitle || ev.title}" (₹${ev.amount})?`)) {
                              deleteIncMutation.mutate(ev.uuid);
                            }
                          }}
                          className="p-1 rounded hover:bg-rose-50 text-slate-400 hover:text-rose-700 cursor-pointer disabled:opacity-40"
                          title="Delete entry"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  {isMoving && (
                    <div className="flex items-center justify-end gap-1.5 pl-6">
                      <input
                        type="date"
                        value={moveDate}
                        onChange={(e) => setMoveDate(e.target.value)}
                        className="h-7 rounded border border-slate-300 px-2 text-xs"
                      />
                      <button
                        type="button"
                        disabled={!moveDate || moveDate === data.date || moveIncMutation.isPending}
                        onClick={() => moveIncMutation.mutate({ ev, newDate: moveDate })}
                        className="h-7 px-2.5 rounded bg-[#C2410C] text-white font-semibold cursor-pointer disabled:opacity-40"
                      >
                        Move
                      </button>
                      <button
                        type="button"
                        onClick={() => setMovingUuid(null)}
                        className="h-7 px-2 rounded border border-slate-300 text-slate-600 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
