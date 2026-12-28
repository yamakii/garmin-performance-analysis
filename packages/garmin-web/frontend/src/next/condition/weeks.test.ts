import { describe, expect, it } from "vitest";
import type { AcwrTrend } from "../../types";
import { addDays } from "../dates";
import { weekSpans } from "./weeks";

const FIRST = "2026-03-02"; // a Monday

function load(weeks: number, current: number): AcwrTrend {
  return {
    current: {
      end_date: null,
      acute_load_7d: 0,
      chronic_load_28d_weekly: 0,
      acwr: current,
      status: "caution",
      load_metric: "distance",
    },
    trend: {
      weeks: Array.from({ length: weeks }, (_, week) => ({
        week_start: addDays(FIRST, week * 7),
        load_km: 40,
        acwr: 1,
        status: "optimal",
      })),
      load_metric: "distance",
    },
  };
}

const axis = (days: number) =>
  Array.from({ length: days }, (_, index) => addDays(FIRST, index));

describe("weekSpans", () => {
  it("test_a_week_without_a_run_yet_keeps_the_load_of_the_last_run", () => {
    // Monday morning: two weeks were run, the third has only this morning.
    const spans = weekSpans(load(2, 1.42), axis(15));
    expect(spans).toHaveLength(3);
    expect(spans[1]).toMatchObject({ acwr: 1, ongoing: false });
    expect(spans[2]).toMatchObject({
      start: "2026-03-16",
      first: 14,
      last: 14,
      km: 0,
      acwr: 1.42,
      ongoing: true,
    });
  });

  it("test_todays_load_is_not_put_on_an_older_week", () => {
    // The morning records stopped on a Wednesday; the runs went on.
    const spans = weekSpans(load(3, 1.42), axis(10));
    expect(spans).toHaveLength(2);
    expect(spans[1]).toMatchObject({ acwr: 1, ongoing: false });
  });
});
