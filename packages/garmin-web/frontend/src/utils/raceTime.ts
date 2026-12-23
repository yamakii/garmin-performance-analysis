import type { OfficialTime } from "../types";

/** What a time is when it is not a final net time. */
export type RaceTimeMark = "速報" | "グロス" | "発表" | "時計";

export interface ShownRaceTime {
  seconds: number;
  /** Null for a final net time: a time without a mark is the official one. */
  mark: RaceTimeMark | null;
}

/**
 * The one time a race is shown by (#1852): the net time, or the nearest thing
 * to it there is, marked as what it is.
 */
export function raceTime(
  official: OfficialTime,
  watch: number | null | undefined,
): ShownRaceTime | null {
  const {
    official_net_seconds: net,
    official_gross_seconds: gross,
    official_announced_seconds: announced,
  } = official;
  if (net != null) {
    return {
      seconds: net,
      mark: official.official_status === "final" ? null : "速報",
    };
  }
  if (gross != null) {
    return { seconds: gross, mark: "グロス" };
  }
  if (announced != null) {
    return { seconds: announced, mark: "発表" };
  }
  return watch != null ? { seconds: watch, mark: "時計" } : null;
}

/** A race's times from both sources. */
export interface RaceTimes {
  official: OfficialTime;
  watch: number | null;
}

/**
 * How `today` stands against an `earlier` race: net against net, or watch
 * against watch when either has no net time. Two kinds are never subtracted:
 * the seconds between them are about the start line, not the running.
 */
export function compareRaceTimes(
  today: RaceTimes,
  earlier: RaceTimes,
): { gap: number; byWatch: boolean } | null {
  const net = today.official.official_net_seconds;
  const earlierNet = earlier.official.official_net_seconds;
  if (net != null && earlierNet != null) {
    return { gap: net - earlierNet, byWatch: false };
  }
  return today.watch != null && earlier.watch != null
    ? { gap: today.watch - earlier.watch, byWatch: true }
    : null;
}
