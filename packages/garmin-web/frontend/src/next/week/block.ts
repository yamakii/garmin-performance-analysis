import type { PlanWeek, TrainingBlock } from "../../types";
import { phaseLabel } from "../../utils/planLabels";
import { daysBetween } from "../dates";

export interface WeekOfBlock {
  /** "ビルド期の2週目" */
  title: string;
  /** "ビルド期は全部で5週です。" */
  length: string;
}

/** Which week of which training block a week is; null outside of every block. */
export function weekOfBlock(
  blocks: TrainingBlock[],
  week: Pick<PlanWeek, "week_start" | "week_end">,
): WeekOfBlock | null {
  for (const { phase, start_date: start, end_date: end } of blocks) {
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
