import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { useCreateVoucher } from "../../vouchers/hooks/useCreateVoucher";
import { uploadErrorMessage } from "../../upload/services/uploadService";
import InvoiceImageDialog from "../../vouchers/components/InvoiceImageDialog";
import SlipEntryForm, {
  type SlipFormSubmission,
} from "../../vouchers/components/SlipEntryForm";
import { ConfirmSheet } from "@/components/common";

type Props = {
  data: any;
  onSaved?: () => void;
};

export default function OCRReviewForm({ data, onSaved }: Props) {
  const navigate = useNavigate();
  const createMutation = useCreateVoucher();

  const [error, setError] = useState("");
  const [showImage, setShowImage] = useState(false);
  const [dialogImageUrl, setDialogImageUrl] = useState<string | null>(null);
  const [dialogInvoiceNo, setDialogInvoiceNo] = useState("");
  const [pending, setPending] = useState<{
    payload: SlipFormSubmission;
    isMismatch: boolean;
    itemsTotal: number;
  } | null>(null);

  async function handleConfirmSave() {
    if (!pending) return;
    const { upi_account_uuid: _unused, ...createPayload } = pending.payload;
    setPending(null);
    try {
      setError("");
      await createMutation.mutateAsync(createPayload as any);
      if (onSaved) {
        onSaved();
      } else {
        navigate("/dashboard/vouchers");
      }
    } catch (err) {
      console.error(err);
      setError(uploadErrorMessage(err));
    }
  }

  return (
    <>
      <SlipEntryForm
        mode="ocr"
        ocrContext={{
          ocr: data?.ocr ?? {},
          validation: data?.validation ?? { warnings: [], errors: [] },
          onOpenImage: (url, invNo) => {
            setDialogImageUrl(url);
            setDialogInvoiceNo(invNo);
            setShowImage(true);
          },
        }}
        isSubmitting={createMutation.isPending}
        externalError={error}
        onSubmitSlip={(payload, meta) =>
          setPending({ payload, isMismatch: meta.isMismatch, itemsTotal: meta.itemsTotal })
        }
      />

      <InvoiceImageDialog
        open={showImage}
        onOpenChange={setShowImage}
        imageUrl={dialogImageUrl}
        invoiceNumber={dialogInvoiceNo}
      />

      <ConfirmSheet
        open={Boolean(pending)}
        onOpenChange={(o) => !o && setPending(null)}
        title="Save slip?"
        description={
          pending
            ? `${pending.payload.customer_name || "Customer"} · ${pending.payload.payment_mode} · ₹${pending.payload.total_amount.toLocaleString("en-IN")}`
            : ""
        }
        consequenceNote={
          pending?.isMismatch
            ? `⚠ Slip ₹${pending.payload.total_amount.toLocaleString("en-IN")} aur Litres × Rate ₹${pending.itemsTotal.toLocaleString("en-IN")} alag hain.`
            : "Save karne ke baad galat hone par Slip list se delete ya reverse kar sakte hain."
        }
        tone={pending?.isMismatch ? "warning" : "good"}
        confirmLabel="Save Slip"
        loading={createMutation.isPending}
        onConfirm={handleConfirmSave}
      />
    </>
  );
}
