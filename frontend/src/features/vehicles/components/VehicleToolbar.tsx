interface Props {
  onSearch(value: string): void;
  onCreate(): void;
  canCreate?: boolean;
}

import { useState } from "react";

export default function VehicleToolbar({
  onSearch,
  onCreate,
  canCreate = true,
}: Props) {
  const [value, setValue] = useState("");

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <input
        className="w-full sm:w-80 min-h-[44px] sm:min-h-[36px] rounded-lg border border-hairline-strong bg-surface-1 px-3.5 py-2 text-sm text-ink outline-none transition placeholder:text-ink-subtle focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
        placeholder="Search vehicle..."
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          onSearch(e.target.value);
        }}
      />

      {canCreate && (
        <button
          type="button"
          onClick={onCreate}
          className="w-full sm:w-auto min-h-[44px] sm:min-h-[36px] rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white shadow-xs transition cursor-pointer"
        >
          + New Vehicle
        </button>
      )}
    </div>
  );
}
