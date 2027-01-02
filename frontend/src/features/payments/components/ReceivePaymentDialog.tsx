import { useEffect, useState } from "react";
import { toast } from "sonner";

import { ResponsiveSheet } from "@/components/common/ResponsiveSheet";

import PaymentForm from "./PaymentForm";

import { useCreatePayment } from "../hooks/useCreatePayment";
import { useDeletePayment } from "../hooks/useDeletePayment";

import type { CreatePaymentRequest, Payment, PaymentMode } from "../types/payment";

interface CustomerOption {
  label: string;
  value: string;
}

interface Props {
  open: boolean;
  onOpenChange(open: boolean): void;
  customerOptions: CustomerOption[];
  editPayment?: Payment;
  defaultValues?: {
    customer_uuid?: string;
    customer_name?: string;
    amount?: number;
    payment_mode?: PaymentMode;
    payment_date?: string;
    reference_number?: string;
    remarks?: string;
    vehicle_uuid?: string;
    vehicle_number?: string;
  };
}

export default function ReceivePaymentDialog({
  open,
  onOpenChange,
  customerOptions,
  editPayment,
  defaultValues,
}: Props) {
  const createMutation = useCreatePayment();
  const deleteMutation = useDeletePayment();
  const [replacing, setReplacing] = useState(false);

  const formDefaults = editPayment
    ? {
        customer_uuid: editPayment.customer_uuid,
        customer_name: editPayment.customer_name,
        amount: Number(editPayment.amount),
        payment_mode: editPayment.payment_mode,
        payment_date: editPayment.payment_date,
        reference_number: editPayment.reference_number ?? "",
        remarks: editPayment.remarks ?? "",
      }
    : defaultValues;

  async function handleSubmit(data: CreatePaymentRequest) {
    if (editPayment) {
      setReplacing(true);
      try {
        await deleteMutation.mutateAsync(editPayment.uuid);
      } catch (err: any) {
        setReplacing(false);
        toast.error(
          err?.response?.data?.detail ||
            err?.message ||
            "Could not remove old payment (check if that day is locked)."
        );
        return;
      }
      try {
        await createMutation.mutateAsync(data);
      } catch (err: any) {
        toast.error(
          `Old payment was removed, but saving the updated payment failed: ${
            err?.response?.data?.detail || err?.message || "unknown error"
          }. Please re-enter it.`
        );
        throw err;
      } finally {
        setReplacing(false);
      }
      return;
    }

    await createMutation.mutateAsync(data);
  }

  useEffect(() => {
    if (!open) {
      createMutation.reset();
    }
  }, [open]);

  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title={
        editPayment
          ? `Edit Payment — ${editPayment.customer_name}`
          : defaultValues?.customer_name
            ? `Receive Payment — ${defaultValues.customer_name}`
            : "Receive Payment"
      }
      dialogClassName="max-w-3xl bg-card p-6 shadow-xl"
    >
      <PaymentForm
        key={`${editPayment?.uuid || defaultValues?.customer_uuid || "blank"}-${open ? "open" : "closed"}`}
        loading={createMutation.isPending || deleteMutation.isPending || replacing}
        customerOptions={customerOptions}
        defaultValues={formDefaults}
        onCancel={() => onOpenChange(false)}
        onSubmit={handleSubmit}
        onSaved={() => onOpenChange(false)}
      />
    </ResponsiveSheet>
  );
}
