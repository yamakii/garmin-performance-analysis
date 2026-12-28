import type {
  ActivityCore,
  GoalRace,
  SplitRow,
} from "../types";

/** How far a watch may be off the official distance and still have run it. */
const RACE_TOLERANCE = 0.05;
/** Two efforts are the same distance for a record only when this close. */
const SAME_DISTANCE = 0.02;

/**
 * The registered race this run was, or null (#1840).
 *
 * The date alone is not enough: the warm-up of a race day is a run of its own.
 */
export function raceOf(
  activity: ActivityCore,
  goals: GoalRace[],
): GoalRace | null {
  const km = activity.total_distance_km;
  const day = activity.activity_date.slice(0, 10);
  return (
    goals.find(
      (race) =>
        race.race_date?.slice(0, 10) === day &&
        race.distance_km != null &&
        typeof km === "number" &&
        Math.abs(km - race.distance_km) <= race.distance_km * RACE_TOLERANCE,
    ) ?? null
  );
}

/** "6分08秒" / "1時間02分" — a difference between two times, in words. */
export function timeDifference(seconds: number): string {
  const abs = Math.round(Math.abs(seconds));
  const pad = (value: number) => String(value).padStart(2, "0");
  if (abs >= 3600) {
    return `${Math.floor(abs / 3600)}時間${pad(Math.floor((abs % 3600) / 60))}分`;
  }
  return abs >= 60
    ? `${Math.floor(abs / 60)}分${pad(abs % 60)}秒`
    : `${abs}秒`;
}

export interface RaceLeg {
  name: string;
  km: number;
  paceSecPerKm: number;
  heartRate: number | null;
}

/**
 * The race in legs of 10km, or of 5km when it is too short for two of those:
 * how the pace held is the first thing asked of a race, and twenty rows of
 * kilometres answer it slowly.
 *
 * Empty when the laps do not cover the race or are too long to cut at a leg.
 */
export function raceLegs(splits: SplitRow[], raceKm: number): RaceLeg[] {
  const legKm = raceKm >= 15 ? 10 : raceKm >= 8 ? 5 : null;
  const laps = splits.flatMap(
    ({ distance: km, duration_seconds: seconds, heart_rate: hr }) =>
      km != null && km > 0 && seconds != null ? [{ km, seconds, hr }] : [],
  );
  const covered = laps.reduce((sum, lap) => sum + lap.km, 0);
  if (
    legKm == null ||
    covered < raceKm * (1 - RACE_TOLERANCE) ||
    laps.some((lap) => lap.km > 1.5)
  ) {
    return [];
  }
  const count = Math.floor(covered / legKm);
  // What is left past the last full leg is a leg of its own only when it is
  // long enough to have a pace.
  const tail = covered - count * legKm >= 0.5;
  const groups = Array.from({ length: count + (tail ? 1 : 0) }, () => ({
    km: 0,
    seconds: 0,
    hrSeconds: 0,
    beats: 0,
  }));
  let start = 0;
  for (const lap of laps) {
    // A lap belongs where its middle lies.
    const index = Math.floor((start + lap.km / 2) / legKm);
    const group = groups[Math.min(index, groups.length - 1)];
    group.km += lap.km;
    group.seconds += lap.seconds;
    if (lap.hr != null) {
      group.hrSeconds += lap.seconds;
      group.beats += lap.hr * lap.seconds;
    }
    start += lap.km;
  }
  // A long last lap can leave the tail without one of its own.
  return groups.filter((group) => group.km > 0).map((group, index) => ({
    name:
      index === count
        ? `最後の${(Math.round(group.km * 10) / 10).toFixed(1)}km`
        : index === 0
          ? `はじめの${legKm}km`
          : index === 1
            ? `次の${legKm}km`
            : `${index * legKm}〜${(index + 1) * legKm}km`,
    km: group.km,
    paceSecPerKm: group.seconds / group.km,
    heartRate: group.hrSeconds > 0 ? group.beats / group.hrSeconds : null,
  }));
}

/** Below this an everyday jog is often as long as the race. */
const JOG_LENGTH_KM = 15;

/**
 * Earlier runs of the race's distance, the latest first. For a short race only
 * registered races count: a 5km race says nothing against last week's jog.
 */
export function earlierAtDistance<
  T extends ActivityCore & { race_name?: string | null },
>(
  activities: T[],
  race: Pick<GoalRace, "distance_km">,
  activity: ActivityCore,
  limit = 3,
): T[] {
  const target = race.distance_km;
  if (target == null) {
    return [];
  }
  return activities
    .filter(
      (run) =>
        run.activity_date < activity.activity_date &&
        run.total_time_seconds != null &&
        run.total_distance_km != null &&
        (target >= JOG_LENGTH_KM || run.race_name != null) &&
        Math.abs(run.total_distance_km - target) <= target * SAME_DISTANCE,
    )
    .sort((a, b) => b.activity_date.localeCompare(a.activity_date))
    .slice(0, limit);
}
