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

/**
 * {@link isAdverse} for one reading of the series. The morning the server
 * judged keeps the server's own `adverse`: the served mean and σ are rounded,
 * so recomputing it can call a reading fine that the sentence calls out.
 */
export function isAdverseReading(
  reading: Reading,
  band: Band | null,
  adverse: "above" | "below",
  judged: JudgedMorning | null,
): boolean {
  return judged != null && reading.date === judged.date && reading.value != null
    ? judged.adverse
    : isAdverse(reading.value, band, adverse);
}

/** The server's verdict on one metric's latest morning. */
export interface JudgedMorning {
  date: string;
  adverse: boolean;
}

export function judgedMorning(
  baseline: WellnessBaselineDeviation | null | undefined,
  metric: "rhr" | "hrv",
): JudgedMorning | null {
  if (baseline?.date == null || bandOf(baseline[metric]) == null) {
    return null;
  }
  return { date: baseline.date, adverse: baseline[metric].adverse };
}

/**
 * Why the band is or is not drawn, one sentence per reason. The server serves
 * no mean for a morning without a reading, however long the history is, so a
 * missing band is not the same as a baseline that does not exist yet. Empty
 * while the baseline is loading or failed: the caller reports those.
 */
export function bandNote(
  baseline: WellnessBaselineDeviation | null | undefined,
  today: Date = new Date(),
): string {
  if (baseline == null) {
    return "";
  }
  const metrics = [
    { name: "安静時心拍", metric: baseline.rhr },
    { name: "HRV", metric: baseline.hrv },
  ];
  const missing = metrics.filter(({ metric }) => bandOf(metric) == null);
  const names = (list: typeof metrics) => list.map((m) => m.name).join("と");
  const unread = missing.filter(
    ({ metric }) => metric.today == null && metric.n > 0,
  );
  const unformed = missing.filter((m) => !unread.includes(m));
  const morning =
    baseline.date == null ? "最新の朝" : morningOf(baseline.date, today);
  return [
    ...(missing.length < metrics.length
      ? ["基準の範囲は、直近30日の平均±標準偏差です。"]
      : []),
    ...(unread.length > 0
      ? [
          `${names(unread)}は${morning}の記録が無いので、範囲を描いていません。`,
        ]
      : []),
    ...(unformed.length > 0
      ? [`${names(unformed)}は個人の基準がまだ無いので、範囲を描いていません。`]
      : []),
  ].join("");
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
