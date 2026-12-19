import type {
  RunFlowData,
  SplitAnomaliesResponse,
  SplitRow,
} from "../types";
import { formatDistanceKmValue } from "./format";

/**
 * Splits shorter than this are lap-press fragments, not real kilometers: a
 * 5-11 m "split" reports an artifact pace (e.g. 4:04/km) that sits at the fast
 * extreme and would flatten every other bar (#873). They are excluded from the
 * normalization population and get no bar of their own.
 */
export const BAR_MIN_SPLIT_KM = 0.4;

/** Shortest bar, in percent — a floor so the extreme row still reads as a bar. */
const BAR_MIN_PCT = 12;

export interface BarScale {
  min: number;
  max: number;
}

/** Min/max of a split column over real (non-fragment) splits, or null. */
export function splitBarScale(
  splits: SplitRow[],
  key: "pace_seconds_per_km" | "heart_rate",
): BarScale | null {
  const values = splits
    .filter(
      (split) =>
        typeof split.distance === "number" &&
        split.distance >= BAR_MIN_SPLIT_KM,
    )
    .map((split) => split[key])
    .filter(
      (value): value is number =>
        typeof value === "number" && Number.isFinite(value) && value > 0,
    );
  if (values.length < 2) {
    return null;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  // A flat column carries no comparison, so it gets no bars at all.
  return max > min ? { min, max } : null;
}

/**
 * Bar width for one cell, or null when it should render bare.
 *
 * `invert` maps the smaller value to the longer bar, which is what pace needs:
 * faster is better, so the fastest split should read as the longest bar.
 */
export function barWidthPct(
  value: number | null,
  scale: BarScale | null,
  invert: boolean,
): number | null {
  if (scale == null || typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  const clamped = Math.min(scale.max, Math.max(scale.min, value));
  const position = (clamped - scale.min) / (scale.max - scale.min);
  const ratio = invert ? 1 - position : position;
  return BAR_MIN_PCT + ratio * (100 - BAR_MIN_PCT);
}

/** The lap numbers the report drew a segment for, in run order. */
export function drawnSplitIndices(flow: RunFlowData | null): Set<number> {
  const drawn = new Set<number>();
  for (const segment of flow?.segments ?? []) {
    for (let lap = segment.split_from; lap <= segment.split_to; lap += 1) {
      drawn.add(lap);
    }
  }
  return drawn;
}

/** Step short name per lap number, for the 区間 column of the raw table. */
export function stepLabels(flow: RunFlowData | null): Map<number, string> {
  const labels = new Map<number, string>();
  for (const step of flow?.steps ?? []) {
    for (let lap = step.split_from; lap <= step.split_to; lap += 1) {
      labels.set(lap, step.short_ja);
    }
  }
  return labels;
}

/**
 * "端数スプリット 2 本（計 0.06 km）は、図と表から除いています。距離の位置には数えています。"
 *
 * A lap press leaves a 5-11 m "split" whose pace is a measurement artifact, so
 * it is neither drawn nor listed — but it is part of the run, and the scenes
 * are positioned with it counted. Saying so is cheaper than letting the reader
 * find a missing lap number (#1269).
 */
export function fragmentNote(flow: RunFlowData | null): string | null {
  const fragments = flow?.fragments;
  if (fragments == null || fragments.count === 0) {
    return null;
  }
  return `端数スプリット ${fragments.count} 本（計 ${formatDistanceKmValue(
    fragments.distance_km,
  )} km）は、図と表から除いています。距離の位置には数えています。`;
}

/**
 * Splits worth the reader's eye, keyed to the metrics that moved (#1132).
 *
 * Only *material* anomalies (identifiable cause, |z| > 3.5) tint a row — the
 * detector's low-severity spikes fire at their chance base rate even on healthy
 * form, so highlighting them would tint half the table. A missing or failed
 * response yields an empty map: a table with nothing to highlight is the normal
 * case, not an error.
 */
export function flaggedSplitMetrics(
  anomalies: SplitAnomaliesResponse | undefined,
): Map<number, string[]> {
  const flagged = new Map<number, string[]>();
  for (const split of anomalies?.splits ?? []) {
    if (split.material > 0) {
      flagged.set(split.split_index, split.metrics);
    }
  }
  return flagged;
}

/** A lap this far from a whole kilometre puts the next one off the marks. */
const FULL_KM_TOLERANCE = 0.05;

/**
 * Where each lap was run ("1.6–2.6"), or null when the lap number already says
 * it: every lap starts at its own kilometre mark.
 *
 * One manual lap press puts every later number off by one, and the table sits
 * under a chart whose axis is the road (#1268, #1766).
 */
export function lapPositions(
  flow: RunFlowData | null,
): Map<number, string> | null {
  const segments = flow?.segments ?? [];
  const onMarks = segments.every(
    (segment) =>
      Math.abs(segment.start_km - (segment.split_from - 1)) <=
      FULL_KM_TOLERANCE * segment.split_from,
  );
  if (onMarks) {
    return null;
  }
  return new Map(
    segments.map((segment) => [
      segment.split_from,
      `${segment.start_km.toFixed(1)}–${segment.end_km.toFixed(1)}`,
    ]),
  );
}
