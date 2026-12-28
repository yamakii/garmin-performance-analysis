import {
  monthsBetween,
  type Period,
} from "../../pages/trends/performanceSeries";
import { addDays, daysBetween, longDate } from "../dates";
import { round } from "../figure/scale";

/**
 * The month axis every figure of the page stands on (#1899).
 *
 * It is cut into whole months, or whole years over the whole record: a month's
 * total under half a month's width would read as a small month. The running
 * month keeps its full width, so what is still to come shows as empty.
 */

export interface AxisColumn {
  /** "YYYY-MM", or "YYYY" when a column is a year. */
  key: string;
  /** First and last day. */
  from: string;
  to: string;
}

export interface MonthAxis {
  from: string;
  to: string;
  today: string;
  columns: AxisColumn[];
  /** Columns are years; the bars of the distance are months then, not weeks. */
  byYear: boolean;
}

/** "2026-01" moved by whole months. */
export function addMonths(month: string, by: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

function monthColumn(month: string): AxisColumn {
  return {
    key: month,
    from: `${month}-01`,
    to: addDays(`${addMonths(month, 1)}-01`, -1),
  };
}

/** `first` is the oldest day on record. */
export function monthAxis(
  period: Period,
  today: string,
  first: string | null,
): MonthAxis {
  const month = today.slice(0, 7);
  const opening = addMonths(month, period === "half" ? -5 : -11);
  const byYear =
    period === "all" && first != null && first.slice(0, 7) < opening;
  const columns = byYear
    ? Array.from(
        { length: Number(today.slice(0, 4)) - Number(first.slice(0, 4)) + 1 },
        (_, index) => {
          const key = String(Number(first.slice(0, 4)) + index);
          return { key, from: `${key}-01-01`, to: `${key}-12-31` };
        },
      )
    : monthsBetween(`${opening}-01`, today).map(monthColumn);
  return {
    from: columns[0].from,
    to: columns[columns.length - 1].to,
    today,
    columns,
    byYear,
  };
}

/** Where a day begins, in px; the day after the last one is the right edge. */
export function dayLeft(axis: MonthAxis, day: string, width: number): number {
  return (
    (daysBetween(axis.from, day) / (daysBetween(axis.from, axis.to) + 1)) * width
  );
}

/** The middle of a day, or of a stretch of days, kept inside the axis. */
export function middle(
  axis: MonthAxis,
  from: string,
  to: string,
  width: number,
): number {
  const left = Math.max(0, dayLeft(axis, from, width));
  return (left + Math.min(width, dayLeft(axis, addDays(to, 1), width))) / 2;
}

/** On the axis, and not after today. */
export function onAxis({ from, today }: MonthAxis, day: string): boolean {
  return day >= from && day <= today;
}

export function columnOf(axis: MonthAxis, day: string): AxisColumn | null {
  return axis.columns.find(({ from, to }) => from <= day && day <= to) ?? null;
}

/** "12月", or "2026年". */
export function columnName(key: string): string {
  return key.length === 4 ? `${key}年` : `${Number(key.slice(5, 7))}月`;
}

/** "2024年", or nothing for a day of this year. */
export function yearOf(day: string, today: string): string {
  return day.slice(0, 4) === today.slice(0, 4) ? "" : `${day.slice(0, 4)}年`;
}

/** "3月5日", with its year when that is not this one. */
export function datedDay(day: string, today: string): string {
  return `${yearOf(day, today)}${longDate(day)}`;
}

/** Left edge and width of the bar over some days, clipped to the axis. */
export function barBox(
  axis: MonthAxis,
  from: string,
  to: string,
  width: number,
): { x: number; width: number } {
  const left = Math.max(0, dayLeft(axis, from, width));
  const right = Math.min(width, dayLeft(axis, addDays(to, 1), width));
  const gap = Math.min(1.5, (right - left) * 0.22);
  return { x: round(left + gap / 2), width: round(Math.max(0.5, right - left - gap)) };
}

/** Ticks on round numbers, three or four of them. */
export function roundTicks([low, high]: [number, number]): number[] {
  const raw = (high - low) / 3;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((m) => m * power >= raw) ?? 10) * power;
  const first = Math.ceil(low / step);
  return Array.from(
    { length: Math.floor(high / step) - first + 1 },
    (_, index) => (first + index) * step,
  );
}
