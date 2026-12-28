import type { LadderStep, PlanDay } from "../../types";
import { NextLink } from "../parts";
import SessionSteps from "./SessionSteps";
import { NOTHING_PLANNED, sentence, weekRows, type WeekRow } from "./sessions";

function Name({ row }: { row: WeekRow }) {
  if (row.activityId != null) {
    return <NextLink to={`/activities/${row.activityId}`}>{row.name}</NextLink>;
  }
  if (row.name === NOTHING_PLANNED) {
    return <span className="nx-week-none">{row.name}</span>;
  }
  return row.dropped ? <s>{row.name}</s> : <>{row.name}</>;
}

/**
 * Days of the plan, one line per session: what is asked while it is ahead, what
 * was run once it is behind, with the plan under it (#1897). Blue is what was
 * run. Shared by the home, plan and weekly-review pages.
 */
export default function WeekTable({
  label,
  days,
  todayIso,
  ladderOn,
  givenAbove,
}: {
  /** What the table is, for a screen reader. */
  label: string;
  days: PlanDay[];
  todayIso: string;
  /** The block's long run, on a day that still owes it. */
  ladderOn?: (date: string) => LadderStep | null;
  /**
   * The one session whose note and steps the page already gives, and what
   * stands under it here instead; "" for nothing.
   */
  givenAbove?: { prescriptionId: number; note: string } | null;
}) {
  return (
    <table className="nx-week" aria-label={label}>
      <thead>
        <tr>
          <th scope="col">日</th>
          <th scope="col">内容</th>
          <th scope="col">心拍</th>
          <th scope="col">量</th>
        </tr>
      </thead>
      {weekRows(days, todayIso, ladderOn).map((row) => {
        const ran = row.activityId != null;
        const given =
          givenAbove != null &&
          row.prescriptionId === givenAbove.prescriptionId &&
          !ran &&
          !row.dropped;
        const note = given ? givenAbove.note : row.note;
        const structure = given ? null : row.structure;
        return (
          <tbody
            key={row.key}
            className={row.isToday ? "nx-week-today" : undefined}
          >
            <tr>
              <th scope="row">{row.day}</th>
              <td>
                <Name row={row} />
              </td>
              <td className={row.hrOut ? "nx-out" : undefined}>{row.hr}</td>
              <td className={ran ? "nx-week-ran" : undefined}>
                {row.dropped ? <s>{row.amount}</s> : row.amount}
              </td>
            </tr>
            {(note !== "" || structure != null) && (
              <tr className="nx-week-more">
                <td />
                <td colSpan={3}>
                  <SessionSteps structure={structure} />
                  {note !== "" && (
                    <p>{ran || row.dropped ? note : sentence(note)}</p>
                  )}
                </td>
              </tr>
            )}
          </tbody>
        );
      })}
    </table>
  );
}
