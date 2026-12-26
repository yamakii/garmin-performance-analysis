import { dayTime } from "../../components/timeAxis";
import { describe, expect, it } from "vitest";
import {
  easyPaceChange,
  intensityBars,
  monthlyPaces,
  paceMonthsBefore,
  periodWindow,
  roundScale,
  vdotChange,
  outsideRests,
  restSpans,
  vdotSteps,
  volumeWeeks,
} from "./performanceSeries";

const week = (bucket: string, distance_km: number) => ({
  bucket,
  distance_km,
  duration_seconds: 3600,
  run_count: 1,
});

const effort = (date: string, vdot: number) => ({
  date,
  vdot,
  source_distance_km: 10,
});

describe("periodWindow", () => {
  it("counts back from today, and from the first day for the whole record", () => {
    expect(periodWindow("half", "2026-08-31", "2020-01-01")).toEqual({
      from: "2026-02-28",
      to: "2026-08-31",
    });
    expect(periodWindow("year", "2026-08-31", null).from).toBe("2025-08-31");
    expect(periodWindow("all", "2026-08-31", "2020-01-01").from).toBe(
      "2020-01-01",
    );
    // A record shorter than a year is shown on a year.
    expect(periodWindow("all", "2026-08-31", "2026-05-01").from).toBe(
      "2025-08-31",
    );
  });
});

describe("volumeWeeks", () => {
  it("test_weeks_without_runs_are_zero", () => {
    const weeks = volumeWeeks(
      [
        week("2026-06-01", 40),
        week("2026-06-08", 20),
        // No run at all in the week of 6/15.
        week("2026-06-22", 60),
        week("2026-06-29", 10),
      ],
      "2026-07-01",
    );
    expect(weeks.map((w) => [w.start, w.km])).toEqual([
      ["2026-06-01", 40],
      ["2026-06-08", 20],
      ["2026-06-15", 0],
      ["2026-06-22", 60],
      ["2026-06-29", 10],
    ]);
    // The empty week counts in the mean; the week still being run has none.
    expect(weeks.map((w) => w.mean)).toEqual([null, null, null, 30, null]);
    expect(weeks.map((w) => w.ongoing)).toEqual([
      false,
      false,
      false,
      false,
      true,
    ]);
  });
});

describe("restSpans", () => {
  const span = (from: string, to: string) => ({
    from: dayTime(from),
    to: dayTime(to),
  });

  it("starts a rest the day the last run's value expires", () => {
    // 90 days apart is still covered; one more is not.
    expect(restSpans(["2026-01-01", "2026-04-01"], "2026-04-02")).toEqual([]);
    expect(restSpans(["2026-01-01", "2026-04-02"], "2026-04-02")).toEqual([
      span("2026-04-01", "2026-04-02"),
    ]);
  });

  it("counts a rest that is still going on", () => {
    expect(restSpans(["2026-01-01"], "2026-06-01")).toEqual([
      span("2026-04-01", "2026-06-01"),
    ]);
    expect(restSpans([], "2026-06-01")).toEqual([]);
  });
});

describe("outsideRests", () => {
  const rest = { from: 10, to: 20 };

  it("keeps what lies before and after a rest", () => {
    expect(outsideRests(0, 30, [rest])).toEqual([[0, 10], [20, 30]]);
    expect(outsideRests(0, 20, [rest])).toEqual([[0, 10]]);
    expect(outsideRests(12, 18, [rest])).toEqual([]);
    expect(outsideRests(20, 30, [rest])).toEqual([[20, 30]]);
    // The value of today's run has no length yet, but it is there.
    expect(outsideRests(20, 20, [rest])).toEqual([[20, 20]]);
  });
});

describe("vdotSteps", () => {
  it("test_vdot_steps_mark_only_the_rises", () => {
    const steps = vdotSteps(
      [
        effort("2026-01-10", 34),
        effort("2026-03-05", 34),
        effort("2026-03-20", 36),
        effort("2026-03-28", 36),
        effort("2026-06-30", 32),
        effort("2026-07-05", 32.1),
        effort("2026-07-20", 32.4),
      ],
      { from: "2026-03-01", to: "2026-07-31" },
    );
    expect(steps.map((s) => [s.date, s.vdot, s.rose])).toEqual([
      // The value in force when the window opens.
      ["2026-03-01", 34, false],
      ["2026-03-20", 36, true],
      // An old best expired, then a change too small to be a rise.
      ["2026-06-30", 32, false],
      ["2026-07-05", 32.1, false],
      // Exactly the threshold, which floating point puts just under it.
      ["2026-07-20", 32.4, true],
    ]);
  });

  it("reads the four-week change off the curve", () => {
    const curve = [effort("2026-06-01", 34), effort("2026-07-10", 35.5)];
    expect(vdotChange(curve, 28)).toEqual({ from: 34, to: 35.5 });
    expect(vdotChange(curve.slice(1), 28)).toBeNull();
    expect(vdotChange([], 28)).toBeNull();
  });
});

describe("the pace at one heart rate", () => {
  const run = (date: string, pace_at_hr140: number) => ({ date, pace_at_hr140 });

  it("test_monthly_median_needs_three_runs", () => {
    const months = monthlyPaces([
      run("2026-05-01", 420),
      run("2026-05-10", 480),
      run("2026-05-20", 430),
      run("2026-06-01", 400),
      run("2026-06-10", 410),
    ]);
    expect(months).toEqual([{ month: "2026-05", pace: 430 }]);
    expect(paceMonthsBefore(months, "2026-11", 6)).toEqual(months[0]);
    expect(paceMonthsBefore(months, "2026-12", 6)).toBeNull();
  });

  it("compares the last four weeks with the four before", () => {
    const prior = ["2026-06-05", "2026-06-12", "2026-06-19"].map((d) =>
      run(d, 440),
    );
    const recent = ["2026-07-03", "2026-07-10", "2026-07-20"].map((d) =>
      run(d, 400),
    );
    expect(easyPaceChange([...prior, ...recent], "2026-07-28", 28)).toEqual({
      from: 440,
      to: 400,
    });
    expect(
      easyPaceChange([...prior, ...recent.slice(1)], "2026-07-28", 28),
    ).toBeNull();
  });
});

describe("intensityBars", () => {
  const HOUR = 3600;
  const months = [
    { month: "2025-11", zone_seconds: [HOUR, HOUR, HOUR, HOUR, 0] },
    { month: "2026-05", zone_seconds: [HOUR, 2 * HOUR, HOUR, 0, 0] },
    { month: "2026-07", zone_seconds: [0, HOUR, 0, 0, 0] },
  ];

  it("keeps a month without a run in its place", () => {
    const bars = intensityBars(
      months,
      "half",
      periodWindow("half", "2026-07-10", null),
    );
    expect(bars.map((b) => b.key)).toEqual([
      "2026-02",
      "2026-03",
      "2026-04",
      "2026-05",
      "2026-06",
      "2026-07",
    ]);
    expect(bars[3]).toMatchObject({ easyHours: 3, hardHours: 1, easyPct: 75 });
    expect(bars[4]).toMatchObject({ easyHours: 0, hardHours: 0, easyPct: null });
  });

  it("sums whole years over the whole record", () => {
    const bars = intensityBars(
      months,
      "all",
      periodWindow("all", "2026-07-10", "2025-01-01"),
    );
    expect(bars.map((b) => [b.key, b.easyHours, b.easyPct])).toEqual([
      ["2025", 2, 50],
      ["2026", 4, 80],
    ]);
  });
});

describe("roundScale", () => {
  it("puts the axis on round numbers around the data", () => {
    expect(roundScale(-7.2, 3.1)).toEqual({ min: -10, max: 5, interval: 5 });
    expect(roundScale(0, 0)).toMatchObject({ min: 0, max: 0 });
  });
});
