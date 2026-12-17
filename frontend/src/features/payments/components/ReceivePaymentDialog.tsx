import { useEffect } from "react";

import { ResponsiveSheet } from "@/components/common/ResponsiveSheet";

import PaymentForm from "./PaymentForm";

import { useCreatePayment } from "../hooks/useCreatePayment";

import type { CreatePaymentRequest, PaymentMode } from "../types/payment";

interface CustomerOption {
  label: string;
  value: string;
}

interface Props {
  open: boolean;
  onOpenChange(open: boolean): void;
  customerOptions: CustomerOption[];
  defaultValues?: {
    customer_uuid?: string;
    customer_name?: string;
    amount?: number;
    payment_mode?: PaymentMode;
    vehicle_uuid?: string;
    vehicle_number?: string;
  };
}

export default function ReceivePaymentDialog({
  open,
  onOpenChange,
  customerOptions,
  defaultValues,
}: Props) {
  const createMutation = useCreatePayment();

  async function handleSubmit(
    data: CreatePaymentRequest
  ) {
    await createMutation.mutateAsync(data);

    onOpenChange(false);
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
      title={defaultValues?.customer_name ? `Receive Payment — ${defaultValues.customer_name}` : "Receive Payment"}
      dialogClassName="max-w-3xl bg-card p-6 shadow-xl"
    >
      <PaymentForm
        key={`${defaultValues?.customer_uuid || "blank"}-${open ? "open" : "closed"}`}
        loading={createMutation.isPending}
        customerOptions={customerOptions}
        defaultValues={defaultValues}
        onCancel={() =>
          onOpenChange(false)
        }
        onSubmit={handleSubmit}
      />
    </ResponsiveSheet>
  );
}
