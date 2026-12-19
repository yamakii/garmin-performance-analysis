import type { JSX } from "react";
import { Link } from "react-router-dom";
import type { PlanWeek } from "../../types";
import { formatBpmValue, formatPaceValue } from "../../utils/format";
import {
  type DayEntry,
  dayEntries,
  distanceRun,
  ladderStepOn,
} from "../../utils/planDay";
import { shortDate } from "../../utils/planLabels";
import { dayOfMonthLabel, weekdayLabels } from "../../utils/week";
import { SESSION_FILL, SESSION_NAME } from "./sessionLook";

const ROW =
  "flex min-h-[58px] items-center gap-2 px-2 py-1.5 [overflow-wrap:anywhere]";

/** The line under the name: how it was run, or what there is to know first. */
function detail(entry: DayEntry): string {
  if (entry.activity != null) {
    const { avg_pace_seconds_per_km: pace, avg_heart_rate: hr } =
      entry.activity;
    return `${formatPaceValue(pace)}/km ${formatBpmValue(hr)}bpm`;
  }
  if (entry.skipped) {
    return "やらなかった";
  }
  if (entry.ahead) {
    return entry.hrCeiling != null ? `${entry.hrCeiling}bpm以下` : "";
  }
  return entry.reason ?? (entry.kind !== "other" ? "記録なし" : "");
}

function EntryRow({
  entry,
  dateLabel,
  isToday,
}: {
  entry: DayEntry;
  /** Empty from the day's second entry on. */
  dateLabel: string;
  isToday: boolean;
}): JSX.Element {
  const { activity, kind } = entry;
  const race = activity != null && kind === "race";
  const quiet = race ? "text-hairline" : "text-ink-muted";
  const nameClass =
    activity != null
      ? `font-bold ${SESSION_NAME[kind]}`
      : !entry.ahead
        ? "text-ink-muted"
        : kind === "race"
          ? "font-bold text-ink"
          : SESSION_NAME[kind];
  const line = detail(entry);
  const body = (
    <>
      <span
        className={`w-12 shrink-0 font-mono text-sm ${
          race ? quiet : isToday ? "font-semibold text-accent" : quiet
        }`}
      >
        {dateLabel}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={`text-[15px] ${nameClass}`}>
          {entry.skipped ? <s>{entry.name}</s> : entry.name}
          {isToday && dateLabel !== "" && (
            <span className="ml-1.5 text-xs font-normal">今日</span>
          )}
        </span>
        {line !== "" && <span className={`text-[13px] ${quiet}`}>{line}</span>}
        {entry.changedFrom != null && (
          <span className={`text-[13px] ${quiet}`}>
            予定: {entry.changedFrom}
          </span>
        )}
      </span>
      {activity != null ? (
        <span
          className={`font-mono text-lg font-semibold ${race ? "text-paper" : "text-ink"}`}
        >
          {activity.total_distance_km != null
            ? activity.total_distance_km.toFixed(1)
            : "—"}
          <span className="text-xs font-normal">km</span>
        </span>
      ) : (
        <span className="max-w-[45%] text-right font-mono text-[15px] text-ink-muted">
          {entry.target}
        </span>
      )}
      <span aria-hidden="true" className={`w-2.5 ${race ? quiet : "text-accent"}`}>
        {activity != null ? "›" : ""}
      </span>
    </>
  );
  return activity != null ? (
    <Link
      to={`/activities/${activity.activity_id}`}
      className={`${ROW} ${SESSION_FILL[kind]}`}
    >
      {body}
    </Link>
  ) : (
    <div className={ROW}>{body}</div>
  );
}

/**
 * This week, one day per line — how a phone shows it on Plan and Home (#1761).
 *
 * The month grid needs seven columns of text, which a phone does not have, so
 * the week being lived gets the width instead. This is also where a rest day
 * gives its reason: there is room for the sentence here.
 */
export default function WeekList({
  week,
  weekStartDay,
  todayIso,
  heading = true,
}: {
  week: PlanWeek;
  weekStartDay: number;
  todayIso: string;
  /** False where the page already heads the block with 今週. */
  heading?: boolean;
}): JSX.Element {
  const weekdays = weekdayLabels(weekStartDay);
  const km = distanceRun(week.days);
  return (
    <section className="flex flex-col gap-2">
      {heading && (
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold">
            今週 {shortDate(week.week_start)}〜{shortDate(week.week_end)}
          </h2>
          {km > 0 && (
            <span className="font-mono text-[13px] text-ink-muted">{km.toFixed(1)}km</span>
          )}
        </div>
      )}
      <ul className="border-t border-ink">
        {week.days.map((day, index) => {
          const entries = dayEntries(
            day,
            todayIso,
            ladderStepOn(week, day.date, todayIso),
          );
          const isToday = day.date === todayIso;
          const dateLabel = `${dayOfMonthLabel(day.date)} ${weekdays[index]}`;
          return (
            <li key={day.date} className="border-b border-hairline">
              {entries.length === 0 ? (
                <div className={ROW}>
                  <span
                    className={`w-12 shrink-0 font-mono text-sm ${
                      isToday ? "font-semibold text-accent" : "text-ink-muted"
                    }`}
                  >
                    {dateLabel}
                  </span>
                  <span className="text-[13px] text-ink-muted">予定なし</span>
                </div>
              ) : (
                entries.map((entry, position) => (
                  <EntryRow
                    key={entry.key}
                    entry={entry}
                    dateLabel={position === 0 ? dateLabel : ""}
                    isToday={isToday}
                  />
                ))
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
