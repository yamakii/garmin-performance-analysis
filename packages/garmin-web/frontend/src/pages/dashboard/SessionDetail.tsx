import type { JSX } from "react";
import type { Prescription } from "../../types";
import { sessionName } from "../../utils/planDay";
import { sessionStepLines, sessionTotal } from "../../utils/sessionSteps";

/**
 * What a session is made of, one line per step, and the time it takes in all
 * (#1837). Nothing is drawn for a session that is a single step: its name
 * already says everything.
 */
export default function SessionDetail({
  prescription,
}: {
  prescription: Prescription;
}): JSX.Element | null {
  const lines = sessionStepLines(prescription.structure);
  if (lines.length === 0) {
    return null;
  }
  const total = sessionTotal(prescription.structure);
  return (
    <div className="max-w-[640px]">
      <ul aria-label="段取り" className="border-t border-hairline">
        {lines.map((line, index) => (
          <li
            // A session may hold the same step twice; its place tells them apart.
            // eslint-disable-next-line react-x/no-array-index-key
            key={`${index}:${line.name}`}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 border-b border-hairline py-2 md:grid-cols-[12rem_7rem_minmax(0,1fr)]"
          >
            <span className="text-[15px] text-ink">{line.name}</span>
            <span className="text-right font-mono text-[15px] font-medium text-ink md:text-left">
              {line.amount}
            </span>
            {line.detail !== "" && (
              <span className="col-span-2 font-mono text-[13px] text-ink-muted md:col-span-1">
                {line.detail}
              </span>
            )}
          </li>
        ))}
      </ul>
      {total != null && !sessionName(prescription).endsWith(` ${total}`) && (
        <p className="mt-2 text-[13px] text-ink-muted">全部で {total}</p>
      )}
    </div>
  );
}
