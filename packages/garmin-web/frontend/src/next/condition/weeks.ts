import type { AcwrTrend, ActivitySummary } from "../../types";
import { sessionKind } from "../../utils/planDay";
import { addDays, daysBetween } from "../dates";

/** One week of the figure, as positions on its day axis. */
export interface WeekSpan {
  start: string;
  first: number;
  last: number;
  km: number;
  acwr: number | null;
  ongoing: boolean;
}

/** The weeks that fall on the axis; the last one ends on its latest day. */
export function weekSpans(load: AcwrTrend, dates: string[]): WeekSpan[] {
  if (dates.length === 0) {
    return [];
  }
  const latest = dates.length - 1;
  return load.trend.weeks.flatMap((week) => {
    const first = daysBetween(dates[0], week.week_start);
    if (first < 0 || first > latest) {
      return [];
    }
    const ongoing = first + 6 > latest;
    return [
      {
        start: week.week_start,
        first,
        last: Math.min(first + 6, latest),
        km: week.load_km,
        acwr: ongoing ? load.current.acwr : week.acwr,
        ongoing,
      },
    ];
  });
}

export interface FigureEvent {
  index: number;
  label: string;
}

/** Days back in which a long run still explains the mornings after it. */
const LONG_RUN_DAYS = 14;

/** The races on the axis and the latest long run, for the vertical guides. */
export function figureEvents(
  runs: ActivitySummary[],
  dates: string[],
): FigureEvent[] {
  if (dates.length === 0) {
    return [];
  }
  const at = (run: ActivitySummary) => daysBetween(dates[0], run.activity_date);
  const onAxis = runs.filter((run) => at(run) >= 0 && at(run) < dates.length);
  const races = onAxis
    .filter((run) => run.race_name != null)
    .map((run) => ({ index: at(run), label: run.race_name ?? "" }));
  const longRun = onAxis
    .filter(
      (run) =>
        run.race_name == null &&
        run.session_type != null &&
        sessionKind({ session_type: run.session_type, purpose: run.purpose }) ===
          "long" &&
        dates.length - 1 - at(run) <= LONG_RUN_DAYS,
    )
    .sort((a, b) => at(b) - at(a))[0];
  const events =
    longRun == null
      ? races
      : [
          ...races,
          {
            index: at(longRun),
            label: `${Math.round(longRun.total_distance_km ?? 0)}km`,
          },
        ];
  return events.sort((a, b) => a.index - b.index);
}

/** Kilometres run the day before the latest day. */
export function kmDayBefore(runs: ActivitySummary[], latest: string): number {
  const day = addDays(latest, -1);
  return runs
    .filter((run) => run.activity_date.slice(0, 10) === day)
    .reduce((sum, run) => sum + (run.total_distance_km ?? 0), 0);
}
