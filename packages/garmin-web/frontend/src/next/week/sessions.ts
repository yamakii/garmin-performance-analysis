import type {
  LadderStep,
  PlanActivity,
  PlanDay,
  Prescription,
  PrescriptionRepeatGroup,
  PrescriptionStep,
  PrescriptionStructure,
} from "../../types";
import { formatPace } from "../../utils/format";
import {
  dayEntries,
  isRun,
  sessionName,
  type DayEntry,
} from "../../utils/planDay";
import { purposeLabel } from "../../utils/planLabels";
import { ratingMeta } from "../../utils/verdictRating";
import { shortDate, weekdayName } from "../dates";

/** What a planned day asks for and what became of it, in words (#1897). */

export interface Amount {
  /** "18", "約46" */
  value: string;
  unit: string;
  /** What rides on it: "＋流し3本". */
  extra: string;
}

const AMOUNT = /^(約?[\d.]+)(km|分)\s*(.*)$/;

export function parseAmount(text: string): Amount | null {
  const match = AMOUNT.exec(text);
  return match == null
    ? null
    : { value: match[1], unit: match[2], extra: match[3] };
}

/** Asked for in minutes, with or without strides: "40分 ＋流し3本". */
export function askedInMinutes(asked: string): boolean {
  return /\d分(\s|$)/.test(asked);
}

/** The amount of a session, in the words the plan uses everywhere. */
export function sessionAmount(prescription: Prescription): Amount | null {
  return parseAmount(
    sessionName(prescription).slice(purposeLabel(prescription).length).trim(),
  );
}

/** "ロング 18km、心拍160まで" */
export function sessionText(prescription: Prescription): string {
  return [
    sessionName(prescription),
    ...(prescription.hr_high != null ? [`心拍${prescription.hr_high}まで`] : []),
  ].join("、");
}

/** The coach writes notes with or without a last full stop. */
export function sentence(text: string): string {
  return /[。！？.!?）)]$/.test(text) ? text : `${text}。`;
}

/** How long a run took, from its distance and pace. */
export function runMinutes(activity: PlanActivity): number | null {
  const { total_distance_km: km, avg_pace_seconds_per_km: pace } = activity;
  return km == null || pace == null ? null : Math.round((km * pace) / 60);
}

/** The average heart rate of a run went over the cap it was given. */
export function overCap(hr: number | null, cap: number | null): boolean {
  return hr != null && cap != null && Math.round(hr) > cap;
}

/** The name of a day the plan says nothing about. */
export const NOTHING_PLANNED = "予定なし";
/** Under a run that answers no session. */
export const UNPLANNED_RUN = "予定になかったラン";

export interface WeekRow {
  key: string;
  /** "28 月", "29–30"; empty from a day's second entry on. */
  day: string;
  isToday: boolean;
  prescriptionId: number | null;
  name: string;
  activityId: number | null;
  /** The session was called off. */
  dropped: boolean;
  /** "150まで" ahead, "平均142" once run. */
  hr: string;
  hrOut: boolean;
  /** "18km" ahead, "30.0km" once run. */
  amount: string;
  /** Pace and what was asked, the reason, or what happened instead. */
  note: string;
  /** The coach's own name for what is not a run; "" for a run or a rest. */
  title: string;
  /** What the coach wrote when the session was planned. */
  comment: string;
  /** The coach's mark on a session still ahead, where it asks for care. */
  care: string;
  structure: PrescriptionStructure | null;
}

/** "注意" for a session still ahead that the coach marked; "" for the rest. */
export function careWord(rating: string | null | undefined): string {
  const meta = rating == null ? null : ratingMeta(rating);
  return meta?.tone === "warn" || meta?.tone === "bad" ? meta.label : "";
}

export function dayLabel(iso: string, previous: string | null): string {
  const day =
    previous != null && previous.slice(5, 7) !== iso.slice(5, 7)
      ? shortDate(iso)
      : String(Number(iso.slice(8, 10)));
  return `${day} ${weekdayName(iso)}`;
}

function entryRow(
  entry: DayEntry,
  prescription: Prescription | null,
): Omit<
  WeekRow,
  "key" | "day" | "isToday" | "prescriptionId" | "title" | "comment" | "care"
> {
  const { activity } = entry;
  const blank = {
    name: entry.rest ? "休み" : entry.name,
    activityId: null,
    dropped: entry.skipped,
    hr: "",
    hrOut: false,
    amount: entry.target,
    note: "",
    structure: null,
  };
  if (activity != null) {
    const { avg_heart_rate: hr, total_distance_km: km } = activity;
    const asked = [
      entry.target,
      ...(entry.hrCeiling != null ? [`心拍${entry.hrCeiling}まで`] : []),
    ].filter((part) => part !== "");
    const plan =
      entry.changedFrom != null
        ? `予定は${entry.changedFrom}`
        : prescription == null
          ? UNPLANNED_RUN
          : asked.length > 0
            ? `予定は${asked.join("、")}`
            : "";
    return {
      ...blank,
      // A run on a rest day changed no session, so it stays a run.
      name:
        entry.changedFrom != null && prescription != null
          ? "別の内容で走った"
          : entry.name,
      activityId: activity.activity_id,
      hr: hr != null ? `平均${Math.round(hr)}` : "",
      hrOut: overCap(hr, entry.hrCeiling),
      amount: km != null ? `${km.toFixed(1)}km` : "",
      note: [
        ...(activity.avg_pace_seconds_per_km != null
          ? [formatPace(activity.avg_pace_seconds_per_km)]
          : []),
        // Asked for in minutes, so what was run is given in minutes too.
        ...(askedInMinutes(entry.target) && runMinutes(activity) != null
          ? [`${runMinutes(activity)}分`]
          : []),
        ...(plan !== "" ? [plan] : []),
      ].join("　"),
    };
  }
  if (entry.skipped) {
    return { ...blank, note: "やめました" };
  }
  if (entry.changedFrom != null) {
    return {
      ...blank,
      name: "別の内容に変更",
      note: `予定は${entry.changedFrom}`,
    };
  }
  if (entry.ahead) {
    return {
      ...blank,
      hr: entry.hrCeiling != null ? `${entry.hrCeiling}まで` : "",
      note: prescription?.rationale ?? "",
      structure: prescription?.structure ?? null,
    };
  }
  return {
    ...blank,
    note: entry.kind !== "other" ? "記録なし" : (prescription?.rationale ?? ""),
  };
}

/** Rest days in a row for the same reason read as one line: "29–30". */
function joinRests(rows: (WeekRow & { rest: boolean })[]): WeekRow[] {
  const joined: { row: WeekRow; rest: boolean; first: string }[] = [];
  for (const { rest, ...row } of rows) {
    const last = joined.at(-1);
    if (
      last != null &&
      last.rest &&
      rest &&
      !last.row.isToday &&
      !row.isToday &&
      last.row.note === row.note &&
      last.row.dropped === row.dropped
    ) {
      last.row = { ...last.row, day: `${last.first}–${row.day.split(" ")[0]}` };
    } else {
      joined.push({ row, rest, first: row.day.split(" ")[0] });
    }
  }
  return joined.map(({ row }) => row);
}

/** The lines of the week table, one per session. */
export function weekRows(
  days: PlanDay[],
  todayIso: string,
  ladderOn: (date: string) => LadderStep | null = () => null,
): WeekRow[] {
  const rows = days.flatMap((day, index) => {
    const entries = dayEntries(day, todayIso, ladderOn(day.date));
    const label = dayLabel(day.date, days[index - 1]?.date ?? null);
    const common = { isToday: day.date === todayIso };
    if (entries.length === 0) {
      return [
        {
          ...common,
          key: day.date,
          prescriptionId: null,
          day: label,
          name: NOTHING_PLANNED,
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
          rest: false,
        },
      ];
    }
    return entries.map((entry, position) => {
      const prescription =
        day.prescriptions.find(
          (row) => entry.key === `p${row.prescription_id}`,
        ) ?? null;
      const row = entryRow(entry, prescription);
      return {
        ...common,
        ...row,
        title:
          prescription != null && !isRun(prescription) && !entry.rest
            ? prescription.title.replace(/\s*\d+分$/, "")
            : "",
        comment: prescription?.rationale ?? "",
        care: entry.ahead ? careWord(prescription?.rating) : "",
        key: `${day.date}-${entry.key}`,
        prescriptionId: prescription?.prescription_id ?? null,
        day: position === 0 ? label : "",
        rest: entry.rest && entries.length === 1,
      };
    });
  });
  return joinRests(rows);
}

type Item = PrescriptionStep | PrescriptionRepeatGroup;

export interface BarPart {
  /** Position and length in percent of the session. */
  start: number;
  length: number;
  /** One of the parts the session is run for. */
  main: boolean;
}

/** Pace that gives a distance without one its share of the bar. */
const PLAIN_PACE = 400;

function isGroup(item: Item): item is PrescriptionRepeatGroup {
  return "repeat_count" in item;
}

function seconds(step: PrescriptionStep): number | null {
  if (step.duration_minutes != null) {
    return step.duration_minutes * 60;
  }
  if (step.duration_seconds != null) {
    return step.duration_seconds;
  }
  return step.distance_m != null
    ? (step.distance_m / 1000) * (step.pace_high_s_per_km ?? PLAIN_PACE)
    : null;
}

function isPause(step: PrescriptionStep): boolean {
  return step.step_type === "recovery" || step.step_type === "rest";
}

/** Whether each top-level step is what the session is run for. */
export function mainSteps(structure: PrescriptionStructure): boolean[] {
  const caps = structure.flatMap((item) =>
    !isGroup(item) && item.hr_high != null ? [item.hr_high] : [],
  );
  const lowest = Math.min(...caps);
  return structure.map(
    (item) =>
      isGroup(item) ||
      (item.step_type === "run" &&
        (item.pace_low_s_per_km != null ||
          (item.hr_high != null && item.hr_high > lowest))),
  );
}

/** The session as a bar; null when a step has no length to draw. */
export function sessionBar(structure: PrescriptionStructure): BarPart[] | null {
  const main = mainSteps(structure);
  const parts: { seconds: number; main: boolean; pause: boolean }[] = [];
  const add = (item: Item, isMain: boolean): boolean => {
    if (isGroup(item)) {
      return Array.from({ length: item.repeat_count }).every(() =>
        item.steps.every((step) => add(step, isMain)),
      );
    }
    const length = seconds(item);
    if (length == null) {
      return false;
    }
    parts.push({ seconds: length, main: isMain, pause: isPause(item) });
    return true;
  };
  if (!structure.every((item, index) => add(item, main[index]))) {
    return null;
  }
  const total = parts.reduce((sum, part) => sum + part.seconds, 0);
  if (total === 0) {
    return null;
  }
  let at = 0;
  return parts.flatMap(({ seconds: length, main: isMain, pause }) => {
    const start = at;
    at += (length / total) * 100;
    // The jog between two efforts is the gap between them.
    return pause ? [] : [{ start, length: at - start, main: isMain }];
  });
}
