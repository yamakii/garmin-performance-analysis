import type { JSX } from "react";
import { Link } from "react-router-dom";
import type {
  PlanActivity,
  PlanDay,
  Prescription,
  WeeklyReviewVerdict,
} from "../../types";
import { formatBpmValue, formatPaceValue } from "../../utils/format";
import {
  isRun,
  plannedRuns,
  sessionKind,
  type SessionKind,
  sessionName,
} from "../../utils/planDay";
import { sessionLabel } from "../../utils/planLabels";
import { ratingMeta } from "../../utils/verdictRating";
import { dayOfMonthLabel, WEEKDAYS } from "../../utils/week";
import ClampedProse from "../ClampedProse";
import StatusBadge from "../StatusBadge";
import { SESSION_NAME } from "./sessionLook";

interface Line {
  key: string;
  kind: SessionKind;
  name: string;
  /** "心拍150以下" */
  cap: string;
  activity: PlanActivity | null;
  /** What became of it, when no recorded run says so. */
  outcome: string;
  comment: string;
  rating: string | null;
  skipped: boolean;
}

function weekday(iso: string): string {
  return WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()];
}

function capText(prescription: Prescription): string {
  return prescription.hr_high != null ? `心拍${prescription.hr_high}以下` : "";
}

/** The prescribed day, each session beside the run that answered it. */
function prescribedLines(
  day: PlanDay,
  verdict: WeeklyReviewVerdict | undefined,
  todayIso: string,
): Line[] {
  const base = (prescription: Prescription) => ({
    key: `p${prescription.prescription_id}`,
    comment: prescription.rationale ?? verdict?.comment ?? "",
    rating: prescription.rating ?? verdict?.rating ?? null,
    skipped: prescription.status === "skipped",
  });
  const runs = plannedRuns(day).map(
    ({ prescription, activity, outcome }): Line => ({
      ...base(prescription),
      kind: sessionKind(prescription),
      name: sessionName(prescription),
      cap: capText(prescription),
      activity,
      outcome:
        outcome === "skipped"
          ? "やらなかった"
          : outcome === "replaced"
            ? "別の内容に変更"
            : activity != null
              ? ""
              : outcome === "done"
                ? "実施"
                : day.date < todayIso
                  ? "記録なし"
                  : "",
    }),
  );
  const others = day.prescriptions
    .filter((row) => !isRun(row))
    .map((prescription): Line => {
      const rest = prescription.session_type === "rest";
      return {
        ...base(prescription),
        kind: "other",
        // "クロス" says nothing where the title says which.
        name: rest
          ? sessionLabel("rest")
          : prescription.title || sessionLabel(prescription.session_type),
        cap: "",
        activity: null,
        outcome: rest
          ? ""
          : prescription.status === "skipped"
            ? "やらなかった"
            : prescription.status === "done"
              ? "実施"
              : "",
      };
    });
  return [...runs, ...others];
}

/** A saved row that no run answers: its type says so, or, before types, its name. */
function isRunRow(row: WeeklyReviewVerdict): boolean {
  return typeof row.session_type === "string"
    ? isRun({ session_type: row.session_type })
    : !/^(完全)?(休養|休み|オフ|補強|筋トレ|クロス|rest)/i.test(row.session ?? "");
}

/**
 * The day as one saved review words it: weeks older than the prescription
 * rows, and earlier versions of a review, whose plan is not today's.
 */
function writtenLines(day: PlanDay, rows: WeeklyReviewVerdict[]): Line[] {
  const left = [...day.activities].sort(
    (a, b) => (b.total_distance_km ?? 0) - (a.total_distance_km ?? 0),
  );
  return rows.map((row, index) => ({
    key: `v${index}`,
    kind: "easy",
    name: row.session ?? "-",
    cap: "",
    activity: isRunRow(row) ? (left.shift() ?? null) : null,
    outcome: "",
    comment: row.comment ?? "",
    rating: row.rating ?? null,
    skipped: false,
  }));
}

function dayLines(
  day: PlanDay,
  rows: WeeklyReviewVerdict[],
  asWritten: boolean,
  todayIso: string,
): Line[] {
  const lines =
    asWritten || day.prescriptions.length === 0
      ? writtenLines(day, rows)
      : prescribedLines(day, rows[0], todayIso);
  const shown = new Set(lines.map((line) => line.activity?.activity_id));
  const unplanned = day.activities
    .filter((activity) => !shown.has(activity.activity_id))
    .map(
      (activity): Line => ({
        key: `a${activity.activity_id}`,
        kind: "easy",
        name: lines.length === 0 ? "予定外のラン" : "ほかのラン",
        cap: "",
        activity,
        outcome: "",
        comment: "",
        rating: null,
        skipped: false,
      }),
    );
  return [...lines, ...unplanned];
}

const COLUMNS = "md:grid-cols-[13rem_13.5rem_minmax(0,1fr)]";

function DayLine({
  line,
  ahead,
}: {
  line: Line;
  /** False once the day is over. */
  ahead: boolean;
}): JSX.Element {
  const { activity } = line;
  // The rating is the coach's reading of the plan, so it is worth a mark only
  // while the session is ahead, and only when it asks for care.
  const rating =
    ahead && line.rating != null && activity == null && line.outcome === ""
      ? ratingMeta(line.rating)
      : null;
  return (
    <div className={`grid gap-x-4 gap-y-1 ${COLUMNS}`}>
      <p className="text-[15px] text-ink">
        <span className={`font-bold ${line.kind === "race" ? "text-ink" : SESSION_NAME[line.kind]}`}>
          {line.skipped ? <s>{line.name}</s> : line.name}
        </span>
        {line.cap !== "" && (
          <span className="ml-2 text-[13px] whitespace-nowrap text-ink-muted">
            {line.cap}
          </span>
        )}
        {rating != null && (rating.tone === "warn" || rating.tone === "bad") && (
          <span className="ml-2">
            <StatusBadge tone={rating.tone}>{rating.label}</StatusBadge>
          </span>
        )}
      </p>
      {(activity != null || line.outcome !== "") && (
        <p className="font-mono text-[13px] text-ink-soft md:col-start-2">
          {/* On a wide screen the column head says this. */}
          {activity != null && (
            <span className="mr-2 font-sans text-ink-muted md:hidden">実績</span>
          )}
          {activity != null && (
            <Link to={`/activities/${activity.activity_id}`}>
              {activity.total_distance_km != null
                ? `${activity.total_distance_km.toFixed(1)}km`
                : "ラン"}{" "}
              · {formatPaceValue(activity.avg_pace_seconds_per_km)}/km ·{" "}
              {formatBpmValue(activity.avg_heart_rate)}bpm
            </Link>
          )}
          {line.outcome !== "" && (
            <span className="block font-sans text-ink-muted">
              {line.outcome}
            </span>
          )}
        </p>
      )}
      {line.comment !== "" && (
        <div className="md:col-start-3 md:row-span-2 md:row-start-1">
          <ClampedProse text={line.comment} lines={3} />
        </div>
      )}
    </div>
  );
}

/**
 * The week, one day under the other: what was planned, what was run, and what
 * the coach said about it (#1839). It replaces a six-column table whose right
 * half lay off a phone's screen.
 */
export default function WeekDays({
  days,
  verdict,
  asWritten,
  todayIso,
}: {
  days: PlanDay[];
  /** The review's own rows, for what the plan rows do not carry. */
  verdict: WeeklyReviewVerdict[];
  /** True to show the review's rows instead of the current plan. */
  asWritten: boolean;
  todayIso: string;
}): JSX.Element {
  return (
    <div>
      <div
        aria-hidden="true"
        className="hidden gap-3 pb-1 text-xs text-ink-muted md:flex"
      >
        <span className="w-14 shrink-0" />
        <div className={`grid flex-1 gap-x-4 ${COLUMNS}`}>
          <span>予定</span>
          <span>実績</span>
          <span>計画のねらい</span>
        </div>
      </div>
      <ul className="border-t border-ink">
      {days.map((day) => {
        const lines = dayLines(
          day,
          verdict.filter((row) => row.date === day.date),
          asWritten,
          todayIso,
        );
        const isToday = day.date === todayIso;
        return (
          <li
            key={day.date}
            className="flex gap-3 border-b border-hairline py-3"
          >
            <span
              className={`w-14 shrink-0 pt-0.5 font-mono text-sm ${
                isToday ? "font-semibold text-accent" : "text-ink-muted"
              }`}
            >
              {dayOfMonthLabel(day.date)} {weekday(day.date)}
              {isToday && <span className="block text-xs">今日</span>}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-3 [overflow-wrap:anywhere]">
              {lines.length > 0 ? (
                lines.map((line) => (
                  <DayLine
                    key={line.key}
                    line={line}
                    ahead={day.date >= todayIso}
                  />
                ))
              ) : (
                <p className="text-[13px] text-ink-muted">予定なし</p>
              )}
            </div>
          </li>
        );
      })}
      </ul>
    </div>
  );
}
