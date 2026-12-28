import type { ActivitySummary } from "../../types";
import { toIsoDate } from "../../utils/format";
import type { SessionKind } from "../../utils/planDay";
import { matchesText, runKind } from "../../utils/runKind";
import { addDays, longDate, shortDate, weekday } from "../dates";

/** What the run list is made of: its periods, its filters and its months. */

export type Period = "4w" | "3m" | "1y" | "all";
export type Kind = "all" | Extract<SessionKind, "long" | "quality" | "race">;

export const DEFAULT_PERIOD: Period = "3m";

export const PERIODS: { value: Period; label: string; words: string }[] = [
  { value: "4w", label: "4週", words: "この4週に" },
  { value: "3m", label: "3ヶ月", words: "この3ヶ月に" },
  { value: "1y", label: "1年", words: "この1年に" },
  { value: "all", label: "全期間", words: "全期間に" },
];

export const KINDS: { value: Kind; label: string }[] = [
  { value: "all", label: "すべて" },
  { value: "long", label: "ロング" },
  { value: "quality", label: "ポイント練" },
  { value: "race", label: "レース" },
];

/** The option an address names, or the default on anything else. */
export function optionOf<T extends string>(
  options: { value: T }[],
  raw: string | null,
  fallback: T,
): T {
  return options.find(({ value }) => value === raw)?.value ?? fallback;
}

/**
 * First day of a period that ends today; null for everything. The long ones
 * count calendar months, so every past month in the list is a whole one and
 * its total is the month's (#1878).
 */
export function periodStart(period: Period, today: Date): string | null {
  const [year, month] = [today.getFullYear(), today.getMonth()];
  switch (period) {
    case "4w":
      return toIsoDate(new Date(year, month, today.getDate() - 27));
    case "3m":
      return toIsoDate(new Date(year, month - 2, 1));
    case "1y":
      return toIsoDate(new Date(year, month - 11, 1));
    case "all":
      return null;
  }
}

/** "10月–12月" / "12/1–12/28": the days the page covers. */
export function periodText(
  period: Period,
  from: string | null,
  today: string,
): string {
  if (from == null) {
    return "これまでのラン";
  }
  if (period === "4w") {
    return `${shortDate(from)}–${shortDate(today)}`;
  }
  const start = `${Number(from.slice(5, 7))}月`;
  const end = `${Number(today.slice(5, 7))}月`;
  return from.slice(0, 4) === today.slice(0, 4)
    ? `${start}–${end}`
    : `${from.slice(0, 4)}年${start}–${end}`;
}

/** "10月11日", with the year when it is not this one. */
export function dayText(iso: string, today: string): string {
  return `${iso.slice(0, 4) === today.slice(0, 4) ? "" : `${iso.slice(0, 4)}年`}${longDate(iso)}`;
}

/** "12月" of a YYYY-MM, with the year when it is not this one. */
export function monthText(month: string, today: string): string {
  return `${month.slice(0, 4) === today.slice(0, 4) ? "" : `${month.slice(0, 4)}年`}${Number(month.slice(5, 7))}月`;
}

export function filterRuns(
  runs: ActivitySummary[],
  kind: Kind,
  text: string,
): ActivitySummary[] {
  return runs.filter(
    (run) =>
      (kind === "all" || runKind(run) === kind) && matchesText(run, text),
  );
}

export function sumKm(runs: ActivitySummary[]): number {
  return runs.reduce((sum, run) => sum + (run.total_distance_km ?? 0), 0);
}

/** "184.1", and "1,512" once the decimals no longer matter. */
export function kmText(km: number): string {
  return km >= 1000 ? Math.round(km).toLocaleString("en-US") : km.toFixed(1);
}

export interface RunGroup {
  /** YYYY-MM, or "4w" for the one block of four weeks. */
  key: string;
  title: string;
  /** The month is still running: its total is not the month's yet. */
  running: boolean;
  runs: ActivitySummary[];
}

/**
 * The runs under their months, in the order they came. Four weeks never line
 * up with months, so they stay one block with one total.
 */
export function groupRuns(
  runs: ActivitySummary[],
  period: Period,
  from: string | null,
  today: string,
): RunGroup[] {
  if (period === "4w") {
    return [
      {
        key: "4w",
        title: periodText(period, from, today),
        running: false,
        runs,
      },
    ];
  }
  const groups = new Map<string, RunGroup>();
  for (const run of runs) {
    const key = run.activity_date.slice(0, 7);
    const group = groups.get(key) ?? {
      key,
      title: monthText(key, today),
      running: key === today.slice(0, 7),
      runs: [],
    };
    group.runs.push(run);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** The Monday a day's week starts on: two runs of a week have the same. */
export function weekOf(iso: string): string {
  return addDays(iso, -((weekday(iso) + 6) % 7));
}

/** The run a period is remembered by; "" when there is nothing to compare. */
export function longestText(runs: ActivitySummary[], today: string): string {
  if (runs.length < 2 || sumKm(runs) === 0) {
    return "";
  }
  const longest = runs.reduce((best, run) =>
    (run.total_distance_km ?? 0) > (best.total_distance_km ?? 0) ? run : best,
  );
  const day = dayText(longest.activity_date, today);
  return `いちばん長いのは${day}の${kmText(longest.total_distance_km ?? 0)}km`;
}
