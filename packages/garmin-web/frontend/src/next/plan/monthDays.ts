import type {
  ActivitySummary,
  LadderStep,
  MonthPlan,
  PlanWeek,
} from "../../types";
import {
  dayEntries,
  distanceRun,
  ladderStepOn,
  mainRun,
  type DayEntry,
  type SessionKind,
} from "../../utils/planDay";
import type { MonthSummary } from "../../utils/planSummary";
import { runKind, runLabel } from "../../utils/runKind";
import { fillWeeks } from "../../utils/week";
import { kmOf } from "../home/days";
import { WIDE_SPACE } from "../parts";
import { askedInMinutes, weekRows } from "../week/sessions";

/** How a day is drawn. */
export type DayLook =
  | "race"
  | "key"
  | "easy"
  | "changed"
  | "missed"
  | "race-ahead"
  | "ahead"
  | "none";

export interface MonthDay {
  date: string;
  look: DayLook;
  /** Run that day, or asked for while it is still to come. */
  km: number;
  /** Set in minutes, so `km` is worked out from the easy pace. */
  estimated: boolean;
  /** What the main run was; "" on a day without one. */
  name: string;
  /** The day in words, one part per session; its text opens the run. */
  parts: { text: string; notes: string[]; activityId: number | null }[];
}

export interface MonthWeek {
  week: PlanWeek;
  days: MonthDay[];
  /** Run in the week, in km. */
  km: number;
}

type Runs = Map<number, ActivitySummary>;

const LOOKS: Record<SessionKind, DayLook> = {
  race: "race",
  long: "key",
  quality: "key",
  easy: "easy",
  other: "easy",
};

/**
 * A run nobody prescribed is just "ラン" in the plan. The list of runs knows
 * more: the race it was, or the kind its data says.
 */
function runOf(
  entry: DayEntry,
  runs: Runs,
): { name: string; look: DayLook } {
  const unasked = entry.key.startsWith("a");
  if (entry.changedFrom != null && !unasked) {
    return { name: "変更", look: "changed" };
  }
  const known =
    entry.activity == null ? undefined : runs.get(entry.activity.activity_id);
  if (known?.race_name != null) {
    return { name: "レース", look: "race" };
  }
  return unasked && known != null
    ? { name: runLabel(known), look: LOOKS[runKind(known)] }
    : { name: entry.name, look: LOOKS[entry.kind] };
}

function dayOf(
  week: PlanWeek,
  index: number,
  todayIso: string,
  runs: Runs,
  pace: number | null,
): MonthDay {
  const day = week.days[index];
  const ladder = (date: string): LadderStep | null =>
    ladderStepOn(week, date, todayIso);
  const entries = dayEntries(day, todayIso, ladder(day.date));
  const parts = weekRows([day], todayIso, ladder).map((row) => {
    const known = row.activityId == null ? null : runs.get(row.activityId);
    const label =
      known?.race_name ??
      (row.name === "ラン" && known != null ? runLabel(known) : row.name);
    // The coach's reasons for a session belong to the week's table.
    const tells =
      row.activityId != null ||
      row.dropped ||
      row.note === "記録なし" ||
      row.note.startsWith("予定は");
    return {
      activityId: row.activityId,
      text: `${label} ${row.amount}`.trim(),
      notes: [
        row.hr === "" ? "" : `心拍${row.hr}`,
        ...(tells ? row.note.split(WIDE_SPACE) : []),
      ].filter((part) => part !== ""),
    };
  });
  const blank = { date: day.date, parts, name: "", km: 0, estimated: false };
  const main = mainRun(entries);
  if (main != null) {
    const run = runOf(main, runs);
    // The jog to the start does not make a long run or a race longer.
    const alone = run.look === "key" || run.look === "race";
    return {
      ...blank,
      ...run,
      km: alone
        ? (main.activity?.total_distance_km ?? 0)
        : distanceRun([day]),
    };
  }
  const open = entries.filter((entry) => entry.ahead);
  if (open.length > 0) {
    const race = open.some((entry) => entry.kind === "race");
    return {
      ...blank,
      look: race ? "race-ahead" : "ahead",
      name: open[0].name,
      estimated: open.some((entry) => askedInMinutes(entry.target)),
      km: open.reduce((sum, entry) => sum + kmOf(entry.target, pace), 0),
    };
  }
  // Asked to run, and nothing was recorded. A dropped strength session is not
  // a missed run; it is counted in the sentence below the figure.
  const missed = entries.find(
    (entry) =>
      !entry.rest &&
      (entry.kind !== "other" || entry.changedFrom != null),
  );
  return missed == null
    ? { ...blank, look: "none" }
    : {
        ...blank,
        look: "missed",
        name: missed.changedFrom != null ? "変更" : "",
      };
}

export function monthWeeks(
  plan: MonthPlan,
  todayIso: string,
  runs: ActivitySummary[],
  pace: number | null,
): MonthWeek[] {
  const known: Runs = new Map(runs.map((run) => [run.activity_id, run]));
  return fillWeeks(plan).map((week) => ({
    week,
    days: week.days.map((_, index) => dayOf(week, index, todayIso, known, pace)),
    km: distanceRun(week.days),
  }));
}

/** What became of the month, in one paragraph; "" for a month without either. */
export function monthText(summary: MonthSummary): string {
  const { runsSettled, runsDone, runsReplaced, skippedOther } = summary;
  return [
    ...(summary.actualKm > 0
      ? [
          summary.isCurrent
            ? `ここまで${summary.actualKm.toFixed(1)}km。`
            : `合わせて${summary.actualKm.toFixed(1)}km。`,
        ]
      : []),
    ...(runsSettled > 0
      ? [
          `予定したラン${runsSettled}本のうち${runsDone}本を走${
            runsReplaced > 0
              ? `り、うち${runsReplaced}本は中身を変えました。`
              : "りました。"
          }`,
        ]
      : []),
    ...(skippedOther > 0 ? [`ほかに筋トレなどを${skippedOther}回休みました。`] : []),
  ].join("");
}
