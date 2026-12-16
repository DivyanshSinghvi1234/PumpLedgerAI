import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";

import SearchInput from "@/components/common/SearchInput";
import { ResponsiveSheet } from "@/components/common/ResponsiveSheet";
import { Button } from "@/components/ui/button";

import VoucherFilters from "./VoucherFilters";

interface Props {
  onSearch(value: string): void;

  selectedFuelTypes: string[];
  selectedPaymentModes: string[];
  selectedStatuses: string[];
  fromDate: string;
  toDate: string;

  onFuelTypesChange(values: string[]): void;
  onPaymentModesChange(values: string[]): void;
  onStatusesChange(values: string[]): void;
  onFromDateChange(value: string): void;
  onToDateChange(value: string): void;

  onCreate?(): void;

  canCreate?: boolean;
}

export default function VoucherToolbar({
  onSearch,
  selectedFuelTypes,
  selectedPaymentModes,
  selectedStatuses,
  fromDate,
  toDate,
  onFuelTypesChange,
  onPaymentModesChange,
  onStatusesChange,
  onFromDateChange,
  onToDateChange,
  onCreate,
  canCreate = true,
}: Props) {

  const [search, setSearch] = useState("");
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

  const activeFilterCount =
    selectedFuelTypes.length +
    selectedPaymentModes.length +
    selectedStatuses.length +
    (fromDate ? 1 : 0) +
    (toDate ? 1 : 0);

  function handleSearch(value: string) {
    setSearch(value);

    onSearch(value);
  }

  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">

      <div className="flex flex-1 min-w-[200px] flex-wrap gap-3 items-center">

        <SearchInput
          value={search}
          onChange={handleSearch}
          placeholder="Search"
        />

        {/* Mobile Filter Bottom Sheet Trigger */}
        <Button
          type="button"
          variant="outline"
          onClick={() => setFilterSheetOpen(true)}
          className="md:hidden min-h-[44px] gap-2 border-hairline bg-surface-1 text-xs font-semibold"
        >
          <SlidersHorizontal className="h-4 w-4 text-fuel-amber" />
          Filters
          {activeFilterCount > 0 && (
            <span className="rounded-full bg-fuel-amber px-1.5 py-0.5 text-[10px] font-bold text-canvas tabular-nums">
              {activeFilterCount}
            </span>
          )}
        </Button>

        {/* Desktop Inline Filters */}
        <div className="hidden md:block">
          <VoucherFilters
            selectedFuelTypes={selectedFuelTypes}
            selectedPaymentModes={selectedPaymentModes}
            selectedStatuses={selectedStatuses}
            fromDate={fromDate}
            toDate={toDate}
            onFuelTypesChange={onFuelTypesChange}
            onPaymentModesChange={onPaymentModesChange}
            onStatusesChange={onStatusesChange}
            onFromDateChange={onFromDateChange}
            onToDateChange={onToDateChange}
          />
        </div>

      </div>

      {canCreate && (
        <Button onClick={onCreate} className="min-h-[44px] sm:min-h-0 shine bg-gradient-to-r from-fuel-amber to-fuel-orange hover:from-fuel-gold hover:to-fuel-amber hover:text-canvas text-canvas font-bold border-none shadow-md shadow-fuel-amber/20 cursor-pointer">
          + New Voucher
        </Button>
      )}

      <ResponsiveSheet
        open={filterSheetOpen}
        onOpenChange={setFilterSheetOpen}
        title="Filter Slips & Vouchers"
        description="Narrow down by fuel type, payment mode, status, or date range."
      >
        <div className="space-y-4 py-2">
          <VoucherFilters
            selectedFuelTypes={selectedFuelTypes}
            selectedPaymentModes={selectedPaymentModes}
            selectedStatuses={selectedStatuses}
            fromDate={fromDate}
            toDate={toDate}
            onFuelTypesChange={onFuelTypesChange}
            onPaymentModesChange={onPaymentModesChange}
            onStatusesChange={onStatusesChange}
            onFromDateChange={onFromDateChange}
            onToDateChange={onToDateChange}
          />
          <Button
            type="button"
            onClick={() => setFilterSheetOpen(false)}
            className="w-full min-h-[44px] bg-fuel-amber text-canvas font-bold"
          >
            Apply Filters
          </Button>
        </div>
      </ResponsiveSheet>

    </div>
  );
}