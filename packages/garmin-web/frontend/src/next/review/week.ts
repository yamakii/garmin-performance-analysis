import type {
  ActivitySummary,
  LadderStep,
  PlanDay,
  Prescription,
  WeeklyReviewVerdict,
} from "../../types";
import { formatPace } from "../../utils/format";
import {
  dayEntries,
  isRun,
  mainRun,
  plannedRuns,
  wasRun,
} from "../../utils/planDay";
import { purposeLabel } from "../../utils/planLabels";
import { easyPace, kmOf } from "../home/days";
import { addDays, longDate, weekdayName } from "../dates";
import { WIDE_SPACE } from "../parts";
import {
  careWord,
  dayLabel,
  NOTHING_PLANNED,
  overCap,
  sessionAmount,
  UNPLANNED_RUN,
  weekRows,
  type WeekRow,
} from "../week/sessions";

/** One reviewed week in numbers and words (#1903). Pure functions. */

type Verdict = WeeklyReviewVerdict[];

export function isDate(iso: string | undefined): iso is string {
  return (
    iso != null &&
    /^\d{4}-\d{2}-\d{2}$/.test(iso) &&
    !Number.isNaN(Date.parse(`${iso}T00:00:00Z`))
  );
}

/** "4月13日〜19日"; the year only where it is not the reader's. */
export function weekName(start: string, todayIso: string): string {
  const end = addDays(start, 6);
  const year =
    start.slice(0, 4) === todayIso.slice(0, 4) ? "" : `${start.slice(0, 4)}年`;
  const last =
    start.slice(5, 7) === end.slice(5, 7)
      ? `${Number(end.slice(8, 10))}日`
      : longDate(end);
  return `${year}${longDate(start)}〜${last}`;
}

/** Saved prose without its Markdown emphasis. */
export function plain(text: string): string {
  return text.replaceAll("**", "");
}

export interface FigureDay {
  date: string;
  /** What was run; 0 on a day without a run. */
  km: number;
  /** What the plan asked for in km; 0 without a planned run. */
  plannedKm: number;
  /** The part of it still to come. */
  openKm: number;
  /** Where nothing was run: the session is still to come, or never happened. */
  ahead: boolean;
  /** Average heart rate of the day's main run, and the cap it was given. */
  hr: number | null;
  cap: number | null;
  hrOut: boolean;
  /** How many runs `km` adds up. */
  runs: number;
  /** The day in words, in pieces that stay whole. */
  parts: string[];
}

/** "8km", "40分 ＋流し4本"; "" for a session without an amount. */
function amountText(prescription: Prescription): string {
  const amount = sessionAmount(prescription);
  return amount == null
    ? ""
    : `${amount.value}${amount.unit}${amount.extra === "" ? "" : ` ${amount.extra}`}`;
}

function rowParts(row: WeekRow): string[] {
  const done = row.activityId != null || row.dropped;
  return [
    `${row.name} ${row.amount}`.trim(),
    row.hr.startsWith("平均")
      ? row.hr.replace("平均", "平均心拍")
      : row.hr !== ""
        ? `心拍${row.hr}`
        : "",
    ...(done || row.note === "記録なし" ? row.note.split(WIDE_SPACE) : []),
  ].filter((part) => part !== "");
}

/**
 * The seven days for the figure. A session asked for in minutes becomes a
 * distance at the pace it was run, or else at the easy pace of the time.
 */
export function figureDays(
  days: PlanDay[],
  runs: ActivitySummary[],
  todayIso: string,
  ladderOn: (date: string) => LadderStep | null,
): FigureDay[] {
  const end = days.at(-1)?.date ?? todayIso;
  const usual = easyPace(runs, end < todayIso ? end : todayIso);
  return days.map((day) => {
    const entries = dayEntries(day, todayIso, ladderOn(day.date));
    // The block's long run stands in for a week not prescribed yet.
    const ladder = entries.find((entry) => entry.key === "ladder");
    const planned = plannedRuns(day).map(({ prescription, activity, outcome }) =>
      kmOf(
        amountText(prescription),
        (outcome === "done" ? activity?.avg_pace_seconds_per_km : null) ??
          usual,
      ),
    );
    const main = mainRun(entries);
    const hr = main?.activity?.avg_heart_rate ?? null;
    const open = entries.find((entry) => entry.ahead);
    const cap = (main ?? open)?.hrCeiling ?? null;
    return {
      date: day.date,
      km: day.activities.reduce(
        (sum, run) => sum + (run.total_distance_km ?? 0),
        0,
      ),
      plannedKm: planned.reduce(
        (sum, km) => sum + km,
        kmOf(ladder?.target ?? "", usual),
      ),
      openKm: entries
        .filter((entry) => entry.ahead)
        .reduce((sum, entry) => sum + kmOf(entry.target, usual), 0),
      ahead: open != null,
      hr: hr == null ? null : Math.round(hr),
      cap,
      hrOut: overCap(hr, cap),
      runs: day.activities.length,
      parts: weekRows([day], todayIso, ladderOn).flatMap(rowParts),
    };
  });
}

/**
 * The seven days as what was run and nothing else, for a review whose plan is
 * not the one on record.
 */
export function runDays(
  days: PlanDay[],
  runs: ActivitySummary[],
  todayIso: string,
): FigureDay[] {
  const bare = days.map((day) => ({ ...day, prescriptions: [] }));
  return figureDays(bare, runs, todayIso, () => null).map((day) => ({
    ...day,
    parts:
      day.runs === 0
        ? ["ランなし"]
        : day.parts.filter((part) => part !== UNPLANNED_RUN),
  }));
}

/** True for a session asked for in minutes that the figure gives in km. */
export function hasEstimate(days: PlanDay[]): boolean {
  return days.some((day) =>
    day.prescriptions.some(
      (row) => isRun(row) && sessionAmount(row)?.unit === "分",
    ),
  );
}

function listed(parts: (string | false)[]): string {
  return parts.filter(Boolean).join("、");
}

export interface WeekResult {
  statement: string;
  /** What the statement leaves open; "" when it leaves nothing. */
  detail: string;
}

/** What became of the week's plan, counted. Null for a week without a run. */
export function weekResult(
  days: PlanDay[],
  todayIso: string,
): WeekResult | null {
  const activities = days.flatMap((day) => day.activities);
  const sessions = days.flatMap((day) =>
    plannedRuns(day).map((run) => ({ ...run, date: day.date })),
  );
  if (sessions.length === 0) {
    return activities.length === 0
      ? null
      : { statement: `ランは${activities.length}本でした。`, detail: "" };
  }
  const count = (test: (session: (typeof sessions)[number]) => boolean) =>
    sessions.filter(test).length;
  const total = sessions.length;
  const ran = count(wasRun);
  const changed = count((s) => s.outcome === "replaced");
  const changedRun = count((s) => s.outcome === "replaced" && wasRun(s));
  const dropped = count((s) => s.outcome === "skipped");
  const missing = count((s) => s.outcome === "pending" && s.date < todayIso);
  const ahead = count((s) => s.outcome === "pending" && s.date >= todayIso);
  const over = days.filter((day) =>
    dayEntries(day, todayIso).some((entry) =>
      overCap(entry.activity?.avg_heart_rate ?? null, entry.hrCeiling),
    ),
  );
  const answered = count((s) => s.activity != null);
  const extra = activities.length - answered;
  const strength = days.flatMap((day) =>
    day.prescriptions.filter(
      (row) =>
        row.session_type === "strength" &&
        (row.status === "done" || row.status === "skipped"),
    ),
  );
  const strengthDone = strength.filter((row) => row.status === "done").length;
  const statement =
    ran + changed + dropped + missing === 0
      ? `ランは${total}本の予定です。`
      : ran === total
        ? `予定した${total}本のランをすべて走りました。`
        : `予定した${total}本のランのうち、${ahead > 0 ? "ここまで" : ""}${ran}本を走りました。`;
  const others = listed([
    changed > changedRun && `別の内容に変えたのが${changed - changedRun}本`,
    dropped > 0 && `やめたのが${dropped}本`,
    missing > 0 && `記録がないのが${missing}本`,
  ]);
  return {
    statement,
    detail: [
      changedRun > 0 && `走ったうち${changedRun}本は、内容を変えています。`,
      others !== "" && `${others}です。`,
      over.length > 0 &&
        `平均心拍が上限を超えたのは、${over.map((day) => `${longDate(day.date)}`).join("と")}のランです。`,
      extra > 0 && `予定になかったランが${extra}本あります。`,
      strength.length > 0 &&
        (strengthDone === strength.length
          ? `筋トレは${strength.length}回、予定どおり行いました。`
          : strengthDone === 0
            ? `筋トレは、予定した${strength.length}回を見送りました。`
            : `筋トレは、予定した${strength.length}回のうち${strengthDone}回行いました。`),
    ]
      .filter(Boolean)
      .join(""),
  };
}

const NO_ROW = {
  prescriptionId: null,
  activityId: null,
  dropped: false,
  hr: "",
  hrOut: false,
  amount: "",
  note: "",
  title: "",
  comment: "",
  care: "",
  structure: null,
};

/** One row of a review as it was saved: its own fields, or only its words. */
function writtenPlan(
  row: WeeklyReviewVerdict,
): Pick<WeekRow, "name" | "hr" | "amount"> {
  if (typeof row.session_type !== "string") {
    return { name: row.session ?? "–", hr: "", amount: "" };
  }
  // The rows of a review carry the fields of the prescriptions it saved.
  const plan = row as unknown as Prescription;
  return {
    name:
      plan.session_type === "rest"
        ? "休み"
        : isRun(plan)
          ? purposeLabel(plan)
          : (row.session ?? purposeLabel(plan)).replace(/\s*\d+分$/, ""),
    hr: plan.hr_high != null ? `${plan.hr_high}まで` : "",
    amount: amountText(plan),
  };
}

/**
 * The week as one saved review words it: weeks older than the prescriptions,
 * and earlier versions, whose plan is not today's. The runs stand beside the
 * plan and are not held against it.
 */
export function writtenRows(
  days: PlanDay[],
  verdict: Verdict,
  todayIso: string,
): WeekRow[] {
  return days.flatMap((day, index) => {
    const rows = [
      ...verdict
        .filter((row) => row.date === day.date)
        .map((row, position) => ({
          ...NO_ROW,
          ...writtenPlan(row),
          key: `${day.date}-v${position}`,
          comment: row.comment ?? "",
          care: day.date >= todayIso ? careWord(row.rating) : "",
        })),
      ...day.activities.map((run) => ({
        ...NO_ROW,
        key: `${day.date}-a${run.activity_id}`,
        name: "走ったラン",
        activityId: run.activity_id,
        hr:
          run.avg_heart_rate != null
            ? `平均${Math.round(run.avg_heart_rate)}`
            : "",
        amount:
          run.total_distance_km != null
            ? `${run.total_distance_km.toFixed(1)}km`
            : "",
        note:
          run.avg_pace_seconds_per_km != null
            ? formatPace(run.avg_pace_seconds_per_km)
            : "",
      })),
    ];
    const label = dayLabel(day.date, days[index - 1]?.date ?? null);
    return (
      rows.length > 0
        ? rows
        : [{ ...NO_ROW, key: day.date, name: NOTHING_PLANNED }]
    ).map((row, position) => ({
      ...row,
      day: position === 0 ? label : "",
      isToday: day.date === todayIso,
    }));
  });
}

/** Seven days with nothing known but their dates. */
export function blankDays(start: string): PlanDay[] {
  return Array.from({ length: 7 }, (_, index) => ({
    date: addDays(start, index),
    in_month: true,
    prescriptions: [],
    activities: [],
  }));
}

export interface WeekRuns {
  km: number;
  count: number;
  longest: ActivitySummary | null;
  race: ActivitySummary | null;
  /** Day of the latest run; null without one. */
  lastDate: string | null;
}

/** The runs of the week from `start`, out of every run on record. */
export function weekRuns(runs: ActivitySummary[], start: string): WeekRuns {
  const end = addDays(start, 6);
  const week = runs.filter((run) => {
    const date = run.activity_date.slice(0, 10);
    return start <= date && date <= end;
  });
  const km = (run: ActivitySummary) => run.total_distance_km ?? 0;
  return {
    km: week.reduce((sum, run) => sum + km(run), 0),
    count: week.length,
    longest: week.reduce<ActivitySummary | null>(
      (best, run) => (best == null || km(run) > km(best) ? run : best),
      null,
    ),
    race: week.find((run) => run.race_name != null) ?? null,
    lastDate:
      week
        .map((run) => run.activity_date.slice(0, 10))
        .sort()
        .at(-1) ?? null,
  };
}

/** "（速報）"; nothing for a final net time. */
export function markText(mark: string | null): string {
  return mark == null ? "" : `（${mark}）`;
}

/** "27日 日曜" */
export function dayName(iso: string): string {
  return `${longDate(iso)} ${weekdayName(iso)}曜`;
}
