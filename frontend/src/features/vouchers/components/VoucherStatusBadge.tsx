import { StatusBadge } from "@/components/common/StatusBadge";

interface Props {
  status: "PENDING" | "VERIFIED" | "REJECTED";
}

export default function VoucherStatusBadge({
  status,
}: Props) {
  if (status === "VERIFIED") {
    return <StatusBadge variant="PAID" label="Verified" showDot />;
  }
  if (status === "REJECTED") {
    return <StatusBadge variant="OVERDUE" label="Rejected" showDot />;
  }
  return <StatusBadge variant="REVIEW" label="Pending Review" showDot />;
}

export function VoucherPaymentStatusBadge({
  status,
}: {
  status: "UNPAID" | "PARTIAL" | "PAID";
}) {
  if (status === "PAID") {
    return <StatusBadge variant="PAID" label="PAID" />;
  }
  if (status === "PARTIAL") {
    return <StatusBadge variant="PARTIAL" label="PARTIAL" />;
  }
  return <StatusBadge variant="OVERDUE" label="UNPAID" />;
}