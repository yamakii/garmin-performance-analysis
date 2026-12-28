import type { ComponentProps } from "react";
import type { LadderStep, PlanDay } from "../../types";
import { NextLink } from "../parts";
import SessionSteps from "./SessionSteps";
import { NOTHING_PLANNED, sentence, weekRows, type WeekRow } from "./sessions";

function Name({ row, titled }: { row: WeekRow; titled: boolean }) {
  const name = titled && row.title !== "" ? row.title : row.name;
  if (row.activityId != null) {
    return <NextLink to={`/activities/${row.activityId}`}>{name}</NextLink>;
  }
  if (row.name === NOTHING_PLANNED) {
    return <span className="nx-week-none">{row.name}</span>;
  }
  return row.dropped ? <s>{name}</s> : <>{name}</>;
}

/** "20分", and what rides on it in small type: the column is narrow. */
function Amount({ text }: { text: string }) {
  const [value, ...extra] = text.split(" ");
  return (
    <>
      {value}
      {extra.length > 0 && (
        <>
          {" "}
          <small>{extra.join(" ")}</small>
        </>
      )}
    </>
  );
}

/** Lines of a week as they stand; `WeekTable` makes them from the plan. */
export function WeekLines({
  label,
  rows,
  comments = false,
  givenAbove,
}: {
  /** What the table is, for a screen reader. */
  label: string;
  rows: WeekRow[];
  /** Also say what the coach called, wrote about and marked each session. */
  comments?: boolean;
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
      {rows.map((row) => {
        const ran = row.activityId != null;
        const given =
          givenAbove != null &&
          row.prescriptionId === givenAbove.prescriptionId &&
          !ran &&
          !row.dropped;
        const note = given ? givenAbove.note : row.note;
        const structure = given ? null : row.structure;
        const comment = comments ? row.comment : "";
        const bare = row.hr === "" && row.amount === "";
        return (
          <tbody
            key={row.key}
            className={row.isToday ? "nx-week-today" : undefined}
          >
            <tr>
              <th scope="row">{row.day}</th>
              <td colSpan={bare ? 3 : undefined}>
                <Name row={row} titled={comments} />
                {comments && row.care !== "" && (
                  <span className="nx-week-care">{row.care}</span>
                )}
              </td>
              {!bare && (
                <>
                  <td className={row.hrOut ? "nx-out" : undefined}>{row.hr}</td>
                  <td className={ran ? "nx-week-ran" : undefined}>
                    {row.dropped ? (
                      <s>
                        <Amount text={row.amount} />
                      </s>
                    ) : (
                      <Amount text={row.amount} />
                    )}
                  </td>
                </>
              )}
            </tr>
            {(note !== "" || comment !== "" || structure != null) && (
              <tr className="nx-week-more">
                <td />
                <td colSpan={3}>
                  <SessionSteps structure={structure} />
                  {note !== "" && (
                    <p
                      className={note === comment ? "nx-week-comment" : undefined}
                    >
                      {ran || row.dropped ? note : sentence(note)}
                    </p>
                  )}
                  {comment !== "" && comment !== note && (
                    <p className="nx-week-comment">{sentence(comment)}</p>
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

/**
 * Days of the plan, one line per session: what is asked while it is ahead, what
 * was run once it is behind, with the plan under it (#1897). Blue is what was
 * run. Shared by the home, plan and weekly-review pages.
 */
export default function WeekTable({
  days,
  todayIso,
  ladderOn,
  ...lines
}: {
  days: PlanDay[];
  todayIso: string;
  /** The block's long run, on a day that still owes it. */
  ladderOn?: (date: string) => LadderStep | null;
} & Omit<ComponentProps<typeof WeekLines>, "rows">) {
  return <WeekLines {...lines} rows={weekRows(days, todayIso, ladderOn)} />;
}
