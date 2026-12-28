import type { GoalRace } from "../../types";
import { compareRaceTimes, type RaceTimes } from "../../utils/raceTime";
import { timeDifference } from "../../utils/raceDay";
import { longDate } from "../dates";
import { Prose, Section } from "../parts";
import { clock, daysTo, distanceName, isCancelled, isOver, resultOf } from "./race";

function yearDate(iso: string | null): string {
  return iso == null ? "日程未定" : `${iso.slice(0, 4)}年${longDate(iso)}`;
}

function RaceTable({ races, today }: { races: GoalRace[]; today: string }) {
  return (
    <table className="nx-table">
      <tbody>
        {races.map((race) => {
          const time = resultOf(race);
          const days = daysTo(race, today);
          const over = isOver(race, today);
          const small = [
            yearDate(race.race_date),
            distanceName(race.distance_km),
            race.target_time_seconds != null &&
              `目標${clock(race.target_time_seconds)}`,
            !over && race.priority != null && `優先度${race.priority.toUpperCase()}`,
            over && time?.mark,
          ].filter(Boolean);
          return (
            <tr key={race.goal_id}>
              <th scope="row">
                {race.race_name ?? "名前のないレース"}
                <small>{small.join("　")}</small>
              </th>
              <td>
                {!over
                  ? days != null && (days === 0 ? "今日" : `あと${days}日`)
                  : isCancelled(race)
                    ? "中止"
                    : time == null
                      ? "記録なし"
                      : clock(time.seconds)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function times(race: GoalRace): RaceTimes {
  return { official: race, watch: race.result_time_seconds ?? null };
}

/** The latest race against the one before it over the same distance. */
function progressText(races: GoalRace[]): string | null {
  const latest = races.find((race) => resultOf(race) != null);
  const name = distanceName(latest?.distance_km ?? null);
  if (latest == null || name == null) {
    return null;
  }
  for (const race of races.slice(races.indexOf(latest) + 1)) {
    const compared =
      distanceName(race.distance_km) === name
        ? compareRaceTimes(times(latest), times(race))
        : null;
    if (compared != null) {
      const { gap, byWatch } = compared;
      return `${yearDate(latest.race_date)}の${name}は、${yearDate(race.race_date)}の${name}${
        gap === 0
          ? "と同じタイムでした"
          : `より${timeDifference(gap)}${gap < 0 ? "速く" : "遅く"}走りました`
      }${byWatch ? "（時計のタイムどうし）" : ""}。`;
    }
  }
  return null;
}

/** Every registered race the page does not open with. */
export default function Races({
  races,
  today,
}: {
  races: GoalRace[];
  today: string;
}) {
  const date = (race: GoalRace) => race.race_date ?? "9999";
  const sorted = [...races].sort((a, b) => date(a).localeCompare(date(b)));
  const ahead = sorted.filter((race) => !isOver(race, today));
  const past = sorted.filter((race) => isOver(race, today)).reverse();
  const progress = progressText(past);
  return (
    <>
      {ahead.length > 0 && (
        <Section title="ほかに出るレース">
          <RaceTable races={ahead} today={today} />
        </Section>
      )}
      {past.length > 0 && (
        <Section title="これまでのレース">
          {progress != null && <Prose>{progress}</Prose>}
          <RaceTable races={past} today={today} />
        </Section>
      )}
    </>
  );
}
