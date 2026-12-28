import type { RacePredictionPoint } from "../../types";
import { addDays, daysBetween } from "../dates";

/** Days a best effort counts for: the window of the server's curve. */
const EFFORT_DAYS = 90;

export interface Stretch {
  from: string;
  to: string;
  seconds: number;
}

/**
 * The prediction as level stretches. Each reading holds until the next one,
 * but no longer than its effort counts for, so a long rest leaves a hole.
 */
export function stretches(
  series: RacePredictionPoint[],
  end: string,
): Stretch[] {
  const out: Stretch[] = [];
  series.forEach(({ date, predicted_time_seconds: seconds }, index) => {
    const next = series[index + 1]?.date ?? end;
    const limit = addDays(date, EFFORT_DAYS);
    const to = next < limit ? next : limit;
    const last = out.at(-1);
    if (last != null && last.seconds === seconds && last.to === date) {
      last.to = to;
    } else {
      out.push({ from: date, to: to < date ? date : to, seconds });
    }
  });
  return out;
}

/** The day the current level was reached by a run; null when none was. */
export function lastRise(series: RacePredictionPoint[]): number | null {
  for (let index = series.length - 1; index > 0; index--) {
    const step =
      series[index].predicted_time_seconds -
      series[index - 1].predicted_time_seconds;
    if (step !== 0) {
      return step < 0 ? index : null;
    }
  }
  return null;
}

const STEPS = [30, 60, 120, 300, 600, 900, 1800, 3600];
const MOST_LINES = 5;

/** The time axis: whole steps around the readings, at most five lines. */
export function timeAxis(values: number[]): {
  low: number;
  high: number;
  ticks: number[];
} {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const step =
    STEPS.find((size) => (max - min) / size <= MOST_LINES - 1) ?? 3600;
  const pad = Math.max((max - min) * 0.08, step * 0.2);
  const [low, high] = [min - pad, max + pad];
  const ticks: number[] = [];
  for (let at = Math.ceil(low / step) * step; at <= high; at += step) {
    ticks.push(at);
  }
  return { low, high, ticks };
}

export interface MonthTick {
  day: number;
  label: string;
}

/** The first of each month between two days, thinned to what `room` holds. */
export function monthTicks(from: string, to: string, room: number): MonthTick[] {
  const ticks: MonthTick[] = [];
  for (let day = 0; day <= daysBetween(from, to); day++) {
    const iso = addDays(from, day);
    if (iso.endsWith("-01")) {
      ticks.push({ day, label: `${Number(iso.slice(5, 7))}月` });
    }
  }
  const every = Math.max(1, Math.ceil(ticks.length / Math.max(1, room)));
  return ticks.filter((_, index) => index % every === 0);
}
