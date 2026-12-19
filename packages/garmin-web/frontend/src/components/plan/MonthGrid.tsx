import { Fragment, type JSX } from "react";
import { Link } from "react-router-dom";
import type { MonthPlan, PlanWeek, TrainingBlock } from "../../types";
import { toIsoDate } from "../../utils/format";
import {
  distanceRun,
  ladderStepOn,
  plannedRuns,
  wasRun,
} from "../../utils/planDay";
import { phaseLabel, shortDate } from "../../utils/planLabels";
import { fillWeeks, weekRowLabel, weekdayLabels } from "../../utils/week";
import DayCell from "./DayCell";

/**
 * The shared column geometry: the week header, then the seven days.
 *
 * Every row is its own grid, so the seven day columns only line up while they
 * resolve to the same width on every row. `1fr` is `minmax(auto, 1fr)`, which
 * lets a row holding one unbreakable token widen that column and knock the
 * whole row out of step with the header (#1143); `minmax(0, 1fr)` keeps the
 * track free to shrink, and the cells wrap instead.
 */
const ROW_CLASS = "grid grid-cols-[88px_repeat(7,minmax(0,1fr))]";

/** The blocks that begin in `week`, or are already running on the first row. */
function blocksOpening(
  blocks: TrainingBlock[],
  week: PlanWeek,
  isFirst: boolean,
): TrainingBlock[] {
  return blocks.filter((block) => {
    const start = block.start_date ?? "";
    const end = block.end_date ?? "9999-12-31";
    return (
      start <= week.week_end &&
      end >= week.week_start &&
      (isFirst || start >= week.week_start)
    );
  });
}

/** "8/24〜10/11 · ポイント練 週2 · 体重 微減" */
function blockDetail(block: TrainingBlock): string {
  const parts: string[] = [];
  if (block.start_date != null || block.end_date != null) {
    const [from, to] = [block.start_date, block.end_date].map((date) =>
      date != null ? shortDate(date) : "",
    );
    parts.push(`${from}〜${to}`);
  }
  if (block.quality_sessions_per_week != null) {
    parts.push(`ポイント練 週${block.quality_sessions_per_week}`);
  }
  if (block.weight_mode != null && block.weight_mode !== "") {
    parts.push(`体重 ${block.weight_mode}`);
  }
  return parts.join(" · ");
}

/** The phase as a heading over the weeks it covers. */
function PhaseRow({ block }: { block: TrainingBlock }): JSX.Element {
  return (
    <div role="row" className="border-b border-hairline bg-well">
      <div
        role="cell"
        aria-colspan={8}
        className="flex flex-wrap items-baseline gap-x-3 px-2.5 py-1.5 text-[13px]"
      >
        <strong>{phaseLabel(block.phase)}期</strong>
        {block.title != null && block.title !== "" && (
          <span className="text-ink-soft">{block.title}</span>
        )}
        <span className="text-ink-muted">{blockDetail(block)}</span>
      </div>
    </div>
  );
}

/** The week's own column: its review, what was run, and how many runs. */
function WeekHeader({ week }: { week: PlanWeek }): JSX.Element {
  const km = distanceRun(week.days);
  const runs = week.days.flatMap(plannedRuns);
  const planned = week.days.some((day) => day.prescriptions.length > 0);
  return (
    <div
      role="rowheader"
      className="flex flex-col gap-0.5 border-r border-hairline py-2 pr-1.5"
    >
      <Link
        to={`/weekly-reviews/${week.week_start}`}
        className={`text-[13px] font-bold ${
          week.review_exists ? "text-accent" : "text-ink"
        }`}
      >
        {weekRowLabel(week.week_start)}
      </Link>
      {km > 0 && (
        <p className="font-mono text-[15px] font-medium text-ink">
          {km.toFixed(1)}km
        </p>
      )}
      <p className="text-xs text-ink-muted">
        {runs.length > 0
          ? `ラン ${runs.filter(wasRun).length}/${runs.length}本`
          : planned
            ? ""
            : "未処方"}
      </p>
    </div>
  );
}

/**
 * The month as a calendar: one row per week, columns ordered from the athlete's
 * `week_start_day` (Monday start → the Sunday long run is the last column).
 *
 * It is a CSS grid carrying table roles rather than a `<table>`, so the rows
 * keep one column geometry while the grid stays navigable as the table it
 * reads as. A phase is a heading row over the weeks it covers (#1761): it has
 * the width to state itself in full, which a band as wide as its block did not.
 */
export default function MonthGrid({
  plan,
  today = new Date(),
}: {
  plan: MonthPlan;
  /** Injectable clock for tests. */
  today?: Date;
}): JSX.Element {
  const todayIso = toIsoDate(today);
  return (
    <div className="overflow-x-auto">
      <div role="table" aria-label="月間プラン" className="min-w-[720px]">
        <div role="rowgroup">
          <div role="row" className={`${ROW_CLASS} border-b border-ink`}>
            {["週", ...weekdayLabels(plan.week_start_day)].map(
              (label, index) => (
                <div
                  key={label}
                  role="columnheader"
                  className={`py-1.5 text-xs text-ink-muted ${index > 0 ? "pl-2" : ""}`}
                >
                  {label}
                </div>
              ),
            )}
          </div>
        </div>
        <div role="rowgroup">
          {fillWeeks(plan).map((week, index) => (
            <Fragment key={week.week_start}>
              {blocksOpening(plan.blocks, week, index === 0).map((block) => (
                <PhaseRow key={block.block_id} block={block} />
              ))}
              <div
                role="row"
                className={`${ROW_CLASS} border-b border-hairline`}
              >
                <WeekHeader week={week} />
                {week.days.map((day) => (
                  <DayCell
                    key={day.date}
                    day={day}
                    isToday={day.date === todayIso}
                    ladderStep={ladderStepOn(week, day.date, todayIso)}
                  />
                ))}
              </div>
            </Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}
