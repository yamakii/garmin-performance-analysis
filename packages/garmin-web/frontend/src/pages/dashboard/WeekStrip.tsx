import type { JSX } from "react";
import DayCell from "../../components/plan/DayCell";
import WeekList from "../../components/plan/WeekList";
import type { PlanWeek } from "../../types";
import { ladderStepOn } from "../../utils/planDay";
import { weekdayLabels } from "../../utils/week";

// `minmax(0, 1fr)` keeps the seven columns equal whatever a cell holds (#1143).
const ROW_CLASS = "grid grid-cols-[repeat(7,minmax(0,1fr))]";

/**
 * The week at a glance on the home page.
 *
 * It draws a day with the Plan page's own parts, so the two pages cannot word
 * or colour the same day differently. A phone gets one day per line, because
 * seven columns of text do not fit it.
 */
export default function WeekStrip({
  week,
  weekStartDay,
  todayIso,
}: {
  week: PlanWeek;
  weekStartDay: number;
  /** Today's ISO date, so the highlight is testable without a clock. */
  todayIso: string;
}): JSX.Element {
  return (
    <>
      <div className="md:hidden">
        <WeekList
          week={week}
          weekStartDay={weekStartDay}
          todayIso={todayIso}
          heading={false}
        />
      </div>
      <div role="table" aria-label="今週" className="hidden md:block">
        <div role="row" className={`${ROW_CLASS} border-b border-ink`}>
          {weekdayLabels(weekStartDay).map((label) => (
            <div
              key={label}
              role="columnheader"
              className="py-1.5 pl-2 text-xs text-ink-muted"
            >
              {label}
            </div>
          ))}
        </div>
        <div
          role="row"
          className={`${ROW_CLASS} border-b border-l border-hairline`}
        >
          {week.days.map((day) => (
            <DayCell
              key={day.date}
              // The week is the unit here, so a day of the next month is as
              // much part of it as the others.
              day={{ ...day, in_month: true }}
              todayIso={todayIso}
              ladderStep={ladderStepOn(week, day.date, todayIso)}
            />
          ))}
        </div>
      </div>
    </>
  );
}
