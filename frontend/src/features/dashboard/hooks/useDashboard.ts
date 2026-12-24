import { useQuery } from "@tanstack/react-query";

import dashboardService from "../services/dashboardService";

export function useDashboard(enabled = true) {
  return useQuery({
    queryKey: ["dashboard"],

    queryFn: () =>
      dashboardService.getDashboard(),
    enabled,
  });
}

export function useMargins() {
  return useQuery({
    queryKey: ["margins"],
    queryFn: () => dashboardService.getMargins(),
  });
}
