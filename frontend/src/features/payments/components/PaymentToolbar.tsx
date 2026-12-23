import { useState } from "react";

interface Props {
  onSearch(value: string): void;
  onCreate?(): void;
  onBulkCreate?(): void;
  canCreate?: boolean;
}

export default function PaymentToolbar({
  onSearch,
}: Props) {
  const [value, setValue] = useState("");

  return (
    <input
      aria-label="Search payments"
      className="w-full min-h-[48px] rounded-[12px] border border-[#D1D5DB] bg-white px-3.5 py-2 text-base text-[#111827] outline-none placeholder:text-[#6B7280] focus:border-[#C2410C]"
      placeholder="Search reference or customer..."
      value={value}
      onChange={(e) => {
        setValue(e.target.value);
        onSearch(e.target.value);
      }}
    />
  );
}
