import type { MetricBaseline, WellnessBaselineDeviation } from "../types";
import { formatNumber } from "./formatNumber";

/**
 * Where a reading sits against the runner's own baseline: the marker and band
 * of a z-score track, and the words the pages use for the personal band.
 */

/** Japanese name per baseline metric, shared by every surface naming one. */
export const BASELINE_METRIC_LABELS: Record<MetricBaseline["metric"], string> = {
  hrv: "HRV",
  rhr: "安静時心拍",
  readiness: "準備度",
};

/** Half-width of the bar track, in percent of the track. */
const HALF_TRACK = 50;

/** z of this magnitude fills the half track; anything beyond is clamped. */
const Z_FULL_SCALE = 3;

/**
 * |z| at the edge of the "usual range" band drawn on a track.
 *
 * The track spans ±3σ, and the shaded band is the ±2σ the athlete's own
 * readings normally fall inside — without it the dot has a position but no
 * scale, and the reader cannot see where "unusual" starts (#1270).
 */
export const Z_BAND_EDGE = 2;

/** Which way a deviation points once the metric's polarity is applied. */
export type ZDirection = "favorable" | "unfavorable" | "neutral";

/**
 * The minimum a row needs to be placed on a track: how far out it is and which
 * way that is.
 */
export interface ZBarRow {
  z: number | null;
  direction: ZDirection;
}

/** Fixed row order: the two readings the morning turns on, then readiness. */
const ROW_ORDER: MetricBaseline["metric"][] = ["hrv", "rhr", "readiness"];

/**
 * Direction of a deviation given which side of the baseline is the bad one.
 *
 * `higherIsWorse` is the metric's polarity, not the sign of the reading: a
 * resting heart rate and a ground contact time are worse when high, a cadence
 * is worse when low, and both must end up on the same side of the track.
 */
export function zDirection(
  z: number | null,
  higherIsWorse: boolean,
): ZDirection {
  if (z == null || z === 0) {
    return "neutral";
  }
  return z > 0 === higherIsWorse ? "unfavorable" : "favorable";
}

/**
 * Where the usual-range band sits on the track, as CSS percentages.
 *
 * Fixed geometry: the track is ±3σ wide, so the ±2σ band always covers the
 * middle two thirds. It is returned rather than hard-coded in the markup so
 * the band and the dot can never be drawn to two different scales.
 */
export function zBandStyle(): { left: string; width: string } {
  const half = (Z_BAND_EDGE / Z_FULL_SCALE) * HALF_TRACK;
  return { left: `${percent(HALF_TRACK - half)}%`, width: `${percent(2 * half)}%` };
}

/**
 * Where one reading's marker sits on the track, as a CSS percentage.
 *
 * A bar growing from the centre says "how far out" twice — with its width and
 * with its end — and reads as a quantity the metric does not have. A single
 * mark at the reading's position says it once, and lands on the band drawn by
 * `zBandStyle` so the reader can see which side of the range it fell on.
 * Returns null for a row with no z: an unmeasured metric gets no marker.
 */
export function zDotStyle(row: ZBarRow): { left: string } | null {
  if (row.z == null) {
    return null;
  }
  const magnitude = Math.min(Math.abs(row.z), Z_FULL_SCALE);
  const offset =
    row.direction === "neutral" ? 0 : (magnitude / Z_FULL_SCALE) * HALF_TRACK;
  const left =
    row.direction === "favorable" ? HALF_TRACK - offset : HALF_TRACK + offset;
  return { left: `${percent(left)}%` };
}

/** Two decimals at most, and never the float noise of 1.8 / 3 * 50. */
function percent(value: number): string {
  return String(Number(value.toFixed(2)));
}

/**
 * "55–65" — one metric's personal band (mean ± σ) as the vitals rows state it,
 * or null when the baseline has not been built yet.
 */
export function baselineBand(metric: MetricBaseline | null): string | null {
  if (metric?.mean == null || metric.std == null) {
    return null;
  }
  return `${formatNumber(metric.mean - metric.std, 0)}–${formatNumber(
    metric.mean + metric.std,
    0,
  )}`;
}

/**
 * "いつもは 55–65" / "いつもの 55–65 より低い" — the personal band under a
 * reading, in the words both vitals rows use (#1837). null without a band.
 */
export function usualNote(metric: MetricBaseline | null): string | null {
  const band = baselineBand(metric);
  if (band == null || metric == null) {
    return null;
  }
  if (metric.adverse !== true) {
    return `いつもは ${band}`;
  }
  const side =
    metric.today != null && metric.mean != null
      ? metric.today > metric.mean
        ? "より高い"
        : "より低い"
      : "の外";
  return `いつもの ${band} ${side}`;
}

/** The metrics whose deviation is flagged adverse, in display order. */
export function adverseMetricLabels(
  data: WellnessBaselineDeviation | null,
): string[] {
  if (data == null) {
    return [];
  }
  return ROW_ORDER.filter((key) => data[key].adverse === true).map(
    (key) => BASELINE_METRIC_LABELS[key],
  );
}

/**
 * The line under the HRV reading, shared by the home and condition pages.
 *
 * いつもの is the personal band's word and follows `adverse` alone. Garmin
 * keeps a baseline of its own that can disagree with it, so a streak below
 * that one is named as Garmin's instead of borrowing the word (#1758).
 */
export function hrvNote(
  metric: MetricBaseline | null,
  hrv: { hrv_below_baseline_days: number; under_recovery: boolean } | null,
): { note: string; warn: boolean } {
  const usual = usualNote(metric);
  const adverse = metric?.adverse === true;
  const daysBelow = hrv?.hrv_below_baseline_days ?? 0;
  const garminLow = hrv?.under_recovery === true || daysBelow > 0;
  const parts: string[] = [];
  if (usual != null) {
    parts.push(usual);
  }
  if (garminLow) {
    parts.push(
      daysBelow > 0 ? `Garmin基準割れ ${daysBelow}日連続` : "Garmin基準割れ",
    );
  }
  return {
    note: parts.length > 0 ? parts.join(" · ") : "基準データなし",
    warn: adverse || garminLow,
  };
}
