import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus } from "lucide-react";

import LoadingState from "@/components/common/LoadingState";
import { StatusBanner } from "@/components/common/StatusBanner";
import { BigButton } from "@/components/common/BigButton";
import { FixedActionBar } from "@/components/common/FixedActionBar";

import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";

import VehicleToolbar from "./components/VehicleToolbar";
import VehicleTable from "./components/VehicleTable";
import VehicleDialog from "./components/VehicleDialog";
import DeleteVehicleDialog from "./components/DeleteVehicleDialog";

import { useVehicleList } from "./hooks/useVehicleList";
import { useDeleteVehicle } from "./hooks/useDeleteVehicle";
import { useCustomerOptions } from "@/features/customers/hooks/useCustomerOptions";

import type { Vehicle } from "./types/vehicle";

interface VehicleListPageProps {
  /** When embedded inside Credit -> Parties ("By vehicle"), hides internal bottom bar so parent owns it */
  embedded?: boolean;
  /** Optional external trigger to open the New Vehicle dialog */
  openAddTrigger?: number;
}

export default function VehicleListPage({
  embedded = false,
  openAddTrigger = 0,
}: VehicleListPageProps = {}) {
  const navigate = useNavigate();

  const { hasRole } = useCurrentUser();
  const canManage = hasRole("ADMIN", "MANAGER");

  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [selectedVehicle, setSelectedVehicle] = useState<Vehicle>();

  useEffect(() => {
    if (openAddTrigger > 0) {
      setSelectedVehicle(undefined);
      setDialogOpen(true);
    }
  }, [openAddTrigger]);

  const deleteMutation = useDeleteVehicle();

  const {
    data,
    isLoading,
    isError,
    refetch,
  } = useVehicleList({
    search,
    page,
    page_size: 20,
  });

  const { data: customerData } = useCustomerOptions();

  const customerOptions = useMemo(
    () =>
      (customerData?.items ?? []).map((customer) => ({
        label: customer.name,
        value: customer.uuid,
      })),
    [customerData]
  );

  function handleCreate() {
    setSelectedVehicle(undefined);
    setDialogOpen(true);
  }

  function handleViewLedger(vehicle: Vehicle) {
    navigate(`/dashboard/vehicles/${vehicle.uuid}/ledger`);
  }

  function handleEdit(vehicle: Vehicle) {
    setSelectedVehicle(vehicle);
    setDialogOpen(true);
  }

  function handleDelete(vehicle: Vehicle) {
    setSelectedVehicle(vehicle);
    setDeleteOpen(true);
  }

  async function confirmDelete() {
    if (!selectedVehicle) return;
    await deleteMutation.mutateAsync(selectedVehicle.uuid);
    setDeleteOpen(false);
    setSelectedVehicle(undefined);
  }

  if (isLoading) {
    return <LoadingState variant="table" />;
  }

  if (isError) {
    return (
      <div className="space-y-4">
        <StatusBanner
          tone="problem"
          title="Unable to load vehicles"
          description="Could not load vehicle data from server. Retry to reload."
        />
        <BigButton variant="secondary" size="md" onClick={() => refetch()}>
          Retry
        </BigButton>
      </div>
    );
  }

  return (
    <div className={embedded ? "space-y-4" : "space-y-4 pb-[5.5rem] md:pb-6"}>
      <VehicleToolbar
        onSearch={(value) => {
          setSearch(value);
          setPage(1);
        }}
      />

      <VehicleTable
        vehicles={data?.items ?? []}
        canManage={canManage}
        onViewLedger={handleViewLedger}
        onEdit={handleEdit}
        onDelete={handleDelete}
      />

      {(data?.pagination.total_pages ?? 1) > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm text-[#4B5563]">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="min-h-[44px] rounded-[12px] border border-[#D1D5DB] bg-white px-3.5 text-sm font-medium text-[#111827] disabled:opacity-50 cursor-pointer"
          >
            Previous
          </button>

          <span className="tabular-nums">
            Page {page} of {data?.pagination.total_pages ?? 1}
          </span>

          <button
            type="button"
            disabled={page >= (data?.pagination.total_pages ?? 1)}
            onClick={() => setPage((p) => p + 1)}
            className="min-h-[44px] rounded-[12px] border border-[#D1D5DB] bg-white px-3.5 text-sm font-medium text-[#111827] disabled:opacity-50 cursor-pointer"
          >
            Next
          </button>
        </div>
      )}

      {!embedded && canManage && (
        <FixedActionBar>
          <BigButton
            variant="primary"
            size="lg"
            fullWidth
            onClick={handleCreate}
            icon={<Plus size={18} />}
          >
            New Vehicle
          </BigButton>
        </FixedActionBar>
      )}

      {canManage && (
        <>
          <VehicleDialog
            open={dialogOpen}
            onOpenChange={setDialogOpen}
            vehicle={selectedVehicle}
            customerOptions={customerOptions}
          />

          <DeleteVehicleDialog
            open={deleteOpen}
            onOpenChange={setDeleteOpen}
            loading={deleteMutation.isPending}
            vehicle={selectedVehicle}
            onConfirm={confirmDelete}
          />
        </>
      )}
    </div>
  );
}
