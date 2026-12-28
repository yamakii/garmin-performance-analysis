import { useQueries } from "@tanstack/react-query";
import { fetchMonthPlan } from "../../api/client";

/** Several months at once, sharing the cache of `useMonthPlan`. */
export function useMonthPlans(months: string[]) {
  return useQueries({
    queries: months.map((month) => ({
      queryKey: ["monthPlan", month],
      queryFn: () => fetchMonthPlan(month),
    })),
  });
}
