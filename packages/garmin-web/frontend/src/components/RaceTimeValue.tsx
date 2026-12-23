import type { JSX } from "react";
import { formatDuration } from "../utils/format";
import type { ShownRaceTime } from "../utils/raceTime";

/** A race's time, with its mark when it is not a final net time (#1852). */
export default function RaceTimeValue({
  time,
}: {
  time: ShownRaceTime;
}): JSX.Element {
  return (
    <span className="whitespace-nowrap">
      {formatDuration(time.seconds)}
      {time.mark != null && (
        <>
          <span className="text-xs"> </span>
          <span className="inline-block rounded-sm border border-ink-muted px-1 py-[3px] align-middle font-sans text-xs leading-none font-bold text-ink-soft">
            {time.mark}
          </span>
        </>
      )}
    </span>
  );
}
