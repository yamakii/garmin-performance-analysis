import type { JSX } from "react";
import { Link } from "react-router-dom";
import type { ActivitySummary } from "../../types";
import { formatBpmValue, formatDuration, formatPaceValue } from "../../utils/format";
import { type RaceLeg, timeDifference } from "../../utils/raceDay";
import VerdictLine from "../VerdictLine";

/** "6分08秒 速い" / "同じ" — this time against another. */
function against(seconds: number, other: number): string {
  const gap = Math.round(seconds - other);
  return gap === 0
    ? "同じ"
    : `${timeDifference(gap)} ${gap < 0 ? "速い" : "遅い"}`;
}

/** The finishing time and what it was run for, in the place of the verdict. */
export function RaceTime({
  seconds,
  target,
}: {
  seconds: number;
  target: number | null;
}): JSX.Element {
  return (
    <VerdictLine
      size="sub"
      verdict={formatDuration(seconds)}
      rest={
        // On a phone the comparison takes its own line, whole.
        <span className="max-md:block max-md:text-base">
          <span className="max-md:hidden"> · </span>
          {target != null
            ? `目標 ${formatDuration(target)} より ${against(seconds, target)}`
            : "目標タイムなし"}
        </span>
      }
    />
  );
}

/**
 * How the race was paced and how it stands against earlier runs of the same
 * distance (#1840): the two questions a finish leaves open.
 */
export default function RaceResult({
  seconds,
  legs,
  earlier,
}: {
  seconds: number;
  legs: RaceLeg[];
  earlier: ActivitySummary[];
}): JSX.Element | null {
  if (legs.length === 0 && earlier.length === 0) {
    return null;
  }
  return (
    <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
      {legs.length > 0 && (
        <section aria-label="ペースの運び">
          <h2 className="mb-2 text-[15px] font-bold text-ink">ペースの運び</h2>
          <ul className="border-t border-hairline">
            {legs.map((leg) => (
              <li
                key={leg.name}
                className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-hairline py-2"
              >
                <span className="text-[15px] text-ink">{leg.name}</span>
                <span className="font-mono text-[15px] text-ink">
                  {formatPaceValue(leg.paceSecPerKm)}/km
                  {leg.heartRate != null && (
                    <span className="ml-3 text-[13px] text-ink-muted">
                      {formatBpmValue(leg.heartRate)}bpm
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {earlier.length > 0 && (
        <section aria-label="同じ距離のこれまで">
          <h2 className="mb-2 text-[15px] font-bold text-ink">
            同じ距離のこれまで
          </h2>
          <ul className="border-t border-hairline">
            {earlier.map((run) => (
              <li
                key={run.activity_id}
                className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-hairline py-2"
              >
                <Link
                  to={`/activities/${run.activity_id}`}
                  className="font-mono text-[13px]"
                >
                  {run.activity_date.slice(0, 10).replaceAll("-", "/")}
                </Link>
                <span className="font-mono text-[15px] text-ink">
                  {formatDuration(run.total_time_seconds)}
                  <span className="ml-3 text-[13px] text-ink-muted">
                    今回が{against(seconds, run.total_time_seconds ?? seconds)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
