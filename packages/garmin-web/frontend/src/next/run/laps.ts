import type { RunFlowData, SplitRow, TimeSeriesResponse } from "../../types";
import { drawnSplitIndices } from "../../utils/splits";

/** The laps of a run and what is worked out from them. Pure functions. */

export interface Lap {
  index: number;
  km: number;
  startKm: number;
  endKm: number;
  startS: number;
  endS: number;
  pace: number | null;
  hr: number | null;
  maxHr: number | null;
  up: number | null;
  down: number | null;
  /** The figures the last column of the table can show, by key. */
  form: Record<FormKey, number | null>;
}

export type FormKey = "gct" | "cadence" | "power" | "vo" | "vr";

export const FORM_COLUMNS: {
  key: FormKey;
  label: string;
  unit: string;
  digits: number;
}[] = [
  { key: "gct", label: "接地", unit: "ms", digits: 0 },
  { key: "cadence", label: "ピッチ", unit: "", digits: 0 },
  { key: "power", label: "パワー", unit: "W", digits: 0 },
  { key: "vo", label: "上下動", unit: "cm", digits: 1 },
  { key: "vr", label: "上下動比", unit: "%", digits: 1 },
];

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** A zero from a sensor is a reading it did not take. */
function reading(value: unknown): number | null {
  const read = num(value);
  return read == null || read <= 0 ? null : read;
}

export function lapsOf(splits: SplitRow[]): Lap[] {
  let km = 0;
  let seconds = 0;
  return splits.map((split) => {
    const startKm = km;
    const startS = seconds;
    km += num(split.distance) ?? 0;
    seconds += num(split.duration_seconds) ?? 0;
    return {
      index: split.split_index,
      km: km - startKm,
      startKm,
      endKm: km,
      startS,
      endS: seconds,
      pace: reading(split.pace_seconds_per_km),
      hr: reading(split.heart_rate),
      maxHr: reading(split.max_heart_rate),
      up: num(split.elevation_gain),
      down: num(split.elevation_loss),
      form: {
        gct: reading(split.ground_contact_time),
        cadence: reading(split.cadence),
        power: reading(split.power),
        vo: reading(split.vertical_oscillation),
        vr: reading(split.vertical_ratio),
      },
    };
  });
}

/** Without a report to say which laps count, a shorter one is a lap press. */
const LEAST_LAP_KM = 0.1;

/**
 * The laps the figure and the table show: all of them but the few metres a lap
 * press leaves, by the report's own rule so that the two never differ from it.
 */
export function shownLaps(laps: Lap[], flow: RunFlowData | null): Lap[] {
  const drawn = drawnSplitIndices(flow);
  return drawn.size === 0
    ? laps.filter((lap) => lap.km >= LEAST_LAP_KM)
    : laps.filter((lap) => drawn.has(lap.index));
}

/** How far a lap may start from its own kilometre mark and still be named by it. */
const ON_MARK_KM = 0.05;

/** "3", or "2.4–3.4" when the lap number is not the kilometre. */
export function lapNames(laps: Lap[]): string[] {
  const onMarks = laps.every(
    (lap, at) =>
      Math.abs(lap.startKm - at) <= ON_MARK_KM * (at + 1) &&
      (at === laps.length - 1 || Math.abs(lap.km - 1) <= ON_MARK_KM),
  );
  return laps.map((lap, at) => {
    const whole = Math.abs(lap.km - 1) <= ON_MARK_KM;
    return onMarks && whole
      ? String(at + 1)
      : `${lap.startKm.toFixed(1)}–${lap.endKm.toFixed(1)}`;
  });
}

export interface Span {
  from: number;
  to: number;
}

/** Over the cap this long without a break is out of the plan (#1898). */
export const LONG_OVER_S = 180;
/** A longer hole between two readings is a pause, not time at the first one. */
const MAX_GAP_S = 10;

/** The stretches the heart rate stayed above `cap`, in seconds from the start. */
export function spansOver(
  series: TimeSeriesResponse | undefined,
  cap: number | null,
): Span[] {
  const rates = series?.metrics.heart_rate;
  if (series == null || rates == null || cap == null) {
    return [];
  }
  const { timestamps } = series;
  const spans: Span[] = [];
  let open: Span | null = null;
  for (let i = 0; i < timestamps.length - 1; i++) {
    const rate = rates[i];
    const from = timestamps[i] - timestamps[0];
    const gap = timestamps[i + 1] - timestamps[i];
    if (rate == null || rate <= cap) {
      open = null;
      continue;
    }
    if (open == null) {
      open = { from, to: from };
      spans.push(open);
    }
    open.to = from + Math.min(gap, MAX_GAP_S);
    if (gap > MAX_GAP_S) {
      open = null;
    }
  }
  return spans;
}

export function isLong({ from, to }: Span): boolean {
  return to - from >= LONG_OVER_S;
}

/** Time over the cap inside one lap, and whether a long stretch touches it. */
export function overInLap(
  spans: Span[],
  lap: { startS: number; endS: number },
): { seconds: number; long: boolean } {
  let seconds = 0;
  let long = false;
  for (const span of spans) {
    const inside =
      Math.min(span.to, lap.endS) - Math.max(span.from, lap.startS);
    if (inside > 0) {
      seconds += inside;
      long ||= isLong(span);
    }
  }
  return { seconds: Math.round(seconds), long };
}

export interface Leg {
  fromKm: number;
  toKm: number;
  pace: number;
  hr: number | null;
}

/** Kilometres a leg of the figure covers; null when the laps say enough. */
export function legLength(totalKm: number): number | null {
  if (totalKm > 32) {
    return 10;
  }
  return totalKm >= 15 ? 5 : totalKm >= 8 ? 2 : null;
}

/** Mean pace and heart rate per leg; a lap belongs where its middle lies. */
export function legsOf(laps: Lap[], legKm: number): Leg[] {
  const groups = new Map<number, Lap[]>();
  for (const lap of laps) {
    // A lap longer than the leg cannot be cut.
    if (lap.km > legKm || lap.pace == null) {
      return [];
    }
    const at = Math.floor((lap.startKm + lap.km / 2) / legKm);
    groups.set(at, [...(groups.get(at) ?? []), lap]);
  }
  return [...groups.values()].map((group) => {
    const km = group.reduce((sum, lap) => sum + lap.km, 0);
    const beats = group.filter((lap) => lap.hr != null);
    const beatSeconds = beats.reduce((sum, l) => sum + l.endS - l.startS, 0);
    return {
      fromKm: group[0].startKm,
      toKm: group[group.length - 1].endKm,
      pace: group.reduce((sum, lap) => sum + (lap.pace ?? 0) * lap.km, 0) / km,
      hr:
        beatSeconds === 0
          ? null
          : beats.reduce(
              (sum, l) => sum + (l.hr ?? 0) * (l.endS - l.startS),
              0,
            ) / beatSeconds,
    };
  });
}

/** Mean of the laps' paces over their distance. */
export function meanPace(laps: Lap[]): number | null {
  const timed = laps.filter((lap) => lap.pace != null && lap.km > 0);
  const km = timed.reduce((sum, lap) => sum + lap.km, 0);
  return km === 0
    ? null
    : timed.reduce((sum, lap) => sum + (lap.pace ?? 0) * lap.km, 0) / km;
}
