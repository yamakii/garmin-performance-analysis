import type {
  EasyPacePoint,
  IntensityMonth,
  ObjectiveFitnessCurvePoint,
  VolumeTrendPoint,
} from "../../api/trends";
import {
  BEST_EFFORT_DAYS,
  intensityBars,
  monthsBetween,
  periodWindow,
  volumeWeeks,
  type IntensityBar,
} from "../../pages/trends/performanceSeries";
import type { ActivitySummary, DurabilityActivity } from "../../types";
import { addDays, daysBetween } from "../dates";
import { addMonths, onAxis, type MonthAxis } from "./axis";

/** What the rows plot, as pure functions; how it is drawn is in the figures. */

/** Decoupling above this is a run that faded, in percent. */
export const FADE_LINE_PCT = 5;

/** Average heart rate under which the decoupling is only a reference. */
export const REFERENCE_HR = 120;

export function isReference(run: DurabilityActivity): boolean {
  return run.avg_hr != null && run.avg_hr < REFERENCE_HR;
}

/** Past the line, on a run whose number counts. */
export function hasFaded(run: DurabilityActivity): boolean {
  return !isReference(run) && run.decoupling_pct > FADE_LINE_PCT;
}

/** A value that stands from one day until another. */
export interface Stretch {
  from: string;
  /** Exclusive. */
  to: string;
  value: number;
  /** Follows the stretch before it without a gap. */
  joined: boolean;
}

/**
 * Readings as steps: each holds until the next one, but for no longer than the
 * 90 days a best effort counts for. A line through months without a run would
 * read as fitness that was kept.
 */
export function stretches(
  readings: { date: string; value: number }[],
  { from, today }: MonthAxis,
): Stretch[] {
  const end = addDays(today, 1);
  const steps: Stretch[] = [];
  readings.forEach(({ date, value }, index) => {
    const next = readings[index + 1]?.date ?? end;
    const limit = addDays(date, BEST_EFFORT_DAYS + 1);
    const start = date < from ? from : date;
    const stop = [next, limit, end].sort()[0];
    if (stop <= start) {
      return;
    }
    const last = steps[steps.length - 1];
    if (last != null && last.to === start && last.value === value) {
      last.to = stop;
    } else {
      steps.push({
        from: start,
        to: stop,
        value,
        joined: last != null && last.to === start,
      });
    }
  });
  return steps;
}

export function vdotReadings(curve: ObjectiveFitnessCurvePoint[]) {
  return curve.map(({ date, vdot }) => ({ date, value: vdot }));
}

export function valueOn(steps: Stretch[], day: string): number | null {
  return steps.find(({ from, to }) => from <= day && day < to)?.value ?? null;
}

/** One bar of the distance: a week, or a month when the columns are years. */
export interface DistanceBar {
  from: string;
  to: string;
  km: number;
  ongoing: boolean;
}

export function distanceBars(
  weeks: VolumeTrendPoint[],
  months: VolumeTrendPoint[],
  axis: MonthAxis,
): DistanceBar[] {
  if (axis.byYear) {
    return monthBars(months, axis);
  }
  return volumeWeeks(weeks, axis.today)
    .map(({ start, km, ongoing }) => ({
      from: start,
      to: addDays(start, 6),
      km,
      ongoing,
    }))
    .filter(({ to }) => to >= axis.from);
}

/** Every month on the axis up to this one; one without a run is empty. */
export function monthBars(
  months: VolumeTrendPoint[],
  axis: MonthAxis,
): DistanceBar[] {
  const km = new Map(months.map((m) => [m.bucket, m.distance_km]));
  return monthsBetween(axis.from, axis.today).map((month) => ({
    from: `${month}-01`,
    to: addDays(`${addMonths(month, 1)}-01`, -1),
    km: km.get(month) ?? 0,
    ongoing: axis.today.startsWith(month),
  }));
}

/** Kilometres of every column, in its order. */
export function columnKm(months: VolumeTrendPoint[], axis: MonthAxis): number[] {
  return axis.columns.map(({ key }) =>
    months
      .filter((m) => m.bucket.startsWith(key))
      .reduce((sum, m) => sum + m.distance_km, 0),
  );
}

/** One bar per column, hours split at the top of Zone 2. */
export function zoneBars(months: IntensityMonth[], axis: MonthAxis): IntensityBar[] {
  const period = axis.byYear ? "all" : axis.columns.length === 6 ? "half" : "year";
  const bars = new Map(
    intensityBars(months, period, periodWindow(period, axis.today, axis.from)).map(
      (bar) => [bar.key, bar],
    ),
  );
  return axis.columns.map(
    ({ key }) =>
      bars.get(key) ?? {
        key,
        zoneHours: [0, 0, 0, 0, 0],
        easyHours: 0,
        hardHours: 0,
        easyPct: null,
      },
  );
}

/** Every day of the axis that has a run on record: what a press can read. */
export function runDays(
  axis: MonthAxis,
  ...records: string[][]
): string[] {
  const days = records.flat().map((day) => day.slice(0, 10));
  return [...new Set(days)].filter((day) => onAxis(axis, day)).sort();
}

export function raceNames(runs: ActivitySummary[]): Map<string, string> {
  return new Map(
    runs.flatMap((run) =>
      run.race_name == null
        ? []
        : [[run.activity_date.slice(0, 10), run.race_name] as const],
    ),
  );
}

/** Has the last of `curve` stopped counting by `today`? */
export function isExpired(
  curve: ObjectiveFitnessCurvePoint[],
  today: string,
): boolean {
  const last = curve[curve.length - 1];
  return last == null || daysBetween(last.date, today) > BEST_EFFORT_DAYS;
}

/** The easy runs on the axis. */
export function easyOnAxis(points: EasyPacePoint[], axis: MonthAxis) {
  return points.filter(({ date }) => onAxis(axis, date));
}
