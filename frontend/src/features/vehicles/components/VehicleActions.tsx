import { BookOpen, Pencil, Trash2 } from "lucide-react";

interface Props {
  onViewLedger(): void;
  onEdit(): void;
  onDelete(): void;
}

export default function VehicleActions({
  onViewLedger,
  onEdit,
  onDelete,
}: Props) {
  return (
    <div className="flex items-center justify-center gap-1.5">
      <button
        type="button"
        onClick={onViewLedger}
        title="View ledger"
        aria-label="View vehicle ledger"
        className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-[#D1D5DB] bg-white text-[#4B5563] hover:bg-[#F5F6F8] hover:text-[#111827] transition cursor-pointer"
      >
        <BookOpen size={16} />
      </button>

      <button
        type="button"
        onClick={onEdit}
        title="Edit vehicle"
        aria-label="Edit vehicle"
        className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-[#D1D5DB] bg-white text-[#111827] hover:bg-[#F5F6F8] transition cursor-pointer"
      >
        <Pencil size={16} />
      </button>

      <button
        type="button"
        onClick={onDelete}
        title="Delete vehicle"
        aria-label="Delete vehicle"
        className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-[#D1D5DB] bg-white text-[#B91C1C] hover:bg-[#FEE2E2]/40 transition cursor-pointer"
      >
        <Trash2 size={16} />
      </button>
    </div>
  );
}
