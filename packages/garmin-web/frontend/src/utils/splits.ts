import type {
  RunFlowData,
  SplitAnomaliesResponse,
} from "../types";
import { formatDistanceKmValue } from "./format";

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
