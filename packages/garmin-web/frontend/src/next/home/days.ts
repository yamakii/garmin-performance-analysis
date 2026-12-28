import type { DailyLoad } from "../../api/training_load";
import type { ActivitySummary, DailyWellness, PlanWeek } from "../../types";
import { runKind, runLabel } from "../../utils/runKind";
import { dayEntries, ladderStepOn } from "../../utils/planDay";
import { formatPaceValue } from "../../utils/format";
import { NOTHING_PLANNED, parseAmount } from "../week/sessions";
import { addDays, daysBetween } from "../dates";

/** The days of the home figure: nine up to today, six still to come. */
export const PAST_DAYS = 8;
export const AHEAD_DAYS = 6;

export interface HomeDay {
  date: string;
  ahead: boolean;
  /** Run that day; 0 on a day without a run. */
  km: number;
  /** Asked for and not run yet; an estimate where the plan is in minutes. */
  plannedKm: number;
  /** The day in words: the runs, or what is planned. */
  text: string;
  wellness: DailyWellness | null;
  load: DailyLoad | null;
}

/** Days back whose easy runs say how far a time will take the runner. */
const PACE_DAYS = 28;

/** Middle value; null for an empty list. */
function median(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[half]
    : (sorted[half - 1] + sorted[half]) / 2;
}

/** The usual easy pace of the last four weeks, in seconds per km. */
export function easyPace(
  runs: ActivitySummary[],
  today: string,
): number | null {
  return median(
    runs
      .filter((run) => {
        const back = daysBetween(run.activity_date, today);
        return (
          back >= 0 &&
          back < PACE_DAYS &&
          run.race_name == null &&
          runKind(run) === "easy"
        );
      })
      .flatMap((run) => run.avg_pace_seconds_per_km ?? []),
  );
}

/** A planned amount in km; a time becomes the distance it takes at `pace`. */
export function kmOf(target: string, pace: number | null): number {
  const amount = parseAmount(target);
  if (amount == null) {
    return 0;
  }
  const value = Number(amount.value.replace("約", ""));
  if (amount.unit === "km") {
    return value;
  }
  return pace == null ? 0 : (value * 60) / pace;
}

function runText(run: ActivitySummary): string {
  return [
    run.race_name ?? runLabel(run),
    ...(run.total_distance_km != null
      ? [`${run.total_distance_km.toFixed(1)}km`]
      : []),
    ...(run.avg_pace_seconds_per_km != null
      ? [`${formatPaceValue(run.avg_pace_seconds_per_km)}/km`]
      : []),
    ...(run.avg_heart_rate != null
      ? [`平均心拍${Math.round(run.avg_heart_rate)}`]
      : []),
  ].join(" ");
}

export function homeDays({
  today,
  runs,
  weeks,
  wellness,
  loads,
}: {
  today: string;
  runs: ActivitySummary[];
  weeks: PlanWeek[];
  wellness: DailyWellness[];
  loads: DailyLoad[];
}): HomeDay[] {
  const pace = easyPace(runs, today);
  return Array.from({ length: PAST_DAYS + 1 + AHEAD_DAYS }, (_, index) => {
    const date = addDays(today, index - PAST_DAYS);
    const dayRuns = runs.filter(
      (run) => run.activity_date.slice(0, 10) === date,
    );
    const week = weeks.find(
      (candidate) => candidate.week_start <= date && date <= candidate.week_end,
    );
    const planDay = week?.days.find((day) => day.date === date);
    const entries =
      week == null || planDay == null
        ? []
        : dayEntries(planDay, today, ladderStepOn(week, date, today));
    const open =
      dayRuns.length > 0 ? [] : entries.filter((entry) => entry.ahead);
    const planned = open
      .map((entry) =>
        [
          `${entry.name} ${entry.target}`.trim(),
          ...(entry.hrCeiling != null ? [`心拍${entry.hrCeiling}まで`] : []),
        ].join("、"),
      )
      .join("、");
    const rest = entries.some((entry) => entry.rest);
    return {
      date,
      ahead: date > today,
      km: dayRuns.reduce((sum, run) => sum + (run.total_distance_km ?? 0), 0),
      plannedKm: open.reduce((sum, entry) => sum + kmOf(entry.target, pace), 0),
      text:
        dayRuns.length > 0
          ? dayRuns.map(runText).join("、")
          : planned !== ""
            ? `予定 ${planned}`
            : rest
              ? "休み"
              : date >= today && entries.length === 0
                ? NOTHING_PLANNED
                : "ランなし",
      wellness: wellness.find((day) => day.date === date) ?? null,
      load: loads.find((day) => day.date === date) ?? null,
    };
  });
}
