import { useMemo } from "react";
import { formatCurrency } from "@/lib/utils";
import VehicleActions from "./VehicleActions";
import type { Vehicle } from "../types/vehicle";

interface Props {
  vehicles: Vehicle[];
  canManage?: boolean;
  onViewLedger(vehicle: Vehicle): void;
  onEdit(vehicle: Vehicle): void;
  onDelete(vehicle: Vehicle): void;
}

interface CustomerGroup {
  customerUuid: string | null;
  customerName: string;
  vehicles: Vehicle[];
  totalOutstanding: number;
}

export default function VehicleTable({
  vehicles,
  canManage = true,
  onViewLedger,
  onEdit,
  onDelete,
}: Props) {
  const groups = useMemo<CustomerGroup[]>(() => {
    const map = new Map<string, CustomerGroup>();

    for (const v of vehicles) {
      const key = v.customer_uuid || v.customer_name || "unassigned";
      const name = v.customer_name || "Unassigned Customer";
      const balance = Number(v.outstanding_balance ?? 0);

      const existing = map.get(key);
      if (existing) {
        existing.vehicles.push(v);
        existing.totalOutstanding += balance;
      } else {
        map.set(key, {
          customerUuid: v.customer_uuid || null,
          customerName: name,
          vehicles: [v],
          totalOutstanding: balance,
        });
      }
    }

    return [...map.values()].sort((a, b) =>
      a.customerName.localeCompare(b.customerName)
    );
  }, [vehicles]);

  if (vehicles.length === 0) {
    return (
      <div className="rounded-[14px] border border-[#D1D5DB] bg-white p-8 text-center text-sm text-[#4B5563]">
        No vehicles found.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <div
          key={group.customerUuid ?? group.customerName}
          className="rounded-[14px] border border-[#D1D5DB] bg-white overflow-hidden"
        >
          {/* Customer Group Box Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F9FAFB] px-4 py-3 border-b border-[#E5E7EB]">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-base text-[#111827]">
                {group.customerName}
              </span>
              <span className="inline-flex items-center rounded-full border border-[#D1D5DB] bg-white px-2.5 py-0.5 text-xs font-medium text-[#4B5563]">
                {group.vehicles.length}{" "}
                {group.vehicles.length === 1 ? "vehicle" : "vehicles"}
              </span>
            </div>

            <span className="text-sm font-semibold text-[#111827] tabular-nums">
              {group.totalOutstanding < 0 ? "Advance " : "Due "}
              {formatCurrency(Math.abs(group.totalOutstanding))}
            </span>
          </div>

          {/* Mobile cards (< 768px) */}
          <div className="md:hidden divide-y divide-[#E5E7EB]">
            {group.vehicles.map((vehicle) => {
              const bal = Number(vehicle.outstanding_balance ?? 0);
              return (
                <div key={vehicle.uuid} className="p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-[#111827] truncate">
                        {vehicle.vehicle_number}
                      </p>
                      <p className="text-xs text-[#4B5563]">
                        {vehicle.vehicle_type ?? "—"}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[11px] text-[#4B5563]">
                        {bal < 0 ? "Advance" : "Due"}
                      </p>
                      <p className="text-sm font-bold text-[#111827] tabular-nums">
                        {formatCurrency(Math.abs(bal))}
                      </p>
                    </div>
                  </div>
                  {canManage && (
                    <div className="flex justify-end pt-1">
                      <VehicleActions
                        onViewLedger={() => onViewLedger(vehicle)}
                        onEdit={() => onEdit(vehicle)}
                        onDelete={() => onDelete(vehicle)}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop Table (>= 768px) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="min-w-full">
              <thead className="bg-[#F9FAFB]">
                <tr className="text-xs text-[#4B5563] border-b border-[#E5E7EB]">
                  <th className="px-4 py-2.5 text-left font-medium">
                    Vehicle number
                  </th>
                  <th className="px-4 py-2.5 text-left font-medium">Type</th>
                  <th className="px-4 py-2.5 text-right font-medium">
                    Outstanding
                  </th>
                  {canManage && (
                    <th className="px-4 py-2.5 text-center font-medium">
                      Actions
                    </th>
                  )}
                </tr>
              </thead>

              <tbody>
                {group.vehicles.map((vehicle) => {
                  const bal = Number(vehicle.outstanding_balance ?? 0);
                  return (
                    <tr
                      key={vehicle.uuid}
                      className="border-b border-[#E5E7EB] last:border-0 hover:bg-[#F9FAFB]/70 transition-colors"
                    >
                      <td className="px-4 py-3 font-medium text-sm text-[#111827]">
                        {vehicle.vehicle_number}
                      </td>

                      <td className="px-4 py-3 text-sm text-[#4B5563]">
                        {vehicle.vehicle_type ?? "—"}
                      </td>

                      <td className="px-4 py-3 text-right font-medium text-sm text-[#111827] tabular-nums">
                        {bal < 0 ? `Advance ${formatCurrency(Math.abs(bal))}` : formatCurrency(bal)}
                      </td>

                      {canManage && (
                        <td className="px-4 py-3 text-center">
                          <VehicleActions
                            onViewLedger={() => onViewLedger(vehicle)}
                            onEdit={() => onEdit(vehicle)}
                            onDelete={() => onDelete(vehicle)}
                          />
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}
