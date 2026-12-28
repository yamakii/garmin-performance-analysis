import type {
  ActivitySummary,
  PlanWeek,
  Prescription,
  RecoveryStatus,
} from "../../types";
import { formatPace } from "../../utils/format";
import { dayEntries, mainRun, sessionKind } from "../../utils/planDay";
import { purposeLabel } from "../../utils/planLabels";
import { sessionStepLines, sessionTotal } from "../../utils/sessionSteps";
import { isAhead, needsReview, prescriptionOn } from "../../utils/verdict";
import { addDays, longDate, weekdayName } from "../dates";
import {
  Leads,
  NextLink,
  Prose,
  Section,
  WIDE_SPACE,
  type LeadItem,
} from "../parts";
import SessionSteps from "../week/SessionSteps";
import WeekTable from "../week/WeekTable";
import {
  askedInMinutes,
  overCap,
  runMinutes,
  sentence,
  sessionAmount,
  sessionText,
} from "../week/sessions";
import RunNote from "./RunNote";

/** "5分×4本" and its pace, for a session that has reps instead of a cap. */
function repsLead(prescription: Prescription): LeadItem[] {
  const reps = sessionStepLines(prescription.structure).find((line) =>
    /×\d+本$/.test(line.amount),
  );
  return reps == null
    ? []
    : [
        {
          label: reps.name,
          value: reps.amount.slice(0, -1),
          unit: "本",
          notes: reps.detail.split(" · ").slice(0, 1).filter(Boolean),
        },
      ];
}

/** The session ahead: how much, and up to which heart rate. */
function sessionLeads(prescription: Prescription): LeadItem[] {
  const amount = sessionAmount(prescription);
  const total = sessionTotal(prescription.structure);
  const name = purposeLabel(prescription);
  const cap = prescription.hr_high;
  if (amount == null) {
    return [
      { label: "今日のメニュー", value: name },
      ...(cap != null ? [{ label: "心拍の上限", value: String(cap) }] : []),
    ];
  }
  const { value, unit, extra } = amount;
  return [
    {
      label: name,
      value,
      unit,
      notes: [
        ...(extra !== "" ? [extra] : []),
        ...(total != null && total !== `${value}${unit}`
          ? [`全部で${total}`]
          : []),
      ],
    },
    ...(cap != null
      ? [{ label: "心拍の上限", value: String(cap) }]
      : repsLead(prescription)),
  ];
}

/** Called off, changed or ticked off, with no run recorded for the day. */
const SETTLED: Record<string, [string, string]> = {
  skipped: ["やめた", "はやめました。"],
  replaced: ["変えた", "は別の内容に替えました。"],
  done: ["済み", "は実施済みです。"],
};

/** What to do today, or what was done (#1897). */
export default function Today({
  weeks,
  status,
  runs,
  todayIso,
}: {
  weeks: PlanWeek[];
  status: RecoveryStatus | null;
  runs: ActivitySummary[];
  todayIso: string;
}) {
  const day = weeks
    .flatMap((week) => week.days)
    .find((candidate) => candidate.date === todayIso);
  const prescription = prescriptionOn(weeks, todayIso);
  const activities = day?.activities ?? [];

  if (day != null && activities.length > 0) {
    const entry = mainRun(dayEntries(day, todayIso));
    const run = entry?.activity ?? activities[0];
    const km = activities.reduce(
      (sum, activity) => sum + (activity.total_distance_km ?? 0),
      0,
    );
    const minutes = activities.reduce(
      (sum, activity) => sum + (runMinutes(activity) ?? 0),
      0,
    );
    const hr = run.avg_heart_rate;
    const cap = entry?.hrCeiling ?? null;
    const asked =
      entry?.changedFrom ?? (entry?.target !== "" ? entry?.target : null);
    const inMinutes = asked != null && askedInMinutes(asked) && minutes > 0;
    const summary = runs.find((other) => other.activity_id === run.activity_id);
    return (
      <>
        <Leads
          items={[
            // In the unit it was asked in, so the two can be compared.
            {
              ...(inMinutes
                ? { label: "今日走った時間", value: String(minutes), unit: "分" }
                : {
                    label: "今日走った距離",
                    value: km > 0 ? km.toFixed(1) : null,
                    unit: "km",
                  }),
              notes: [
                ...(activities.length > 1 ? [`${activities.length}本の合計`] : []),
                ...(asked != null ? [`予定は${asked}`] : []),
                ...(inMinutes ? [`${km.toFixed(1)}km`] : []),
              ],
            },
            {
              label: "平均心拍",
              value: hr != null ? String(Math.round(hr)) : null,
              out: overCap(hr, cap),
              notes: cap != null ? [`上限は${cap}`] : [],
            },
          ]}
        />
        <Prose>
          {[
            entry?.changedFrom != null || entry == null ? "ラン" : entry.name,
            ...(run.avg_pace_seconds_per_km != null
              ? [`平均${formatPace(run.avg_pace_seconds_per_km)}`]
              : []),
          ].join("、")}
          。{" "}
          <NextLink to={`/activities/${run.activity_id}`}>
            このランを見る
          </NextLink>
        </Prose>
        {summary != null && <RunNote run={summary} />}
      </>
    );
  }
  if (prescription == null) {
    return (
      <>
        <p className="nx-call">メニューなし</p>
        <Prose>今日の予定は入っていません。</Prose>
      </>
    );
  }
  const reason =
    prescription.rationale != null && prescription.rationale !== ""
      ? sentence(prescription.rationale)
      : null;
  if (prescription.session_type === "rest") {
    return (
      <>
        <p className="nx-call">今日は休み</p>
        {reason != null && <Prose>{reason}</Prose>}
      </>
    );
  }
  if (!isAhead(prescription)) {
    const [word, text] = SETTLED[prescription.status];
    return (
      <>
        <p className="nx-call">{word}</p>
        <Prose>
          今日の{sessionText(prescription)}
          {text}
        </Prose>
      </>
    );
  }
  if (day != null && needsReview(status, prescription, todayIso)) {
    return (
      <>
        <p className="nx-call">走る前に見直し</p>
        <Prose>
          回復が低く、今日のメニューはその前に決めたものです。Claudeに{" "}
          <code className="nx-command">/daily-checkin</code>{" "}
          と送ると、今朝の状態に合わせて相談できます。
        </Prose>
        <Section title="元のメニュー">
          <WeekTable label="元のメニュー" days={[day]} todayIso={todayIso} />
        </Section>
      </>
    );
  }
  return (
    <>
      <Leads items={sessionLeads(prescription)} />
      <SessionSteps structure={prescription.structure ?? null} />
      {reason != null && <Prose>{reason}</Prose>}
    </>
  );
}

/**
 * Tomorrow, for the evening before. One sentence while the week's table below
 * holds the day; the whole line, note included, once it is in the next week.
 */
export function Tomorrow({
  weeks,
  todayIso,
}: {
  weeks: PlanWeek[];
  todayIso: string;
}) {
  const date = addDays(todayIso, 1);
  const week = weeks.find((candidate) =>
    candidate.days.some((day) => day.date === date),
  );
  const prescription = prescriptionOn(weeks, date);
  if (week == null || prescription == null) {
    return null;
  }
  if (!week.days.some((day) => day.date === todayIso)) {
    return (
      <Section title={`明日${WIDE_SPACE}${longDate(date)} ${weekdayName(date)}曜`}>
        <WeekTable
          label="明日のメニュー"
          days={week.days.filter((day) => day.date === date)}
          todayIso={todayIso}
        />
      </Section>
    );
  }
  if (prescription.status === "skipped") {
    return <Prose>明日の{sessionText(prescription)}はやめました。</Prose>;
  }
  return (
    <Prose>
      明日は
      {prescription.session_type === "rest"
        ? "休み"
        : sessionKind(prescription) === "other"
          ? purposeLabel(prescription)
          : sessionText(prescription)}
      です。
    </Prose>
  );
}
