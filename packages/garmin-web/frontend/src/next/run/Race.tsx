import type { ActivitySummary, GoalRace } from "../../types";
import { formatDuration } from "../../utils/format";
import { timeDifference } from "../../utils/raceDay";
import {
  compareRaceTimes,
  raceTime,
  type RaceTimes,
} from "../../utils/raceTime";
import { NextLink, Statement } from "../parts";

function gapWords(seconds: number): string {
  const gap = Math.round(seconds);
  return gap === 0
    ? "と同じ"
    : `より${timeDifference(gap)}${gap < 0 ? "速い" : "遅い"}`;
}

/** The bracket at the end of a name moves to the next line whole. */
export function RaceName({ name }: { name: string }) {
  const [, head, tail] = /^(.*?)(（[^）]*）)?$/.exec(name) ?? [name, name];
  return (
    <span>
      {head}
      {tail != null && <span className="nx-whole">{tail}</span>}
    </span>
  );
}

/** The time the race is remembered by, and what it was run for. */
export function RaceTop({ race, times }: { race: GoalRace; times: RaceTimes }) {
  const time = raceTime(times.official, times.watch);
  if (time == null) {
    return null;
  }
  const target = race.target_time_seconds;
  const others = [
    time.mark === "発表" ? "大会の発表にネットかグロスかの記載なし" : null,
    time.mark !== "グロス" && race.official_gross_seconds != null
      ? `グロス ${formatDuration(race.official_gross_seconds)}`
      : null,
    time.mark === "時計"
      ? "正式タイムはまだ入っていません"
      : times.watch != null
        ? `時計 ${formatDuration(times.watch)}`
        : null,
  ].filter((part) => part != null);
  return (
    <>
      <p className="nx-title-number" aria-label="ゴールタイム">
        {formatDuration(time.seconds)}
        {time.mark != null && <span className="nx-mark">{time.mark}</span>}
      </p>
      <Statement>
        {target == null
          ? "目標タイムなし"
          : `目標${formatDuration(target)}${gapWords(time.seconds - target)}`}
      </Statement>
      {others.length > 0 && <p className="nx-muted">{others.join("\u3000")}</p>}
    </>
  );
}

/** Earlier runs of the same distance, each against this one. */
export function EarlierRaces({
  runs,
  times,
}: {
  runs: ActivitySummary[];
  times: RaceTimes;
}) {
  return (
    <ul className="nx-list">
      {runs.map((run) => {
        const watch = run.total_time_seconds;
        const time = raceTime(run, watch);
        const compared = compareRaceTimes(times, { official: run, watch });
        return (
          <li key={run.activity_id} className="nx-earlier">
            <span>
              <NextLink to={`/activities/${run.activity_id}`}>
                {run.activity_date.slice(0, 10).replaceAll("-", "/")}
              </NextLink>{" "}
              <RaceName name={run.race_name ?? ""} />
            </span>
            <span className="nx-earlier-time">
              {time != null && formatDuration(time.seconds)}
              {time?.mark != null && (
                <span className="nx-mark">{time.mark}</span>
              )}
            </span>
            {compared != null && (
              <span className="nx-muted">
                今回が{timeDifference(compared.gap)}
                {compared.gap <= 0 ? "速い" : "遅い"}
                {compared.byWatch &&
                  (time?.mark === "時計"
                    ? "（時計どうし）"
                    : `（時計どうし。このときの時計は${formatDuration(watch)}）`)}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
