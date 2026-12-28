import type { RunFlowData } from "../../types";
import type { FlowPoint } from "../../utils/runFlowSeries";
import { isLong, type Lap, type Span } from "./laps";

/** One thing the figure can be read by: a kilometre, or a step of a session. */
export interface Stretch {
  /** "3km目", "1本目" */
  name: string;
  /** Ends on the axis: kilometres, or minutes. */
  from: number;
  to: number;
  pace: number | null;
  hr: number | null;
  /** What the figure has no line for, in words. */
  extras: string[];
  /** A rep of a set, against the steps around it. */
  rep: boolean;
}

/** Seconds into the run → its place on the axis. */
export function axisAt(
  flow: RunFlowData | null,
  laps: Lap[],
  seconds: number,
): number {
  if (flow?.axis === "time") {
    return seconds / 60;
  }
  const lap = laps.find(({ endS }) => seconds <= endS) ?? laps.at(-1);
  if (lap == null) {
    return 0;
  }
  const share = (seconds - lap.startS) / (lap.endS - lap.startS || 1);
  return lap.startKm + Math.min(1, Math.max(0, share)) * lap.km;
}

export interface OverStretch {
  from: number;
  to: number;
  seconds: number;
}

/** The stretches drawn red: over the cap for three minutes or more. */
export function longOver(
  spans: Span[],
  flow: RunFlowData | null,
  laps: Lap[],
): OverStretch[] {
  return spans.filter(isLong).map(({ from, to }) => ({
    from: axisAt(flow, laps, from),
    to: axisAt(flow, laps, to),
    seconds: to - from,
  }));
}

/** Each reading averaged with those within `reach` of it on the axis. */
export function smoothed(points: FlowPoint[], reach: number): FlowPoint[] {
  return points.map(([at, value], here) => {
    if (value == null) {
      return [at, null];
    }
    let sum = value;
    let count = 1;
    // Outwards until the reach ends; a hole ends it too.
    for (const step of [-1, 1]) {
      for (let i = here + step; i >= 0 && i < points.length; i += step) {
        const [other, read] = points[i];
        if (read == null || Math.abs(other - at) > reach) {
          break;
        }
        sum += read;
        count += 1;
      }
    }
    return [at, sum / count];
  });
}

/** Round marks inside [min, max], four at most. */
export function marks(min: number, max: number, steps: number[]): number[] {
  const step =
    steps.find((size) => (max - min) / size <= 4) ?? steps[steps.length - 1];
  const found: number[] = [];
  for (let at = Math.ceil(min / step) * step; at <= max; at += step) {
    found.push(at);
  }
  return found;
}

/** [min, max] of the values, widened evenly to at least `least`. */
export function domain(
  values: (number | null)[],
  least: number,
): [number, number] | null {
  const read = values.filter((value) => value != null);
  if (read.length === 0) {
    return null;
  }
  const min = Math.min(...read);
  const max = Math.max(...read);
  const pad = Math.max((max - min) * 0.08, (least - (max - min)) / 2, 0);
  return [min - pad, max + pad];
}
