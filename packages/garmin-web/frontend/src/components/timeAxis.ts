import { X_AXIS_STYLE } from "./chartTheme";

/**
 * The x axis of a series measured on irregular days (#1768).
 *
 * A category axis puts every reading the same distance from the next, so a
 * fortnight without a weigh-in looks like one day. These helpers place the
 * readings on real dates, and put the ticks where a reader looks for them:
 * on Mondays for a window of weeks, on the first of the month for longer ones.
 */

const DAY_MS = 86_400_000;

/** Week labels that fit a phone-width plot without touching. */
const MAX_WEEK_LABELS = 5;

/** Local midnight of an ISO day, as a timestamp. */
export function dayTime(iso: string): number {
  return new Date(`${iso.slice(0, 10)}T00:00:00`).getTime();
}

/** "12/7" */
export function shortDay(value: number | string): string {
  const date = new Date(typeof value === "string" ? dayTime(value) : value);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

/** Month labels that fit a phone-width plot without touching. */
const MAX_MONTH_LABELS = 7;

/** Months since year 0, so a step counts across New Year. */
function monthIndex(value: number): number {
  const date = new Date(value);
  return date.getFullYear() * 12 + date.getMonth();
}

/**
 * Months between two labels of a span from `from` to `to`: the smallest even
 * step that keeps the labels readable. A year is labelled every other month, a
 * decade every other January. `maxLabels` is for plots narrower than a phone.
 */
export function monthStep(
  from: string,
  to: string,
  maxLabels = MAX_MONTH_LABELS,
): number {
  const months = monthIndex(dayTime(to)) - monthIndex(dayTime(from)) + 1;
  return (
    [1, 2, 3, 6, 12, 24, 36].find(
      (step) => months / step <= maxLabels,
    ) ?? 60
  );
}

/** Does the month of `value` carry a label at this step? */
export function isLabelledMonth(value: number, step: number): boolean {
  return monthIndex(value) % step === 0;
}

/** "12月", "26/1月" in January, "2026年" when only Januaries are labelled. */
export function monthLabel(value: number, step = 1): string {
  const date = new Date(value);
  if (step >= 12) {
    return `${date.getFullYear()}年`;
  }
  const month = `${date.getMonth() + 1}月`;
  return date.getMonth() === 0
    ? `${String(date.getFullYear()).slice(2)}/${month}`
    : month;
}

/** Every Monday from `from` to `to`, both ISO days. */
export function mondaysBetween(from: string, to: string): number[] {
  const day = new Date(dayTime(from));
  day.setDate(day.getDate() + ((8 - day.getDay()) % 7));
  const ticks: number[] = [];
  while (day.getTime() <= dayTime(to)) {
    ticks.push(day.getTime());
    day.setDate(day.getDate() + 7);
  }
  return ticks;
}

/** The first of every month from `from` to `to`, both ISO days. */
export function monthStartsBetween(from: string, to: string): number[] {
  const start = new Date(dayTime(from));
  const day = new Date(start.getFullYear(), start.getMonth(), 1);
  if (day.getTime() < start.getTime()) {
    day.setMonth(day.getMonth() + 1);
  }
  const ticks: number[] = [];
  while (day.getTime() <= dayTime(to)) {
    ticks.push(day.getTime());
    day.setMonth(day.getMonth() + 1);
  }
  return ticks;
}

/**
 * Every nth week, counted back from the latest, so that at most
 * {@link MAX_WEEK_LABELS} remain. ECharts' own `hideOverlap` drops whichever
 * labels collide and leaves uneven steps between the rest.
 */
function thinned(weeks: number[]): number[] {
  const every = Math.ceil(weeks.length / MAX_WEEK_LABELS);
  return weeks.filter((_, index) => (weeks.length - 1 - index) % every === 0);
}

/**
 * ECharts options of a date axis from `from` to `to`. `padDays` of room on
 * each side keep the first and last marks from being cut by the plot's edge.
 */
export function dateAxis(
  from: string,
  to: string,
  ticks: "week" | "month",
  padDays = 1,
  maxLabels = MAX_MONTH_LABELS,
) {
  const step = monthStep(from, to, maxLabels);
  const months =
    ticks === "month"
      ? monthStartsBetween(from, to).filter((m) => isLabelledMonth(m, step))
      : [];
  // A few weeks inside one month hold no month start: label the days instead
  // of leaving the axis without a date.
  const byMonth = months.length > 0;
  const weeks = byMonth ? [] : thinned(mondaysBetween(from, to));
  const values = byMonth ? months : weeks.length > 0 ? weeks : [dayTime(to)];
  return {
    type: "time" as const,
    min: dayTime(from) - padDays * DAY_MS,
    max: dayTime(to) + padDays * DAY_MS,
    ...X_AXIS_STYLE,
    axisLabel: {
      ...X_AXIS_STYLE.axisLabel,
      customValues: values,
      formatter: (value: number) =>
        byMonth ? monthLabel(value, step) : shortDay(value),
    },
  };
}
