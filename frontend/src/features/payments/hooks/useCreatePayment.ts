import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import paymentService from "../services/paymentService";
import type { CreatePaymentRequest } from "../types/payment";

export function useCreatePayment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: CreatePaymentRequest) => paymentService.createPayment(data),

    onSuccess: () => {
      // A payment changes both the payment list and the
      // customer's outstanding balance.
      queryClient.invalidateQueries({
        queryKey: ["payments"],
      });
      queryClient.invalidateQueries({
        queryKey: ["customers"],
      });
      queryClient.invalidateQueries({
        queryKey: ["customer"],
      });
      queryClient.invalidateQueries({
        queryKey: ["vouchers"],
      });
      queryClient.invalidateQueries({
        queryKey: ["ledger"],
      });
      queryClient.invalidateQueries({
        queryKey: ["vehicles"],
      });
      queryClient.invalidateQueries({
        queryKey: ["vehicle"],
      });

      queryClient.invalidateQueries({
        queryKey: ["customer-risk-scores"],
      });
      queryClient.invalidateQueries({
        queryKey: ["dashboard"],
      });
      queryClient.invalidateQueries({
        queryKey: ["registerPayments"],
      });
      queryClient.invalidateQueries({
        queryKey: ["upi-collection-summary"],
      });
      queryClient.invalidateQueries({
        queryKey: ["pipeline"],
      });

      toast.success("Payment recorded.");
    },

    onError: (err: any) => {
      const detail = err?.response?.data?.detail;
      const msg = Array.isArray(detail)
        ? detail.map((d: any) => d?.msg || JSON.stringify(d)).join("; ")
        : detail || err?.message || "Unable to record payment.";
      toast.error(msg);
    },
  });
}
