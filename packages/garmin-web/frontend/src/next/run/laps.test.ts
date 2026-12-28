import { describe, expect, it } from "vitest";
import type { SplitRow, TimeSeriesResponse } from "../../types";
import { smoothed } from "./flowPoints";
import {
  isLong,
  lapNames,
  lapsOf,
  legLength,
  legsOf,
  overInLap,
  shownLaps,
  spansOver,
} from "./laps";

function splits(rows: [km: number, seconds: number][]): SplitRow[] {
  return rows.map(([km, seconds], at) => ({
    activity_id: 1,
    split_index: at + 1,
    distance: km,
    duration_seconds: seconds,
    pace_seconds_per_km: seconds / km,
    heart_rate: 140 + at,
    cadence: null,
    power: null,
  }));
}

/** One reading every two seconds. */
function heart(rates: (number | null)[], every = 2): TimeSeriesResponse {
  return {
    timestamps: rates.map((_, at) => at * every),
    metrics: { heart_rate: rates },
  };
}

const flat = (rate: number, seconds: number) =>
  Array.from({ length: seconds / 2 }, () => rate);

describe("laps", () => {
  it("test_smoothing_stops_at_a_hole", () => {
    expect(
      smoothed([[0, 300], [0.05, 320], [0.1, null], [0.12, 400]], 0.1),
    ).toEqual([[0, 310], [0.05, 310], [0.1, null], [0.12, 400]]);
  });

  it("test_heart_rate_red_only_after_three_minutes", () => {
    const short = spansOver(
      heart([...flat(140, 60), ...flat(155, 170), ...flat(140, 60)]),
      150,
    );
    expect(short).toEqual([{ from: 60, to: 230 }]);
    expect(short.some(isLong)).toBe(false);

    const long = spansOver(
      heart([...flat(140, 60), ...flat(155, 180), ...flat(140, 60)]),
      150,
    );
    expect(long.some(isLong)).toBe(true);
    // The same time in two pieces is not one long stretch.
    const broken = spansOver(
      heart([...flat(155, 120), ...flat(150, 10), ...flat(155, 120), 140]),
      150,
    );
    expect(broken).toHaveLength(2);
    expect(broken.some(isLong)).toBe(false);
  });

  it("test_a_hole_in_the_readings_is_not_time_over_the_cap", () => {
    const series: TimeSeriesResponse = {
      timestamps: [0, 2, 302, 304],
      metrics: { heart_rate: [155, 155, 155, 140] },
    };
    const spans = spansOver(series, 150);
    expect(spans.some(isLong)).toBe(false);
    expect(overInLap(spans, { startS: 0, endS: 304 }).seconds).toBe(14);
  });

  it("test_time_over_the_cap_is_split_between_laps", () => {
    const spans = [{ from: 300, to: 600 }];
    expect(overInLap(spans, { startS: 0, endS: 400 })).toEqual({
      seconds: 100,
      long: true,
    });
    expect(overInLap(spans, { startS: 700, endS: 800 })).toEqual({
      seconds: 0,
      long: false,
    });
  });

  it("test_lap_names_follow_the_kilometre_only_when_it_is_one", () => {
    expect(lapNames(lapsOf(splits([[1, 300], [1, 300], [0.4, 120]])))).toEqual([
      "1",
      "2",
      "2.0–2.4",
    ]);
    expect(lapNames(lapsOf(splits([[0.6, 200], [1, 300]])))).toEqual([
      "0.0–0.6",
      "0.6–1.6",
    ]);
  });

  it("test_a_lap_press_is_left_out_without_a_report", () => {
    const laps = lapsOf(splits([[1, 300], [0.01, 3], [0.4, 120]]));
    expect(shownLaps(laps, null).map(({ index }) => index)).toEqual([1, 3]);
  });

  it("test_legs_weigh_pace_by_distance", () => {
    const laps = lapsOf(
      splits([[1, 300], [1, 320], [1, 340], [1, 360], [0.5, 200]]),
    );
    const legs = legsOf(laps, 2);
    expect(legs.map(({ pace }) => pace)).toEqual([310, 350, 400]);
    expect(legLength(30)).toBe(5);
    expect(legLength(5)).toBeNull();
  });
});
