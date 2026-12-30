import { useEffect, useState } from "react";
import { ExternalLink, Image as ImageIcon } from "lucide-react";

import { ResponsiveSheet } from "@/components/common/ResponsiveSheet";

import VoucherForm from "./VoucherForm";
import { invoiceImageUrl } from "../utils/invoiceImage";

import { useCreateVoucher } from "../hooks/useCreateVoucher";
import { useUpdateVoucher } from "../hooks/useUpdateVoucher";

import type {
  CreateVoucherRequest,
  Voucher,
} from "@/types/voucher";

interface Props {
  open: boolean;
  onOpenChange(open: boolean): void;
  voucher?: Voucher;
  onSaved?(): void;
}

function formatLeftLabel(name?: string | null, leftDate?: string | null): string | null {
  if (!name) return null;
  if (!leftDate) return name;
  const parts = leftDate.split("-");
  const formatted = parts.length === 3 ? `${parts[2]}-${parts[1]}-${parts[0]}` : leftDate;
  return `${name} (Left on ${formatted})`;
}

export default function VoucherDialog({
  open,
  onOpenChange,
  voucher,
  onSaved,
}: Props) {
  const createMutation = useCreateVoucher();
  const updateMutation = useUpdateVoucher();
  const [imgError, setImgError] = useState(false);

  const loading =
    createMutation.isPending ||
    updateMutation.isPending;

  const isEditing = Boolean(voucher && voucher.uuid);
  const imageUrl = invoiceImageUrl(voucher?.image_path);

  async function handleSubmit(
    data: CreateVoucherRequest,
    editReason?: string
  ) {
    try {
      if (isEditing && voucher) {
        const { override_credit_limit: _omit, image_path: _img, ...updatePayload } = data;
        await updateMutation.mutateAsync({
          uuid: voucher.uuid,
          data: updatePayload,
          editReason,
        });
      } else {
        await createMutation.mutateAsync(data);
      }

      onSaved?.();
      // Only close on success — a failed save (e.g. duplicate invoice)
      // keeps the dialog open; the hook shows the reason as a toast.
      onOpenChange(false);
    } catch {
      // Error already surfaced by the mutation's onError toast.
    }
  }

  useEffect(() => {
    if (!open) {
      createMutation.reset();
      updateMutation.reset();
      setImgError(false);
    }
  }, [open]);

  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title={isEditing ? "Edit Slip / Voucher" : "New Voucher"}
      dialogClassName="max-w-5xl bg-card p-6 shadow-xl"
    >
      <div className={imageUrl ? "grid grid-cols-1 lg:grid-cols-5 gap-6" : ""}>
        {imageUrl && (
          <div className="lg:col-span-2 flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <ImageIcon size={14} /> Slip Image
              </span>
              <a
                href={imageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-primary hover:underline"
              >
                Open full <ExternalLink size={12} />
              </a>
            </div>
            {imgError ? (
              <div className="rounded-xl border border-hairline bg-surface-2 p-6 text-center text-xs text-ink-muted">
                Unable to load slip image preview.
              </div>
            ) : (
              <div className="max-h-[320px] lg:max-h-[65vh] overflow-auto rounded-xl border border-hairline bg-canvas p-2 flex items-center justify-center">
                <img
                  src={imageUrl}
                  alt={`Slip ${voucher?.invoice_number ?? ""}`}
                  onError={() => setImgError(true)}
                  className="max-w-full h-auto object-contain rounded-lg"
                />
              </div>
            )}
          </div>
        )}

        <div className={imageUrl ? "lg:col-span-3" : ""}>
          <VoucherForm
            key={voucher?.uuid || "new"}
            loading={loading}
            assignedEmployeeLabel={formatLeftLabel(
              voucher?.employee_name,
              voucher?.employee_left_date
            )}
            defaultValues={
              voucher
                ? {
                    invoice_number:
                      voucher.invoice_number,
                    invoice_date:
                      voucher.invoice_date,
                    vehicle_number:
                      voucher.vehicle_number ?? "",
                    customer_name:
                      voucher.customer_name ?? "",
                    customer_uuid:
                      voucher.customer_uuid ?? "",
                    employee_uuid:
                      voucher.employee_uuid ?? "",
                    fuel_type: voucher.fuel_type,
                    quantity_liters:
                      voucher.quantity_liters,
                    rate_per_liter:
                      voucher.rate_per_liter,
                    total_amount:
                      voucher.total_amount,
                    payment_mode:
                      voucher.payment_mode,
                    cash_amount: Number(voucher.cash_amount ?? 0),
                    upi_amount: Number(voucher.upi_amount ?? 0),
                    card_amount: Number(voucher.card_amount ?? 0),
                    credit_amount: Number(voucher.credit_amount ?? 0),
                    remarks: voucher.remarks ?? "",
                  }
                : undefined
            }
            onCancel={() =>
              onOpenChange(false)
            }
            onSubmit={handleSubmit}
          />
        </div>
      </div>
    </ResponsiveSheet>
  );
}
