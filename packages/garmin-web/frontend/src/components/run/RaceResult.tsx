import type { JSX } from "react";
import { Link } from "react-router-dom";
import type { ActivitySummary } from "../../types";
import { formatBpmValue, formatDuration, formatPaceValue } from "../../utils/format";
import { type RaceLeg, timeDifference } from "../../utils/raceDay";
import {
  compareRaceTimes,
  raceTime,
  type RaceTimes,
} from "../../utils/raceTime";
import RaceTimeValue from "../RaceTimeValue";

/** "6分08秒 速い" / "同じ" — a gap in seconds, below zero when faster. */
function against(seconds: number): string {
  const gap = Math.round(seconds);
  return gap === 0
    ? "同じ"
    : `${timeDifference(gap)} ${gap < 0 ? "速い" : "遅い"}`;
}

/**
 * The time the race is remembered by and what it was run for, in the place of
 * the verdict; the other times it has follow in one small line (#1852).
 */
export function RaceTime({
  times,
  target,
}: {
  times: RaceTimes;
  target: number | null;
}): JSX.Element | null {
  const { official, watch } = times;
  const time = raceTime(official, watch);
  if (time == null) {
    return null;
  }
  const others = [
    time.mark === "発表" ? "大会の発表にネットかグロスかの記載なし" : null,
    time.mark !== "グロス" && official.official_gross_seconds != null
      ? `グロス ${formatDuration(official.official_gross_seconds)}`
      : null,
    time.mark === "時計"
      ? "正式タイムはまだ入っていません"
      : watch != null
        ? `時計 ${formatDuration(watch)}`
        : null,
  ].filter((part) => part != null);
  return (
    <section aria-label="ゴールタイム" className="flex flex-col gap-1">
      <p className="font-mono text-[36px] leading-[1.15] font-semibold text-ink">
        <RaceTimeValue time={time} />
      </p>
      <p className="text-base text-ink-soft">
        {target != null
          ? `目標 ${formatDuration(target)} より ${against(time.seconds - target)}`
          : "目標タイムなし"}
      </p>
      {others.length > 0 && (
        <p className="text-[13px] text-ink-muted">{others.join(" · ")}</p>
      )}
    </section>
  );
}

/**
 * How the race was paced and how it stands against earlier runs of the same
 * distance (#1840): the two questions a finish leaves open.
 */
export default function RaceResult({
  times,
  legs,
  earlier,
}: {
  times: RaceTimes;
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
              <EarlierRun key={run.activity_id} run={run} times={times} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** One earlier run of the distance; a registered race goes by its name. */
function EarlierRun({
  run,
  times,
}: {
  run: ActivitySummary;
  times: RaceTimes;
}): JSX.Element {
  const watch = run.total_time_seconds;
  const time = raceTime(run, watch);
  const compared = compareRaceTimes(times, { official: run, watch });
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-hairline py-2">
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <Link
          to={`/activities/${run.activity_id}`}
          className="font-mono text-[13px]"
        >
          {run.activity_date.slice(0, 10).replaceAll("-", "/")}
        </Link>
        {run.race_name != null && (
          <span className="text-[15px] text-ink">{run.race_name}</span>
        )}
      </span>
      <span className="flex flex-wrap items-baseline gap-x-3">
        {time != null && (
          <span className="font-mono text-[15px] text-ink">
            <RaceTimeValue time={time} />
          </span>
        )}
        {compared != null && (
          <span className="text-[13px] text-ink-muted">
            今回が{against(compared.gap)}
            {/* The watch's time is named when the row shows another one. */}
            {compared.byWatch &&
              (time?.mark === "時計"
                ? "（時計どうし）"
                : `（時計どうし ${formatDuration(watch)}）`)}
          </span>
        )}
      </span>
    </li>
  );
}
