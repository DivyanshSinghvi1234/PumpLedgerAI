import { useState } from "react";

import { Button } from "@/components/ui/button";

interface Props {
  onSearch(value: string): void;
  onCreate(): void;
  onBulkCreate?(): void;
  canCreate?: boolean;
}

export default function PaymentToolbar({
  onSearch,
  onCreate,
  onBulkCreate,
  canCreate = true,
}: Props) {
  const [value, setValue] = useState("");

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <input
        className="w-full sm:w-80 min-h-[44px] sm:min-h-[36px] rounded-lg border border-hairline-strong bg-surface-1 px-3.5 py-2 text-sm text-ink outline-none transition placeholder:text-ink-subtle focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
        placeholder="Search reference or customer..."
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          onSearch(e.target.value);
        }}
      />

      {canCreate && (
        <div className="flex items-center gap-2 w-full sm:w-auto">
          {onBulkCreate && (
            <Button
              type="button"
              variant="outline"
              onClick={onBulkCreate}
              className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-[36px] text-xs cursor-pointer"
            >
              Bulk Entry
            </Button>
          )}
          <Button
            onClick={onCreate}
            className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-[36px] bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold cursor-pointer"
          >
            + Receive Payment
          </Button>
        </div>
      )}
    </div>
  );
}
