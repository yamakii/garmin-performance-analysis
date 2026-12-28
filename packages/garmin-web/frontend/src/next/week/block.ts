import type { MonthPlan, PlanWeek } from "../../types";
import { phaseLabel } from "../../utils/planLabels";
import { daysBetween } from "../dates";

/** "ビルド期の2週目", and how long the block is. */
export function blockOf(
  plan: MonthPlan,
  week: PlanWeek,
): { title: string; length: string } | null {
  for (const { phase, start_date: start, end_date: end } of plan.blocks) {
    if (
      start != null &&
      end != null &&
      start <= week.week_end &&
      week.week_start <= end
    ) {
      const index = Math.floor(daysBetween(start, week.week_start) / 7) + 1;
      const total = Math.ceil((daysBetween(start, end) + 1) / 7);
      return {
        title: `${phaseLabel(phase)}期の${Math.max(1, index)}週目`,
        length: `${phaseLabel(phase)}期は全部で${total}週です。`,
      };
    }
  }
  return null;
}
