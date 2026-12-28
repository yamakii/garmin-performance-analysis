import { dayTime } from "../../components/timeAxis";
import type {
  EasyPacePoint,
  IntensityMonth,
  ObjectiveFitnessCurvePoint,
  VolumeTrendPoint,
} from "../../api/trends";
import { toIsoDate } from "../../utils/format";

/**
 * The series behind the `/performance` charts (#1771), as pure functions: what
 * each chart plots is decided here, how it is drawn in the blocks.
 */

export type Period = "half" | "year" | "all";

/** The days a chart covers, both ends included. */
export interface DateWindow {
  from: string;
  to: string;
}

/** `iso` moved by whole months, kept inside the target month. */
function addMonths(iso: string, months: number): string {
  const date = new Date(dayTime(iso));
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + months);
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, last));
  return toIsoDate(date);
}

export function addDays(iso: string, days: number): string {
  const date = new Date(dayTime(iso));
  date.setDate(date.getDate() + days);
  return toIsoDate(date);
}

/** The window of a period; `first` is the oldest day on record. */
export function periodWindow(
  period: Period,
  today: string,
  first: string | null,
): DateWindow {
  const year = addMonths(today, -12);
  if (period === "half") {
    return { from: addMonths(today, -6), to: today };
  }
  if (period === "all" && first != null && first < year) {
    return { from: first, to: today };
  }
  return { from: year, to: today };
}

export function inWindow<T extends { date: string }>(
  points: T[],
  { from, to }: DateWindow,
): T[] {
  return points.filter((p) => p.date >= from && p.date <= to);
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** The `pct` quantile (0–1) of `values`, by nearest rank. */
export function quantile(values: number[], pct: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.round(pct * (sorted.length - 1))];
}

// --- 走力 -------------------------------------------------------------------

/** Smallest rise worth a mark: under this the best effort barely changed. */
const VDOT_RISE = 0.3;

/** The API serves two decimals, so 35.5 − 35.2 falls a hair short of 0.3. */
const ROUNDING = 1e-6;

export interface VdotStep {
  date: string;
  vdot: number;
  /** A run lifted the curve here, rather than an old best expiring. */
  rose: boolean;
  /** Length of the stretch that set the value. */
  distanceKm: number;
}

/**
 * The days the VDOT changed inside the window, opening with the value it had
 * when the window starts. The curve repeats its value on every run day; only
 * the changes say anything.
 */
export function vdotSteps(
  curve: ObjectiveFitnessCurvePoint[],
  window: DateWindow,
): VdotStep[] {
  const before = curve.filter((p) => p.date < window.from).at(-1);
  const steps: VdotStep[] = before
    ? [
        {
          date: window.from,
          vdot: before.vdot,
          rose: false,
          distanceKm: before.source_distance_km,
        },
      ]
    : [];
  for (const point of inWindow(curve, window)) {
    const last = steps[steps.length - 1];
    if (last == null || last.vdot !== point.vdot) {
      steps.push({
        date: point.date,
        vdot: point.vdot,
        rose: last != null && point.vdot - last.vdot >= VDOT_RISE - ROUNDING,
        distanceKm: point.source_distance_km,
      });
    }
  }
  return steps;
}

/** Days a best effort counts for: the window of the server's curve. */
export const BEST_EFFORT_DAYS = 90;

/** A stretch of time with no value behind the line, as timestamps. */
export interface RestSpan {
  from: number;
  to: number;
}

/**
 * The stretches up to `end` that lie more than {@link BEST_EFFORT_DAYS} after
 * the last of `days` (ISO, ascending). Each ends on the day of the next one.
 */
export function restSpans(days: string[], end: string): RestSpan[] {
  return days.flatMap((day, index) => {
    const from = dayTime(addDays(day, BEST_EFFORT_DAYS));
    const to = dayTime(days[index + 1] ?? end);
    return to > from ? [{ from, to }] : [];
  });
}

/** The parts of `[from, to]` that no rest covers. */
export function outsideRests(
  from: number,
  to: number,
  rests: RestSpan[],
): [number, number][] {
  const parts: [number, number][] = [];
  let start = from;
  for (const rest of rests) {
    if (rest.to <= start || rest.from >= to) {
      continue;
    }
    if (rest.from > start) {
      parts.push([start, rest.from]);
    }
    start = rest.to;
  }
  if (start < to || start === from) {
    parts.push([start, to]);
  }
  return parts;
}

/** A reading then and now. */
export interface Change {
  from: number;
  to: number;
}

/**
 * The latest value and the one in force `days` before it, or null when the
 * curve does not reach back that far.
 */
export function vdotChange(
  curve: ObjectiveFitnessCurvePoint[],
  days: number,
): Change | null {
  const last = curve[curve.length - 1];
  if (last == null) {
    return null;
  }
  const cutoff = addDays(last.date, -days);
  const prior = curve.filter((p) => p.date <= cutoff).at(-1);
  return prior != null ? { from: prior.vdot, to: last.vdot } : null;
}

// --- 同じ心拍でのペース -------------------------------------------------------

/** Runs a median needs: two can sit anywhere. */
const MEDIAN_MIN_RUNS = 3;

export interface MonthlyPace {
  /** "YYYY-MM" */
  month: string;
  pace: number;
}

export function monthlyPaces(points: EasyPacePoint[]): MonthlyPace[] {
  const months = new Map<string, number[]>();
  for (const { date, pace_at_hr140 } of points) {
    const month = date.slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), pace_at_hr140]);
  }
  return [...months]
    .filter(([, paces]) => paces.length >= MEDIAN_MIN_RUNS)
    .map(([month, paces]) => ({ month, pace: median(paces) }));
}

/** The month `back` months before `month`, if it has a median. */
export function paceMonthsBefore(
  months: MonthlyPace[],
  month: string,
  back: number,
): MonthlyPace | null {
  const wanted = addMonths(`${month}-01`, -back).slice(0, 7);
  return months.find((m) => m.month === wanted) ?? null;
}

/**
 * The pace of the `days` days before the last `days`, and of the last ones.
 * Medians of at least three runs each, else null: two single runs differ by
 * more than a month of training does.
 */
export function easyPaceChange(
  points: EasyPacePoint[],
  today: string,
  days: number,
): Change | null {
  const paces = (window: DateWindow) =>
    inWindow(points, window).map((p) => p.pace_at_hr140);
  const recent = paces({ from: addDays(today, 1 - days), to: today });
  const prior = paces({
    from: addDays(today, 1 - 2 * days),
    to: addDays(today, -days),
  });
  return recent.length >= MEDIAN_MIN_RUNS && prior.length >= MEDIAN_MIN_RUNS
    ? { from: median(prior), to: median(recent) }
    : null;
}

// --- 走行量 -----------------------------------------------------------------

const MEAN_WEEKS = 4;

export interface VolumeWeek {
  /** First day of the week. */
  start: string;
  km: number;
  /** Mean of the four weeks ending here; null for the week still being run. */
  mean: number | null;
  ongoing: boolean;
}

/**
 * Every week from the first run to today. The API only has the weeks with a
 * run in them, and leaving the others out would both close the gap in the chart
 * and lift the average over it.
 */
export function volumeWeeks(
  buckets: VolumeTrendPoint[],
  today: string,
): VolumeWeek[] {
  if (buckets.length === 0) {
    return [];
  }
  const byStart = new Map(buckets.map((b) => [b.bucket, b.distance_km]));
  const weeks: VolumeWeek[] = [];
  for (let start = buckets[0].bucket; start <= today; start = addDays(start, 7)) {
    const ongoing = addDays(start, 6) >= today;
    const km = byStart.get(start) ?? 0;
    const last = [...weeks.slice(1 - MEAN_WEEKS).map((w) => w.km), km];
    weeks.push({
      start,
      km,
      ongoing,
      mean:
        !ongoing && last.length === MEAN_WEEKS
          ? last.reduce((sum, value) => sum + value, 0) / MEAN_WEEKS
          : null,
    });
  }
  return weeks;
}

/** Every "YYYY-MM" from the month of `from` to the month of `to`. */
export function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  for (
    let month = from.slice(0, 7);
    month <= to.slice(0, 7);
    month = addMonths(`${month}-01`, 1).slice(0, 7)
  ) {
    months.push(month);
  }
  return months;
}

// --- 強度の配分 ---------------------------------------------------------------

export interface IntensityBar {
  /** "YYYY-MM", or "YYYY" when a bar is a year. */
  key: string;
  /** Hours up to the top of zone 2, and in zone 3 or above. */
  easyHours: number;
  hardHours: number;
  /** Hours per zone: Z1 and below, then Z2..Z5. */
  zoneHours: number[];
  /** Share of the time up to the top of zone 2, in percent; null without a run. */
  easyPct: number | null;
}

function intensityBar(key: string, rows: IntensityMonth[]): IntensityBar {
  const zoneHours = [0, 1, 2, 3, 4].map(
    (zone) =>
      rows.reduce((sum, row) => sum + (row.zone_seconds[zone] ?? 0), 0) / 3600,
  );
  const easyHours = zoneHours[0] + zoneHours[1];
  const total = zoneHours.reduce((sum, hours) => sum + hours, 0);
  return {
    key,
    zoneHours,
    easyHours,
    hardHours: total - easyHours,
    easyPct: total > 0 ? (easyHours / total) * 100 : null,
  };
}

/**
 * One bar per month of the period, or per year over the whole record, where
 * the months would be too thin to read a share from. A month without a run
 * keeps its place.
 */
export function intensityBars(
  months: IntensityMonth[],
  period: Period,
  window: DateWindow,
): IntensityBar[] {
  if (period === "all") {
    const years = [...new Set(months.map((m) => m.month.slice(0, 4)))];
    return years.map((year) =>
      intensityBar(
        year,
        months.filter((m) => m.month.startsWith(year)),
      ),
    );
  }
  // The window opens mid-month: the bars are the whole months after it.
  return monthsBetween(window.from, window.to)
    .slice(1)
    .map((month) =>
      intensityBar(
        month,
        months.filter((m) => m.month === month),
      ),
    );
}

// --- 縦軸 -------------------------------------------------------------------

/** Axis ends on round numbers around [lo, hi], with the step between ticks. */
export function roundScale(
  lo: number,
  hi: number,
  intervals = 4,
): { min: number; max: number; interval: number } {
  const raw = Math.max(hi - lo, 1e-6) / intervals;
  const power = 10 ** Math.floor(Math.log10(raw));
  const interval =
    ([1, 2, 5, 10].find((m) => m * power >= raw) ?? 10) * power;
  return {
    min: Math.floor(lo / interval) * interval,
    max: Math.ceil(hi / interval) * interval,
    interval,
  };
}
