import type { JSX } from "react";
import { Link } from "react-router-dom";
import type { LadderStep, MonthPlan, PlanDay } from "../../types";
import { dayEntries, distanceRun, ladderStepOn } from "../../utils/planDay";
import { shortDate } from "../../utils/planLabels";
import { dayOfMonthLabel, fillWeeks, weekdayLabels } from "../../utils/week";
import SessionLegend from "./SessionLegend";
import { SESSION_FILL } from "./sessionLook";

function MiniDay({
  day,
  isToday,
  isThisWeek,
  ladderStep,
}: {
  day: PlanDay;
  isToday: boolean;
  isThisWeek: boolean;
  ladderStep: LadderStep | null;
}): JSX.Element {
  const entries = dayEntries(day, ladderStep);
  const runs = entries.filter((entry) => entry.activity != null);
  // Two runs on one day share the square: the total is shown, the longer opens.
  const main = runs.reduce<(typeof runs)[number] | null>(
    (best, entry) =>
      (entry.activity?.total_distance_km ?? 0) >
      (best?.activity?.total_distance_km ?? -1)
        ? entry
        : best,
    null,
  );
  const ahead = entries.find(
    (entry) =>
      (entry.kind === "long" || entry.kind === "race") &&
      entry.activity == null &&
      !entry.skipped,
  );
  const km = /^([\d.]+)km/.exec(ahead?.target ?? "")?.[1] ?? null;
  const total = distanceRun([day]);

  const fill =
    main != null && day.in_month && SESSION_FILL[main.kind] !== ""
      ? SESSION_FILL[main.kind]
      : isThisWeek
        ? "bg-well"
        : "";
  const ring = isToday
    ? "shadow-[inset_0_0_0_2px_var(--color-accent)]"
    : ahead != null
      ? "shadow-[inset_0_0_0_1px_var(--color-accent)]"
      : "";
  const ink = !day.in_month
    ? "text-ink-muted"
    : main?.kind === "race"
      ? "text-paper"
      : "text-ink";
  const className = `flex min-h-11 flex-col items-center justify-center font-mono ${ink} ${fill} ${ring}`;
  const body = (
    <>
      <span className="text-xs">{dayOfMonthLabel(day.date)}</span>
      <span className="min-h-[19px] text-[13px] font-semibold">
        {main != null ? Math.round(total) : km != null ? `(${km})` : ""}
      </span>
    </>
  );
  return main?.activity != null ? (
    <Link
      to={`/activities/${main.activity.activity_id}`}
      aria-label={`${shortDate(day.date)} ${main.name} ${total}km の詳細`}
      className={className}
    >
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

/**
 * The month small enough for a phone: a distance per day, no sideways scroll
 * (#1761). Each run's square opens it, and is at least 44px tall to tap.
 */
export default function MiniMonth({
  plan,
  todayIso,
}: {
  plan: MonthPlan;
  todayIso: string;
}): JSX.Element {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold">{Number(plan.month.slice(5))}月</h2>
        <span className="text-[13px] text-ink-muted">
          数字は km、( ) はこれから
        </span>
      </div>
      <div
        aria-hidden="true"
        className="grid grid-cols-7 border-b border-ink pb-1 text-center text-xs text-ink-muted"
      >
        {weekdayLabels(plan.week_start_day).map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5">
        {fillWeeks(plan).flatMap((week) =>
          week.days.map((day) => (
            <MiniDay
              key={day.date}
              day={day}
              isToday={day.date === todayIso}
              isThisWeek={
                week.week_start <= todayIso && todayIso <= week.week_end
              }
              ladderStep={ladderStepOn(week, day.date, todayIso)}
            />
          )),
        )}
      </div>
      <SessionLegend />
    </section>
  );
}
