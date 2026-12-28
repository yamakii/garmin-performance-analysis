import type {
  GoalRace,
  RacePredictionHistory,
  RaceReadiness,
  RaceReadinessGoal,
} from "../../types";
import { timeDifference } from "../../utils/raceDay";
import { raceTime, type ShownRaceTime } from "../../utils/raceTime";
import { daysBetween } from "../dates";

const CLOSED = new Set(["done", "completed", "cancelled"]);

/** The server's own band (`readers/race.py`): less than a minute is on target. */
const ON_TARGET_SECONDS = 60;

export function isCancelled(race: GoalRace): boolean {
  return (race.status ?? "").toLowerCase() === "cancelled";
}

export function resultOf(race: GoalRace): ShownRaceTime | null {
  return raceTime(race, race.result_time_seconds);
}

/** Days from today to the race; null without a date. */
export function daysTo(race: GoalRace, today: string): number | null {
  return race.race_date == null ? null : daysBetween(today, race.race_date);
}

/** Run, called off or past. On the day itself, over once it has a time. */
export function isOver(race: GoalRace, today: string): boolean {
  if (CLOSED.has((race.status ?? "").toLowerCase())) {
    return true;
  }
  const days = daysTo(race, today);
  return days != null && (days < 0 || (days === 0 && resultOf(race) != null));
}

function byDate(a: GoalRace, b: GoalRace): number {
  return (a.race_date ?? "9999").localeCompare(b.race_date ?? "9999");
}

/**
 * The race the page is about. An A race stays until it is marked finished, so
 * its result is read here first. With two of them it is the nearer one, while
 * the server predicts the one registered last. Without one it is the next race, then the last one run.
 */
export function pageRace(goals: GoalRace[], today: string): GoalRace | null {
  const sorted = [...goals].sort(byDate);
  const open = sorted.filter(
    (race) => !CLOSED.has((race.status ?? "").toLowerCase()),
  );
  const main = open.filter((race) => (race.priority ?? "").toUpperCase() === "A");
  return (
    main.find((race) => !isOver(race, today)) ??
    main.at(-1) ??
    open.find((race) => !isOver(race, today)) ??
    sorted
      .filter((race) => race.race_date != null && !isCancelled(race))
      .at(-1) ??
    null
  );
}

export function isSameRace(
  race: GoalRace,
  goal: RaceReadinessGoal | null,
): boolean {
  return (
    goal != null &&
    goal.race_name === race.race_name &&
    goal.race_date?.slice(0, 10) === race.race_date?.slice(0, 10)
  );
}

const STANDARD: [keyof RaceReadiness["predicted_times"], number][] = [
  ["race_5k", 5],
  ["race_10k", 10],
  ["half", 21.0975],
  ["full", 42.195],
];

/**
 * Today's predicted time of a race: the server's own for the race it predicts,
 * else the standard distance the race is run over.
 */
export function predictedSeconds(
  race: GoalRace,
  readiness: RaceReadiness,
): number | null {
  if (readiness.progress != null && isSameRace(race, readiness.goal)) {
    return readiness.progress.predicted_time_seconds;
  }
  const km = race.distance_km;
  const match = STANDARD.find(
    ([, distance]) => km != null && Math.abs(km - distance) <= distance * 0.01,
  );
  return match == null ? null : (readiness.predicted_times[match[0]] ?? null);
}

export interface Gap {
  /** "目標の4:00:00より" */
  lead: string;
  /** "5分00秒遅い" */
  text: string;
  /** Slower than the target by more than the band that counts as on it. */
  behind: boolean;
}

/** How a time stands against the target. */
export function gapToTarget(seconds: number, target: number): Gap {
  const gap = seconds - target;
  return gap === 0
    ? { lead: `目標の${clock(target)}と`, text: "同じ", behind: false }
    : {
        lead: `目標の${clock(target)}より`,
        text: `${timeDifference(gap)}${gap < 0 ? "速い" : "遅い"}`,
        behind: gap >= ON_TARGET_SECONDS,
      };
}

/** "3:58:10" / "52:30" */
export function clock(seconds: number): string {
  const whole = Math.round(seconds);
  const pad = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(whole % 60)}`
    : `${minutes}:${pad(whole % 60)}`;
}

/** The time as a large number: the seconds of an hour-long one are small. */
export function largeClock(seconds: number): { value: string; unit?: string } {
  const text = clock(seconds);
  return seconds >= 3600
    ? { value: text.slice(0, -3), unit: text.slice(-3) }
    : { value: text };
}

/** The word for a distance: "フル", "ハーフ", "10km". */
export function distanceName(km: number | null): string | null {
  if (km == null) {
    return null;
  }
  if (Math.abs(km - 42.195) < 0.5) {
    return "フル";
  }
  return Math.abs(km - 21.0975) < 0.3 ? "ハーフ" : `${Number(km.toFixed(1))}km`;
}

export interface PredictionSource {
  /** The run that set the value; null when an older best took over. */
  date: string | null;
  /** The fastest stretch inside that run, not the length of the run. */
  km: number;
}

/**
 * The run today's prediction rests on. The curve holds the best effort of the
 * last 90 days: where it last rose, that day's run set it. Where it last fell,
 * an older best took over and the curve does not say which day that was.
 */
export function predictionSource(
  curve: { date: string; vdot: number; source_distance_km: number }[],
): PredictionSource | null {
  const latest = curve.at(-1);
  if (latest == null) {
    return null;
  }
  let first = curve.length - 1;
  while (first > 0 && curve[first - 1].vdot === latest.vdot) {
    first -= 1;
  }
  const before = curve[first - 1];
  const rose = before == null || before.vdot < latest.vdot;
  return {
    date: rose ? curve[first].date : null,
    km: latest.source_distance_km,
  };
}

/** The registered race of that day, when the stretch fits inside it. */
export function raceRunOn(
  goals: GoalRace[],
  { date, km }: PredictionSource,
): GoalRace | null {
  return (
    goals.find(
      (race) =>
        date != null &&
        race.race_date?.slice(0, 10) === date.slice(0, 10) &&
        race.distance_km != null &&
        race.distance_km >= km * 0.95,
    ) ?? null
  );
}

/** The readings of the race's own prediction, up to the day before it is run. */
export function historyOf(
  race: GoalRace,
  history: RacePredictionHistory,
): RacePredictionHistory["series"] {
  if (!isSameRace(race, history.goal)) {
    return [];
  }
  return history.series.filter(
    ({ date }) => race.race_date == null || date < race.race_date.slice(0, 10),
  );
}
