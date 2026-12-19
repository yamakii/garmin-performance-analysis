import type { RunFlowData, TimeSeriesResponse } from "../types";

/** A reading placed on the run's own axis: kilometres, or minutes elapsed. */
export type FlowPoint = [x: number, value: number | null];

/** "6:40" — seconds per kilometre as a pace, without its unit. */
export function formatPaceLabel(secondsPerKm: number): string {
  const total = Math.round(secondsPerKm);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** speed (m/s) -> pace (sec/km); null for non-positive speeds. */
export function speedToPace(value: number | null): number | null {
  return value == null || value <= 0 ? null : Math.round(1000 / value);
}

/**
 * Elapsed seconds -> kilometres, read off the segments' own ends.
 *
 * The readings carry a clock and no distance, while the steps are drawn on
 * distance. Going through the segments puts every reading inside the step it
 * was averaged into, which a second source of distance would not guarantee.
 */
function kmAt(flow: RunFlowData, seconds: number): number | null {
  const { segments } = flow;
  const last = segments[segments.length - 1];
  if (last == null || seconds > last.end_s) {
    return null;
  }
  let previous = { s: 0, km: 0 };
  for (const segment of segments) {
    for (const knot of [
      { s: segment.start_s, km: segment.start_km },
      { s: segment.end_s, km: segment.end_km },
    ]) {
      if (seconds <= knot.s) {
        const span = knot.s - previous.s;
        return span <= 0
          ? knot.km
          : previous.km +
              ((knot.km - previous.km) * (seconds - previous.s)) / span;
      }
      previous = knot;
    }
  }
  return null;
}

/**
 * One metric's readings on the run's axis; empty when it was not recorded.
 *
 * Speed comes back as pace, and a zero in a form or power series is a stop
 * rather than a reading, so it is a gap.
 */
export function rawPoints(
  flow: RunFlowData,
  series: TimeSeriesResponse | null,
  key: string,
): FlowPoint[] {
  const values = series?.metrics[key];
  if (series == null || values == null || values.every((v) => v == null)) {
    return [];
  }
  const base = series.timestamps[0] ?? 0;
  return series.timestamps.flatMap((timestamp, index): FlowPoint[] => {
    const seconds = timestamp - base;
    const x = flow.axis === "time" ? seconds / 60 : kmAt(flow, seconds);
    if (x == null) {
      return [];
    }
    const value = values[index] ?? null;
    if (key === "speed") {
      return [[x, speedToPace(value)]];
    }
    return [[x, key !== "elevation" && value === 0 ? null : value]];
  });
}

/** The mean reading inside each `[from, to]` span, null where there is none. */
export function segmentMeans(
  spans: [number, number][],
  points: FlowPoint[],
): (number | null)[] {
  return spans.map(([from, to]) => {
    const inside = points.flatMap(([x, value]) =>
      x >= from && x <= to && value != null ? [value] : [],
    );
    return inside.length === 0
      ? null
      : inside.reduce((sum, value) => sum + value, 0) / inside.length;
  });
}

/** The lowest and highest point of the course. */
export function elevationSpan(points: FlowPoint[]): { lo: number; hi: number } {
  const values = points.flatMap(([, value]) => (value == null ? [] : [value]));
  return values.length === 0
    ? { lo: 0, hi: 0 }
    : { lo: Math.min(...values), hi: Math.max(...values) };
}
