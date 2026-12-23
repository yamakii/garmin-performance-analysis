import { describe, expect, it } from "vitest";
import type { ActivityCore, GoalRace, SplitRow } from "../types";
import { earlierAtDistance, raceLegs, raceOf, timeDifference } from "./raceDay";

const HALF: GoalRace = {
  goal_id: 1,
  race_name: "川沿いハーフ",
  race_date: "2025-03-09",
  priority: "B",
  goal_type: "half",
  distance_km: 21.0975,
  target_time_seconds: 7200,
  status: "completed",
  notes: null,
};

const run = (date: string, km: number, seconds = 7000): ActivityCore => ({
  activity_id: Number(date.replaceAll("-", "")),
  activity_date: date,
  activity_name: "ラン",
  total_distance_km: km,
  total_time_seconds: seconds,
  avg_pace_seconds_per_km: null,
  avg_heart_rate: null,
});

const lap = (index: number, km: number, pace: number, hr: number): SplitRow => ({
  activity_id: 1,
  split_index: index,
  distance: km,
  duration_seconds: pace * km,
  pace_seconds_per_km: pace,
  heart_rate: hr,
  cadence: null,
  power: null,
});

describe("raceDay", () => {
  it("test_race_is_matched_by_day_and_distance", () => {
    expect(raceOf(run("2025-03-09", 21.3), [HALF])).toBe(HALF);
    // The warm-up of the day, and the same distance on another day.
    expect(raceOf(run("2025-03-09", 2), [HALF])).toBeNull();
    expect(raceOf(run("2025-03-02", 21.3), [HALF])).toBeNull();
  });

  it("test_race_legs_split_a_half_into_tens", () => {
    const laps = Array.from({ length: 21 }, (_, i) =>
      lap(i + 1, 1, i < 10 ? 330 : 340, i < 10 ? 150 : 160),
    );
    expect(raceLegs([...laps, lap(22, 0.2, 300, 165)], 21.0975)).toEqual([
      { name: "はじめの10km", km: 10, paceSecPerKm: 330, heartRate: 150 },
      { name: "次の10km", km: 10, paceSecPerKm: 340, heartRate: 160 },
      expect.objectContaining({ name: "最後の1.2km" }),
    ]);
  });

  it("test_race_legs_need_laps_that_cover_the_race", () => {
    expect(raceLegs([lap(1, 1, 330, 150)], 21.0975)).toEqual([]);
    expect(raceLegs([lap(1, 21.1, 330, 150)], 21.0975)).toEqual([]);
    expect(raceLegs([], 5)).toEqual([]);
  });

  it("draws no leg without a lap in it", () => {
    const laps = Array.from({ length: 9 }, (_, i) => lap(i + 1, 1, 330, 150));
    const legs = raceLegs([...laps, lap(10, 0.35, 330, 150), lap(11, 1.2, 330, 150)], 10);
    expect(legs.map((leg) => leg.name)).toEqual(["はじめの5km", "次の5km"]);
  });

  it("test_earlier_runs_of_the_distance_latest_first", () => {
    const earlier = earlierAtDistance(
      [
        run("2024-03-10", 21.2),
        run("2024-11-10", 21.1),
        run("2024-12-01", 24),
        run("2025-03-09", 21.3),
        run("2025-05-01", 21.1),
      ],
      HALF,
      run("2025-03-09", 21.3),
    );
    expect(earlier.map((row) => row.activity_date)).toEqual([
      "2024-11-10",
      "2024-03-10",
    ]);
  });

  it("holds a short race against races only, not against the week's jogs", () => {
    const earlier = earlierAtDistance(
      [
        { ...run("2024-11-10", 5.02), race_name: "見本5km" },
        { ...run("2025-03-01", 5.0), race_name: null },
      ],
      { ...HALF, distance_km: 5 },
      run("2025-03-09", 5.01),
    );
    expect(earlier.map((row) => row.activity_date)).toEqual(["2024-11-10"]);
  });

  it("words a difference between two times", () => {
    expect(timeDifference(-368)).toBe("6分08秒");
    expect(timeDifference(45)).toBe("45秒");
    expect(timeDifference(3720)).toBe("1時間02分");
  });
});
