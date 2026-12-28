import type { DailyWellness, MetricBaseline } from "../../types";

/**
 * What counts as out of the usual range on the condition page, and since when
 * (#1895). One rule for the numbers, the dots and the sentence, so the three
 * can never disagree.
 */

export type MetricKey = "rhr" | "hrv" | "readiness";

interface Metric {
  label: string;
  field: "resting_hr" | "hrv_overnight_ms" | "training_readiness";
  /** The side of the range that says the body is tired. */
  badSide: "high" | "low";
  unit?: string;
}

export const METRICS: Record<MetricKey, Metric> = {
  rhr: { label: "安静時心拍", field: "resting_hr", badSide: "high" },
  hrv: {
    label: "HRV",
    field: "hrv_overnight_ms",
    badSide: "low",
    unit: "ms",
  },
  readiness: { label: "準備度", field: "training_readiness", badSide: "low" },
};

export type Band = [number, number];

/** Days out in a row from which past days turn red too. Provisional (#1895). */
export const STREAK_DAYS = 3;

/**
 * The athlete's usual range, as the whole numbers the page prints. Readings are
 * compared with these and not with the decimals behind them: a 55 beside
 * 「いつも50–55」 must not be red.
 */
export function usualBand(baseline: MetricBaseline | null): Band | null {
  if (
    baseline == null ||
    baseline.mean == null ||
    baseline.std == null ||
    baseline.flag === "insufficient"
  ) {
    return null;
  }
  return [
    Math.round(baseline.mean - baseline.std),
    Math.round(baseline.mean + baseline.std),
  ];
}

export function isOut(
  value: number | null,
  band: Band | null,
  badSide: Metric["badSide"],
): boolean {
  if (value == null || band == null) {
    return false;
  }
  const shown = Math.round(value);
  return badSide === "high" ? shown > band[1] : shown < band[0];
}

export interface Streak {
  /** Index of the first day. */
  start: number;
  days: number;
}

/** Runs of consecutive days out; a day without a record ends one. */
export function streaks(out: boolean[]): Streak[] {
  const found: Streak[] = [];
  out.forEach((isDayOut, index) => {
    if (!isDayOut) {
      return;
    }
    const last = found.at(-1);
    if (last != null && last.start + last.days === index) {
      last.days += 1;
    } else {
      found.push({ start: index, days: 1 });
    }
  });
  return found;
}

/** Days drawn red: the latest one when it is out, and every longer streak. */
export function redDays(out: boolean[]): boolean[] {
  const red = out.map((isDayOut, index) => isDayOut && index === out.length - 1);
  for (const { start, days } of streaks(out)) {
    if (days >= STREAK_DAYS) {
      red.fill(true, start, start + days);
    }
  }
  return red;
}

/** Days out up to and including `index`; 0 when that day was not out. */
export function daysOutAt(out: boolean[], index: number): number {
  const streak = streaks(out).find(
    ({ start, days }) => start <= index && index < start + days,
  );
  return streak == null ? 0 : index - streak.start + 1;
}

export interface MetricReading extends Metric {
  key: MetricKey;
  values: (number | null)[];
  band: Band | null;
  out: boolean[];
  latest: number | null;
}

export function metricReading(
  key: MetricKey,
  days: DailyWellness[],
  baseline: MetricBaseline | null,
): MetricReading {
  const metric = METRICS[key];
  const values = days.map((day) => day[metric.field]);
  const band = usualBand(baseline);
  return {
    ...metric,
    key,
    values,
    band,
    out: values.map((value) => isOut(value, band, metric.badSide)),
    latest: values.at(-1) ?? null,
  };
}

/** "50–55" */
export function bandText([low, high]: Band): string {
  return `${low}–${high}`;
}
