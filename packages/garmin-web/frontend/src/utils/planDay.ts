import type {
  LadderStep,
  PlanActivity,
  PlanDay,
  PlanWeek,
  Prescription,
} from "../types";
import { purposeLabel, stridesSummary, targetSummary } from "./planLabels";
import { sessionTotal } from "./sessionSteps";

/**
 * One plan day as the lines to draw (#1761).
 *
 * The month grid, the phone's week list and its small month all answer "what
 * was this day, and what became of it", so the pairing of prescriptions with
 * recorded runs lives here once and the components only lay it out.
 */

/** What a session is, which is what its colour says. */
export type SessionKind = "easy" | "long" | "quality" | "race" | "other";

const LONG_TYPES = new Set(["long", "long_run"]);
const QUALITY_TYPES = new Set(["tempo", "threshold", "interval", "repetition"]);
const QUALITY_PURPOSES = new Set(["intervals", "progression", "fartlek"]);
/** Rows that ask for something other than a run. */
const NON_RUN_TYPES = new Set(["rest", "strength", "cross"]);

export function isRun(
  prescription: Pick<Prescription, "session_type">,
): boolean {
  return !NON_RUN_TYPES.has(prescription.session_type);
}

export function sessionKind(
  prescription: Pick<Prescription, "session_type"> & {
    purpose?: string | null;
  },
): SessionKind {
  const { session_type: type, purpose } = prescription;
  if (!isRun(prescription)) {
    return "other";
  }
  if (type === "race" || purpose === "race") {
    return "race";
  }
  if (LONG_TYPES.has(type)) {
    return "long";
  }
  if (
    QUALITY_TYPES.has(type) ||
    (purpose != null && QUALITY_PURPOSES.has(purpose))
  ) {
    return "quality";
  }
  return "easy";
}

/** How a prescribed run came out. */
export type Outcome = "done" | "replaced" | "skipped" | "pending";

export interface PlannedRun {
  prescription: Prescription;
  activity: PlanActivity | null;
  outcome: Outcome;
}

/**
 * Which recorded run answers which prescription.
 *
 * The recording order says nothing: a warm-up is recorded before the race it
 * belongs to. A row with a distance takes the run closest to it, then the
 * remaining rows take the longest run left. A row written off takes none.
 */
function matchRuns(
  rows: Prescription[],
  activities: PlanActivity[],
): Map<Prescription, PlanActivity> {
  const left = [...activities];
  const matched = new Map<Prescription, PlanActivity>();
  const open = rows.filter((row) => row.status !== "skipped");
  const km = (activity: PlanActivity) => activity.total_distance_km ?? 0;
  const take = (row: Prescription, score: (a: PlanActivity) => number) => {
    if (left.length > 0) {
      const best = left.reduce((a, b) => (score(b) > score(a) ? b : a));
      left.splice(left.indexOf(best), 1);
      matched.set(row, best);
    }
  };
  for (const row of open) {
    const target = row.target_km;
    if (target != null) {
      take(row, (activity) => -Math.abs(km(activity) - target));
    }
  }
  for (const row of open) {
    if (row.target_km == null) {
      take(row, km);
    }
  }
  return matched;
}

/**
 * The day's prescribed runs, each with the run that answered it.
 *
 * A recorded run counts as done even while the row still says 予定: the status
 * is settled by a later review, the run is already a fact.
 */
export function plannedRuns(day: PlanDay): PlannedRun[] {
  const rows = day.prescriptions.filter(isRun);
  const matched = matchRuns(rows, day.activities);
  return rows.map((prescription) => {
    const activity = matched.get(prescription) ?? null;
    const status = prescription.status;
    const outcome: Outcome =
      status === "done" || status === "replaced" || status === "skipped"
        ? status
        : activity != null
          ? "done"
          : "pending";
    return { prescription, activity, outcome };
  });
}

/** True once the run happened, as prescribed or in another form. */
export function wasRun({ outcome, activity }: PlannedRun): boolean {
  return outcome === "done" || (outcome === "replaced" && activity != null);
}

export interface DayEntry {
  key: string;
  kind: SessionKind;
  name: string;
  /** The recorded run; null while there is none. */
  activity: PlanActivity | null;
  /** "30km" — what was asked, stated only while nothing was run. */
  target: string;
  hrCeiling: number | null;
  /** What the plan had instead: "MPロング 17km", or "休み" for a rest day. */
  changedFrom: string | null;
  skipped: boolean;
  /** True for a run still to come; false once its day is behind the reader. */
  ahead: boolean;
  rest: boolean;
  /** Why the day is a rest day. */
  reason: string | null;
}

const BLANK: Omit<DayEntry, "key" | "kind" | "name"> = {
  activity: null,
  target: "",
  hrCeiling: null,
  changedFrom: null,
  skipped: false,
  ahead: false,
  rest: false,
  reason: null,
};

/** The target without its heart-rate cap, which the caller words itself. */
function amount(target: Parameters<typeof targetSummary>[0]): string {
  return targetSummary({ ...target, hr_high: null, hr_ceiling: null });
}

/**
 * "10km" / "44分" / "35分 ＋流し4本" — how much a session asks for.
 *
 * `target_minutes` of a rep session counts its main set only, so the time to
 * set aside comes from its steps when they add up (#1837).
 */
function sessionAmount(prescription: Prescription): string {
  const total =
    prescription.target_km == null && sessionKind(prescription) === "quality"
      ? sessionTotal(prescription.structure)
      : null;
  return total != null
    ? `${total}${stridesSummary(prescription.strides)}`
    : amount(prescription);
}

/** "イージー 10km" / "インターバル 44分" / "イージー 35分 ＋流し4本" */
export function sessionName(prescription: Prescription): string {
  return [purposeLabel(prescription), sessionAmount(prescription)]
    .filter((part) => part !== "")
    .join(" ");
}

/** Everything the day has to say, runs first. */
export function dayEntries(
  day: PlanDay,
  todayIso: string,
  ladderStep: LadderStep | null = null,
): DayEntry[] {
  const runs = plannedRuns(day);
  const entries: DayEntry[] = runs.map(({ prescription, activity, outcome }) => {
    const name = purposeLabel(prescription);
    const asked = sessionAmount(prescription);
    const key = `p${prescription.prescription_id}`;
    if (outcome === "replaced") {
      return {
        ...BLANK,
        key,
        kind: "other",
        name: "代替",
        activity,
        changedFrom: [name, asked].filter((part) => part !== "").join(" "),
      };
    }
    return {
      ...BLANK,
      key,
      kind: sessionKind(prescription),
      name,
      activity,
      target: asked,
      hrCeiling: prescription.hr_high,
      skipped: outcome === "skipped",
      ahead: outcome === "pending" && day.date >= todayIso,
    };
  });

  // Recorded without a prescription, or beside one that was written off.
  const shown = new Set(entries.map((entry) => entry.activity?.activity_id));
  const unasked = day.activities.filter(
    (activity) => !shown.has(activity.activity_id),
  );
  // A rest day that was run on was no rest: the run says so, in one entry
  // (#1956). Why it was to be a rest would read as a remark on the run.
  const ranOnRest =
    unasked.length > 0 &&
    day.prescriptions.some((row) => row.session_type === "rest");
  for (const activity of unasked) {
    entries.push({
      ...BLANK,
      key: `a${activity.activity_id}`,
      kind: "easy",
      name: "ラン",
      activity,
      changedFrom: ranOnRest ? "休み" : null,
    });
  }

  for (const prescription of day.prescriptions.filter((row) => !isRun(row))) {
    const rest = prescription.session_type === "rest";
    if (rest && ranOnRest) {
      continue;
    }
    entries.push({
      ...BLANK,
      key: `p${prescription.prescription_id}`,
      kind: "other",
      name: purposeLabel(prescription),
      target: rest ? "" : amount(prescription),
      skipped: prescription.status === "skipped",
      rest,
      reason: rest ? (prescription.rationale ?? null) : null,
    });
  }

  if (entries.length === 0 && ladderStep != null) {
    const target = amount(ladderStep);
    if (target !== "") {
      entries.push({
        ...BLANK,
        key: "ladder",
        kind: ladderStep.kind === "race" ? "race" : "long",
        name: ladderStep.kind === "race" ? "レース" : "ロング",
        target,
        ahead: day.date >= todayIso,
        hrCeiling: ladderStep.hr_ceiling ?? null,
      });
    }
  }
  return entries;
}

/** Which run speaks for a day with several: the race before its warm-up. */
const KIND_RANK: Record<SessionKind, number> = {
  race: 3,
  long: 2,
  quality: 1,
  easy: 0,
  other: 0,
};

export function mainRun(entries: DayEntry[]): DayEntry | null {
  const km = (entry: DayEntry) => entry.activity?.total_distance_km ?? 0;
  return entries
    .filter((entry) => entry.activity != null)
    .reduce<DayEntry | null>((best, entry) => {
      if (best == null) {
        return entry;
      }
      const rank = KIND_RANK[entry.kind] - KIND_RANK[best.kind];
      return rank > 0 || (rank === 0 && km(entry) > km(best)) ? entry : best;
    }, null);
}

/** The long run or race a day is still waiting for, if any. */
export function keySessionAhead(entries: DayEntry[]): DayEntry | null {
  return (
    entries.find(
      (entry) => entry.ahead && (entry.kind === "long" || entry.kind === "race"),
    ) ?? null
  );
}

/**
 * The ladder step a day still owes: only on the week's last day, only while it
 * is ahead, and only until the week is prescribed. From then on the
 * prescriptions are the plan, also when they hold no long run.
 */
export function ladderStepOn(
  week: PlanWeek,
  date: string,
  todayIso: string,
): LadderStep | null {
  return date === week.week_end && date >= todayIso && !isPrescribed(week)
    ? week.ladder_step
    : null;
}

export function isPrescribed(week: PlanWeek): boolean {
  return week.days.some((day) => day.prescriptions.length > 0);
}

export interface NextLong {
  date: string;
  target: string;
  hrCeiling: number | null;
}

/**
 * The next long run still ahead, prescribed or from the block's ladder.
 *
 * A week whose long run is behind the reader is finished with: its ladder step
 * must not come back as "next" for the days that are left of it.
 */
export function nextLongRun(
  weeks: PlanWeek[],
  todayIso: string,
): NextLong | null {
  for (const week of weeks) {
    for (const day of week.days) {
      for (const { prescription, outcome } of plannedRuns(day)) {
        const target = amount(prescription);
        if (
          day.date >= todayIso &&
          outcome === "pending" &&
          sessionKind(prescription) === "long" &&
          target !== ""
        ) {
          return { date: day.date, target, hrCeiling: prescription.hr_high };
        }
      }
    }
    const step = ladderStepOn(week, week.week_end, todayIso);
    if (step != null && step.kind !== "race" && amount(step) !== "") {
      return {
        date: week.week_end,
        target: amount(step),
        hrCeiling: step.hr_ceiling ?? null,
      };
    }
  }
  return null;
}

/** What was run in a set of days, in km, to one decimal. */
export function distanceRun(days: PlanDay[]): number {
  const km = days
    .flatMap((day) => day.activities)
    .reduce((sum, activity) => sum + (activity.total_distance_km ?? 0), 0);
  return Math.round(km * 10) / 10;
}
