import type { JSX } from "react";
import { Link } from "react-router-dom";
import type { LadderStep, PlanDay } from "../../types";
import { formatBpmValue, formatPaceValue } from "../../utils/format";
import { type DayEntry, dayEntries } from "../../utils/planDay";
import { shortDate } from "../../utils/planLabels";
import { dayOfMonthLabel } from "../../utils/week";
import { SESSION_FILL, SESSION_NAME } from "./sessionLook";

/** A recorded run: name, distance, then pace and heart rate, as one link. */
function RunEntry({
  entry,
  date,
  muted,
  stretched,
}: {
  entry: DayEntry;
  date: string;
  muted: boolean;
  /** Spread the link over the whole cell; only when it is the only one. */
  stretched: boolean;
}): JSX.Element | null {
  const activity = entry.activity;
  if (activity == null) {
    return null;
  }
  const race = !muted && entry.kind === "race";
  const quiet = race ? "text-hairline" : "text-ink-muted";
  const km =
    activity.total_distance_km != null
      ? activity.total_distance_km.toFixed(1)
      : "—";
  return (
    <Link
      to={`/activities/${activity.activity_id}`}
      aria-label={`${shortDate(date)} ${entry.name} ${km}km の詳細`}
      className={`flex flex-col gap-0.5 ${
        stretched ? "after:absolute after:inset-0 after:content-['']" : ""
      }`}
    >
      <span
        className={`text-[13px] font-bold ${
          muted ? "text-ink-muted" : SESSION_NAME[entry.kind]
        }`}
      >
        {entry.name}
      </span>
      <span
        className={`font-mono text-[17px] leading-tight font-semibold ${
          muted ? "text-ink-muted" : race ? "text-paper" : "text-ink"
        }`}
      >
        {km}
        <span className="text-xs font-normal">km</span>
      </span>
      <span className={`font-mono text-xs ${quiet}`}>
        {formatPaceValue(activity.avg_pace_seconds_per_km)}/km
        <br />
        {formatBpmValue(activity.avg_heart_rate)}bpm
      </span>
      {entry.changedFrom != null && (
        <span className="text-xs text-ink-muted">予定: {entry.changedFrom}</span>
      )}
    </Link>
  );
}

/** Anything without a recorded run: still ahead, not done, or not a run. */
function PlainEntry({
  entry,
  muted,
}: {
  entry: DayEntry;
  muted: boolean;
}): JSX.Element {
  if (entry.rest) {
    return <p className="text-[13px] text-ink-muted">{entry.name}</p>;
  }
  if (entry.skipped) {
    return (
      <p className="text-xs text-ink-muted">
        <s>{[entry.name, entry.target].filter(Boolean).join(" ")}</s>
        <span className="block">やらなかった</span>
      </p>
    );
  }
  if (entry.changedFrom != null) {
    return (
      <p className="text-xs text-ink-muted">
        {entry.name}
        <span className="block">予定: {entry.changedFrom}</span>
      </p>
    );
  }
  if (entry.kind === "other") {
    return (
      <p className="text-xs text-ink-muted">
        {[entry.name, entry.target].filter(Boolean).join(" ")}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-0.5">
      <p
        className={`text-[13px] ${
          muted || entry.kind === "race"
            ? "text-ink-muted"
            : SESSION_NAME[entry.kind]
        }`}
      >
        {entry.name}
      </p>
      {entry.target !== "" && (
        <p className="font-mono text-[15px] leading-tight text-ink-soft">
          {entry.target}
        </p>
      )}
      {entry.hrCeiling != null && (
        <p className="font-mono text-xs text-ink-muted">≤{entry.hrCeiling}bpm</p>
      )}
    </div>
  );
}

/**
 * One day of the month grid.
 *
 * What was run carries the weight: the distance is the largest thing in the
 * cell, the fill says what kind of session it was, and the cell opens that
 * run. Plans still ahead are outlined or plain, and a rest day is one quiet
 * word, because the reason belongs to the week list and the review.
 */
export default function DayCell({
  day,
  isToday = false,
  ladderStep = null,
}: {
  day: PlanDay;
  isToday?: boolean;
  /** The block's long-run target, when the day still owes it. */
  ladderStep?: LadderStep | null;
}): JSX.Element {
  const entries = dayEntries(day, ladderStep);
  const runs = entries.filter((entry) => entry.activity != null);
  const muted = !day.in_month;
  const main = runs[0] ?? null;
  const fill = main != null && !muted ? SESSION_FILL[main.kind] : "";
  const longAhead = entries.some(
    (entry) =>
      entry.kind === "long" && entry.activity == null && !entry.skipped,
  );
  const ring = isToday
    ? "shadow-[inset_0_0_0_2px_var(--color-accent)]"
    : longAhead
      ? "shadow-[inset_0_0_0_1px_var(--color-accent)]"
      : "";
  const dateLabel = muted ? shortDate(day.date) : dayOfMonthLabel(day.date);

  return (
    <div
      role="cell"
      // `min-w-0` keeps the cell from widening its grid column, and the
      // inherited `overflow-wrap` breaks a token with no break opportunity
      // (#1143).
      className={`relative flex min-h-[84px] min-w-0 flex-col items-start gap-1 border-r border-hairline p-2 [overflow-wrap:anywhere] ${fill} ${ring}`}
    >
      {isToday ? (
        <p className="rounded-sm bg-accent px-1.5 font-mono text-xs font-semibold text-paper">
          {dateLabel} 今日
        </p>
      ) : (
        <p
          className={`font-mono text-xs ${
            main?.kind === "race" && !muted ? "text-hairline" : "text-ink-muted"
          }`}
        >
          {dateLabel}
        </p>
      )}
      {entries.map((entry) =>
        entry.activity != null ? (
          <RunEntry
            key={entry.key}
            entry={entry}
            date={day.date}
            muted={muted}
            stretched={runs.length === 1}
          />
        ) : (
          <PlainEntry key={entry.key} entry={entry} muted={muted} />
        ),
      )}
    </div>
  );
}
