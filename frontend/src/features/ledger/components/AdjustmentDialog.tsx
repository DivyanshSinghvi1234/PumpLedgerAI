import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";

import AdjustmentForm from "./AdjustmentForm";

import { useCreateAdjustment } from "../hooks/useCreateAdjustment";
import ledgerService from "../services/ledgerService";
import { extractApiError } from "@/api/client";

import type { AdjustmentType, CreateAdjustmentRequest, LedgerEntry } from "../types/ledger";

interface Props {
  open: boolean;
  customerUuid: string;
  editEntry?: LedgerEntry | null;
  onOpenChange(open: boolean): void;
}

export default function AdjustmentDialog({
  open,
  customerUuid,
  editEntry,
  onOpenChange,
}: Props) {
  const queryClient = useQueryClient();
  const createMutation = useCreateAdjustment(customerUuid);
  const [updating, setUpdating] = useState(false);

  async function handleSubmit(data: CreateAdjustmentRequest) {
    if (editEntry) {
      setUpdating(true);
      try {
        await ledgerService.updateAdjustment(customerUuid, editEntry.uuid, data);
        toast.success("Adjustment updated");
        queryClient.invalidateQueries({ queryKey: ["customerLedger", customerUuid] });
        queryClient.invalidateQueries({ queryKey: ["customers"] });
        queryClient.invalidateQueries({ queryKey: ["registerLedgerAdjustments"] });
        onOpenChange(false);
      } catch (err) {
        toast.error(extractApiError(err, "Could not update adjustment"));
      } finally {
        setUpdating(false);
      }
      return;
    }

    await createMutation.mutateAsync(data);
    queryClient.invalidateQueries({ queryKey: ["registerLedgerAdjustments"] });
    onOpenChange(false);
  }

  useEffect(() => {
    if (!open) {
      createMutation.reset();
    }
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl bg-card p-6 shadow-xl">
        <DialogTitle className="mb-6 text-xl font-semibold">
          {editEntry ? "Edit Item / Adjustment" : "Add Item / Adjustment"}
        </DialogTitle>

        <AdjustmentForm
          key={`${editEntry?.uuid ?? "new"}-${open ? "open" : "closed"}`}
          defaultValues={
            editEntry
              ? {
                  entry_type: editEntry.entry_type as AdjustmentType,
                  amount: Math.abs(Number(editEntry.amount)),
                  entry_date: editEntry.entry_date,
                  remarks: editEntry.remarks ?? "",
                }
              : undefined
          }
          loading={createMutation.isPending || updating}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit}
        />
      </DialogContent>
    </Dialog>
  );
}
