import type { MonthPlan, TrainingBlock } from "../types";
import {
  type NextLong,
  distanceRun,
  isRun,
  nextLongRun,
  plannedRuns,
  wasRun,
} from "./planDay";
import { phaseLabel, shortDate } from "./planLabels";

/**
 * The month's opening sentence and its four numbers, as data (#1119, recounted
 * in #1761).
 *
 * It lives here rather than in the page so the wording is unit-testable
 * without rendering, the same rule `utils/verdict.ts` follows for the home page
 * (#1117).
 *
 * There is no "planned km": most easy days are prescribed in minutes, so the
 * sum would count them as 0km and the month would always look overrun.
 */
export interface MonthSummary {
  /** Display label of the block the month sits in ("ビルド"), null when none. */
  phase: string | null;
  /** 1-based week of that block, null when no block covers the month. */
  weekIndex: number | null;
  /** How many weeks the block spans. */
  weekTotal: number | null;
  /** True when today falls inside the month on screen. */
  isCurrent: boolean;
  /** Prescription rows of any type inside the month. */
  prescribed: number;
  /** Prescribed runs that were run, as written or in another form. */
  runsDone: number;
  /** Prescribed runs whose outcome is known. */
  runsSettled: number;
  /** Runs among `runsDone` whose content was changed. */
  runsReplaced: number;
  /** Settled runs that did not happen, whatever took their place. */
  skippedRuns: number;
  /** Strength and cross sessions that were not done. */
  skippedOther: number;
  /** Sum of what was actually run inside the month, in km. */
  actualKm: number;
  /** Null for any month but the current one, where "next" means nothing. */
  nextLong: NextLong | null;
}

const DAY_MS = 86_400_000;

/** UTC epoch of a `YYYY-MM-DD` day; null when it is not a calendar day. */
function utcDay(iso: string | null | undefined): number | null {
  const match = iso != null ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
  return match == null
    ? null
    : Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** The block covering `anchor`, else the first one overlapping the month. */
function blockFor(
  blocks: TrainingBlock[],
  anchor: string,
  monthStart: string,
  monthEnd: string,
): TrainingBlock | null {
  const covers = (block: TrainingBlock, from: string, to: string) => {
    const start = block.start_date ?? from;
    const end = block.end_date ?? to;
    return start <= to && from <= end;
  };
  return (
    blocks.find((block) => covers(block, anchor, anchor)) ??
    blocks.find((block) => covers(block, monthStart, monthEnd)) ??
    null
  );
}

/**
 * Where the month sits in its block, and how much of it happened.
 *
 * Counting runs over the days inside the month only: a grid row that reaches
 * into the neighbouring month is geometry, not this month's workload. Rest
 * days are not counted at all, since a day off is not a session completed.
 */
export function monthSummary(
  plan: MonthPlan,
  todayIso: string,
  nextMonth: MonthPlan | null = null,
): MonthSummary {
  const monthStart = `${plan.month}-01`;
  const monthEnd = `${plan.month}-31`;
  const isCurrent = todayIso >= monthStart && todayIso <= monthEnd;
  // A month the reader navigated to is anchored to its own first day, so the
  // phase clause describes the month on screen rather than today's block.
  const anchor = isCurrent ? todayIso : monthStart;

  const days = plan.weeks
    .flatMap((week) => week.days)
    .filter((day) => day.in_month);
  const rows = days.flatMap((day) => day.prescriptions);
  const runs = days.flatMap(plannedRuns);
  const done = runs.filter(wasRun);
  const settled = runs.filter((run) => run.outcome !== "pending");

  const block = blockFor(plan.blocks, anchor, monthStart, monthEnd);
  const blockStart = utcDay(block?.start_date);
  const blockEnd = utcDay(block?.end_date);
  const anchorWeekStart =
    plan.weeks.find(
      (week) => week.week_start <= anchor && anchor <= week.week_end,
    )?.week_start ?? anchor;
  const weekStart = utcDay(anchorWeekStart);
  const dated = blockStart != null && blockEnd != null && weekStart != null;

  return {
    phase: block != null ? phaseLabel(block.phase) : null,
    weekIndex: dated
      ? Math.max(1, Math.floor((weekStart - blockStart) / (7 * DAY_MS)) + 1)
      : null,
    weekTotal: dated
      ? Math.max(1, Math.round((blockEnd - blockStart) / DAY_MS / 7 + 1 / 7))
      : null,
    isCurrent,
    prescribed: rows.length,
    runsDone: done.length,
    runsSettled: settled.length,
    runsReplaced: done.filter((run) => run.outcome === "replaced").length,
    skippedRuns: settled.length - done.length,
    skippedOther: rows.filter(
      (row) =>
        !isRun(row) && row.session_type !== "rest" && row.status === "skipped",
    ).length,
    actualKm: distanceRun(days),
    nextLong: isCurrent
      ? nextLongRun([...plan.weeks, ...(nextMonth?.weeks ?? [])], todayIso)
      : null,
  };
}

/**
 * The summary as two halves: the bold phase clause and the regular-weight
 * account of the month. An unplanned month says so instead of reporting 0km.
 */
export function monthSentence(summary: MonthSummary): {
  lead: string;
  rest: string;
} {
  // "n/m 週" is a position, so it only exists while the reader is in it; the
  // grid names the phases of any other month.
  const lead =
    summary.isCurrent &&
    summary.phase != null &&
    summary.weekIndex != null &&
    summary.weekTotal != null
      ? `${summary.phase}期 ${summary.weekIndex}/${summary.weekTotal} 週。`
      : "";

  const month = summary.isCurrent ? "今月" : "この月";
  const parts: string[] = [];
  if (summary.actualKm > 0) {
    parts.push(
      summary.isCurrent
        ? `今月はここまで ${summary.actualKm.toFixed(1)}km 走りました。`
        : `この月は ${summary.actualKm.toFixed(1)}km 走りました。`,
    );
  } else if (summary.prescribed === 0) {
    parts.push(`${month}の処方はまだありません。`);
  }
  if (summary.nextLong != null) {
    const { date, target } = summary.nextLong;
    parts.push(`次のロングは ${shortDate(date)} の ${target}。`);
  }
  return { lead, rest: parts.join("") };
}
