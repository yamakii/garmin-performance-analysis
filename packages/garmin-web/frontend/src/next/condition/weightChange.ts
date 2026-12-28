import {
  kgReadings,
  type KgReading,
} from "../../pages/trends/bodyCompositionSeries";
import type { BodyCompositionSeriesPoint } from "../../types";
import { addDays } from "../dates";

/** Both ends of the comparison are this long, so one day's water evens out. */
const WINDOW_DAYS = 14;
/** Fewest weigh-ins a mean may stand on. */
const MIN_READINGS = 3;
/**
 * A smaller difference reads as "about the same": water moves a
 * weigh-in by a kilogram or so, and a mean of a handful still by about this.
 */
const MIN_CHANGE_KG = 0.5;
/** Same share as the server's LEAN_LOSS_WARNING_RATIO. */
const LEAN_LOSS_WARNING_RATIO = 0.4;

export interface MassChange {
  label: string;
  /** Mean of the first two weeks and of the last two, in kg to one decimal. */
  before: number;
  after: number;
}

export interface WeightChange {
  /** First and last day of the two windows. */
  from: string;
  fromEnd: string;
  toStart: string;
  to: string;
  weight: MassChange;
  /** 体脂肪 and 除脂肪, where both ends have enough readings. */
  parts: MassChange[];
  /** More than 40% of the lost weight is lean mass. */
  leanLoss: boolean;
}

function mean(readings: KgReading[], from: string, to: string): number | null {
  const inside = readings.filter(({ date }) => from <= date && date <= to);
  if (inside.length < MIN_READINGS) {
    return null;
  }
  const sum = inside.reduce((total, { kg }) => total + kg, 0);
  return Math.round((sum / inside.length) * 10) / 10;
}

/** The change as shown: the difference of the two rounded means. */
export function deltaKg({ before, after }: MassChange): number {
  return Math.round((after - before) * 10) / 10;
}

export function hasMoved(change: MassChange): boolean {
  return Math.abs(deltaKg(change)) >= MIN_CHANGE_KG;
}

/**
 * The first two weeks of weigh-ins against the last two.
 *
 * Null when the windows would overlap, or when either holds too few weigh-ins.
 */
export function weightChange(
  series: BodyCompositionSeriesPoint[],
): WeightChange | null {
  const weight = kgReadings(series, "weight_kg");
  if (weight.length === 0) {
    return null;
  }
  const from = weight[0].date;
  const to = weight[weight.length - 1].date;
  const fromEnd = addDays(from, WINDOW_DAYS - 1);
  const toStart = addDays(to, 1 - WINDOW_DAYS);
  if (toStart <= fromEnd) {
    return null;
  }
  const change = (label: string, readings: KgReading[]): MassChange[] => {
    const before = mean(readings, from, fromEnd);
    const after = mean(readings, toStart, to);
    return before != null && after != null ? [{ label, before, after }] : [];
  };
  const [total] = change("体重", weight);
  if (total == null) {
    return null;
  }
  const lean = change("除脂肪", kgReadings(series, "lean_mass"));
  const lost = -deltaKg(total);
  return {
    from,
    fromEnd,
    toStart,
    to,
    weight: total,
    parts: [...change("体脂肪", kgReadings(series, "fat_mass")), ...lean],
    leanLoss:
      hasMoved(total) &&
      lost > 0 &&
      lean.some((part) => -deltaKg(part) / lost > LEAN_LOSS_WARNING_RATIO),
  };
}
