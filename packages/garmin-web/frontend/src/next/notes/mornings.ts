import type { Morning } from "../../api/trends";
import { addDays } from "../dates";

/**
 * Whether a night's HRV was under the band of that day, in the whole numbers
 * the page prints: a 50 on a band that starts at 50 must not be red.
 */
export function isBelowBand(morning: Morning): boolean {
  return (
    morning.hrv_overnight_ms != null &&
    morning.hrv_baseline_low != null &&
    Math.round(morning.hrv_overnight_ms) < Math.round(morning.hrv_baseline_low)
  );
}

export interface MorningDay extends Morning {
  /** What was run later that day. */
  km: number;
}

/** All seven days, so a morning without a record keeps its place. */
export function sevenDays(
  start: string,
  mornings: Morning[],
  kmOn: (date: string) => number,
): MorningDay[] {
  const byDate = new Map(mornings.map((morning) => [morning.date, morning]));
  return Array.from({ length: 7 }, (_, index) => {
    const date = addDays(start, index);
    return {
      resting_hr: null,
      hrv_overnight_ms: null,
      hrv_baseline_low: null,
      hrv_baseline_high: null,
      ...byDate.get(date),
      date,
      km: kmOn(date),
    };
  });
}
