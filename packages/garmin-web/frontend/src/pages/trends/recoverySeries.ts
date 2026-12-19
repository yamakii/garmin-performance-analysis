import { dayTime, shortDay } from "../../components/timeAxis";
import type { MetricBaseline, WellnessBaselineDeviation } from "../../types";
import { toIsoDate } from "../../utils/format";

/** Days averaged into one point of the trend line. */
const MEAN_DAYS = 7;
/** Readings a mean needs; fewer would draw a single night as a trend. */
const MEAN_MIN_READINGS = 4;

export interface Reading {
  date: string;
  value: number | null;
}

/**
 * Mean of the seven calendar days ending on each reading's day, null where
 * fewer than four of them were measured. Days, not readings: after a gap the
 * line stops instead of averaging across it.
 */
export function rollingMean(readings: Reading[]): (number | null)[] {
  return readings.map(({ date }) => {
    const end = dayTime(date);
    const from = new Date(end);
    from.setDate(from.getDate() - (MEAN_DAYS - 1));
    const values = readings
      .filter((r) => dayTime(r.date) >= from.getTime() && dayTime(r.date) <= end)
      .map((r) => r.value)
      .filter((value): value is number => value != null);
    return values.length >= MEAN_MIN_READINGS
      ? values.reduce((sum, value) => sum + value, 0) / values.length
      : null;
  });
}

/** The personal band of one metric (mean ± σ), or null when it has none. */
export interface Band {
  lo: number;
  hi: number;
}

export function bandOf(
  baseline: MetricBaseline | null | undefined,
): Band | null {
  if (baseline?.mean == null || baseline.std == null) {
    return null;
  }
  return { lo: baseline.mean - baseline.std, hi: baseline.mean + baseline.std };
}

/**
 * Is this reading on the bad side of the band? RHR is judged above it and HRV
 * below it, so the same helper serves both by taking the adverse direction.
 */
export function isAdverse(
  value: number | null,
  band: Band | null,
  adverse: "above" | "below",
): boolean {
  if (value == null || band == null) {
    return false;
  }
  return adverse === "above" ? value > band.hi : value < band.lo;
}

/** "今朝", or "12/7の朝" when the latest reading is from another day. */
export function morningOf(iso: string, today: Date = new Date()): string {
  return iso.slice(0, 10) === toIsoDate(today) ? "今朝" : `${shortDay(iso)}の朝`;
}

/**
 * How the judged morning sat against the personal baseline, or null when
 * neither reading could be judged. It follows the server's `adverse` flag, as
 * the vitals row does, so the two never disagree about one reading (#1758).
 */
export function morningSentence(
  baseline: WellnessBaselineDeviation | null | undefined,
  today: Date = new Date(),
): string | null {
  if (baseline?.date == null) {
    return null;
  }
  const judged = [
    { name: "安静時心拍", metric: baseline.rhr },
    { name: "HRV", metric: baseline.hrv },
  ].filter(({ metric }) => metric.today != null && bandOf(metric) != null);
  if (judged.length === 0) {
    return null;
  }
  const morning = `${morningOf(baseline.date, today)}は`;
  const outside = judged.filter(({ metric }) => metric.adverse);
  if (outside.length === 2) {
    return `${morning}2つとも基準の外です。`;
  }
  if (outside.length === 1) {
    return `${morning}${outside[0].name}が基準の外です。`;
  }
  return judged.length === 2
    ? `${morning}2つとも、悪いほうには外れていません。`
    : `${morningOf(baseline.date, today)}の${judged[0].name}は、悪いほうには外れていません。`;
}
