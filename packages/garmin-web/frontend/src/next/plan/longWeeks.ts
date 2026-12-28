import type {
  ActivitySummary,
  LadderStep,
  MonthPlan,
  PlanWeek,
  Prescription,
  TrainingBlockDetail,
} from "../../types";
import { plannedRuns, sessionKind, sessionName } from "../../utils/planDay";
import {
  phaseLabel,
  purposeLabel,
  targetSummary,
} from "../../utils/planLabels";
import { shiftMonth } from "../../utils/week";
import { addDays, daysBetween } from "../dates";
import { kmOf } from "../home/days";

/** One bar of the long-run figure: a week, what was planned and what was run. */
export interface LongWeek {
  start: string;
  isNow: boolean;
  /** "ビルド" */
  phase: string | null;
  /** The long run asked for, in km; an estimate where it is set in minutes. */
  plannedKm: number | null;
  /** "18km", "40分" */
  plannedText: string;
  /** Its last part, run at race pace; 0 for none. */
  fastKm: number;
  hrCap: number | null;
  /** The planned long run is a race. */
  raceAhead: boolean;
  /** The long run is still to come, so the bar is the plan. */
  ahead: boolean;
  /** The longest run of the week. */
  longest: ActivitySummary | null;
  /** That run was something else than the session asked for. */
  changed: boolean;
  totalKm: number;
}

/** Weeks behind this one that the figure opens with. */
export const PAST_WEEKS = 7;

/** "終盤6kmをMP", "終盤6kmを4/19で決めたペース" */
const FAST_FINISH = /終盤(\d+(?:\.\d+)?)km(?:を|だけ)[^。、]*?(?:MP|本番のペース|本番ペース|決めたペース)/;

/** The end of a ladder step that its note asks to run at race pace. */
export function fastFinish(step: LadderStep): number {
  const km = Number(FAST_FINISH.exec(step.note ?? "")?.[1] ?? 0);
  return step.target_km != null && km < step.target_km ? km : 0;
}

/** The same for a prescribed session: the steps with a pace of their own. */
function fastPart({ purpose, structure }: Prescription): number {
  if (purpose !== "long_goal_pace" || structure == null) {
    return 0;
  }
  return structure.reduce(
    (sum, item) =>
      "step_type" in item &&
      item.step_type === "run" &&
      item.pace_low_s_per_km != null &&
      item.distance_m != null
        ? sum + item.distance_m / 1000
        : sum,
    0,
  );
}

function blockOn(
  blocks: TrainingBlockDetail[],
  start: string,
): TrainingBlockDetail | null {
  const end = addDays(start, 6);
  const covers = (from: string, to: string) => (block: TrainingBlockDetail) =>
    block.start_date != null &&
    block.end_date != null &&
    block.start_date <= to &&
    from <= block.end_date;
  return (
    blocks.find(covers(start, start)) ?? blocks.find(covers(start, end)) ?? null
  );
}

function stepOf(blocks: TrainingBlockDetail[], start: string): LadderStep | null {
  const end = addDays(start, 6);
  return (
    blocks
      .flatMap((block) => block.long_run_ladder ?? [])
      .find(
        ({ week_start: from }) => from != null && start <= from && from <= end,
      ) ?? null
  );
}

/** The long run or race a week prescribes, and whether it can still be run. */
function prescribedLong(
  week: PlanWeek | null,
  today: string,
): { prescription: Prescription; ahead: boolean } | null {
  const longs = (week?.days ?? []).flatMap((day) =>
    plannedRuns(day)
      .filter(({ prescription }) =>
        ["long", "race"].includes(sessionKind(prescription)),
      )
      .map(({ prescription, outcome }) => ({
        prescription,
        ahead: outcome === "pending" && day.date >= today,
      })),
  );
  return longs.find(({ ahead }) => ahead) ?? longs.at(-1) ?? null;
}

/**
 * The weeks up to the end of the plan. `everything` starts at the first block
 * instead of a few weeks back.
 */
export function longWeeks({
  blocks,
  runs,
  planWeeks,
  today,
  weekStart,
  pace,
  everything,
  changed = new Set(),
}: {
  blocks: TrainingBlockDetail[];
  runs: ActivitySummary[];
  /** Weeks of the months' plans, whose prescriptions overrule the ladder. */
  planWeeks: PlanWeek[];
  today: string;
  /** First day of this week. */
  weekStart: string;
  /** Easy pace, for the long runs set in minutes. */
  pace: number | null;
  everything: boolean;
  /** Runs that replaced what was prescribed, by activity id. */
  changed?: ReadonlySet<number>;
}): LongWeek[] {
  const starts = blocks.flatMap((block) => block.start_date ?? []).sort();
  const ends = blocks.flatMap((block) => block.end_date ?? []).sort();
  const last = ends.at(-1);
  const ahead =
    last == null ? 0 : Math.max(0, Math.floor(daysBetween(weekStart, last) / 7));
  const back = Math.max(
    PAST_WEEKS,
    everything && starts.length > 0
      ? Math.ceil(daysBetween(starts[0], weekStart) / 7)
      : 0,
  );
  return Array.from({ length: back + 1 + ahead }, (_, index) => {
    const start = addDays(weekStart, (index - back) * 7);
    const end = addDays(start, 6);
    const isNow = index === back;
    const own = runs.filter(({ activity_date: date }) => {
      const day = date.slice(0, 10);
      return start <= day && day <= end;
    });
    const step = stepOf(blocks, start);
    const planned = planWeeks.find((week) => week.week_start === start) ?? null;
    const long = prescribedLong(planned, today);
    // Once a week is prescribed, the prescriptions are its plan.
    const settled =
      planned?.days.some((day) => day.prescriptions.length > 0) ?? false;
    const session = long?.prescription ?? null;
    const plannedText =
      session != null
        ? sessionName(session).slice(purposeLabel(session).length).trim()
        : step == null || settled
          ? ""
          : targetSummary({ ...step, hr_ceiling: null });
    const plannedKm = plannedText === "" ? 0 : kmOf(plannedText, pace);
    const block = blockOn(blocks, start);
    const longest = own.reduce<ActivitySummary | null>(
      (best, run) =>
        best == null ||
        (run.total_distance_km ?? 0) > (best.total_distance_km ?? 0)
          ? run
          : best,
      null,
    );
    return {
      start,
      isNow,
      phase: block == null ? null : phaseLabel(block.phase),
      plannedKm: plannedKm > 0 ? plannedKm : null,
      plannedText,
      fastKm:
        session != null
          ? fastPart(session)
          : step == null || settled
            ? 0
            : fastFinish(step),
      hrCap: session != null ? session.hr_high : (step?.hr_ceiling ?? null),
      raceAhead:
        session != null
          ? sessionKind(session) === "race"
          : step?.kind === "race",
      ahead:
        index > back || (isNow && (long != null ? long.ahead : !settled)),
      longest,
      changed: longest != null && changed.has(longest.activity_id),
      totalKm: own.reduce((sum, run) => sum + (run.total_distance_km ?? 0), 0),
    };
  });
}

/** Every month from one day to another, as "2026-04". */
export function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  for (
    let month = from.slice(0, 7);
    month <= to.slice(0, 7);
    month = shiftMonth(month, 1)
  ) {
    months.push(month);
  }
  return months;
}

/** The runs of the months that replaced what was prescribed. */
export function changedRuns(plans: MonthPlan[]): Set<number> {
  return new Set(
    plans
      .flatMap((plan) => plan.weeks)
      .flatMap((week) => week.days)
      .flatMap(plannedRuns)
      .flatMap(({ outcome, activity }) =>
        outcome === "replaced" && activity != null ? [activity.activity_id] : [],
      ),
  );
}

/** The caps of the long runs still to come, where each kind has just one. */
export function capText(weeks: LongWeek[]): string {
  const ahead = weeks.filter((week) => week.ahead && week.hrCap != null);
  const only = (group: LongWeek[]): number | null => {
    const caps = new Set(group.map((week) => week.hrCap));
    return caps.size === 1 ? [...caps][0] : null;
  };
  const easy = only(ahead.filter((week) => !week.raceAhead && week.fastKm === 0));
  const fast = only(ahead.filter((week) => !week.raceAhead && week.fastKm > 0));
  const race = only(ahead.filter((week) => week.raceAhead));
  const parts = [
    ...(easy != null ? [`ゆっくり走る週が${easy}`] : []),
    ...(fast != null ? [`本番ペースの入る週が${fast}`] : []),
    ...(race != null ? [`レースが${race}`] : []),
  ];
  return parts.length === 0
    ? ""
    : `これからの心拍の上限は、${parts.join("、")}です。`;
}
