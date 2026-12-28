import { describe, expect, it } from "vitest";
import * as current from "../../pages/trends/DurabilityBlock";
import type { FormTrendPoint } from "../../api/trends";
import type { ActivitySummary, DurabilityActivity } from "../../types";
import { barBox, dayLeft, monthAxis } from "./axis";
import { formSentence } from "./form";
import { fadeSentence, fourWeekSentence, paceSentence, raceSentence } from "./sentences";
import { distanceBars, FADE_LINE_PCT, isReference, stretches } from "./series";

const YEAR = monthAxis("year", "2026-01-05", "2019-06-03");

describe("monthAxis", () => {
  it("test_axis_is_whole_months_ending_with_this_one", () => {
    expect([YEAR.from, YEAR.to, YEAR.columns.length]).toEqual([
      "2025-02-01",
      "2026-01-31",
      12,
    ]);
    expect(monthAxis("half", "2026-01-05", null).from).toBe("2025-08-01");
    expect(dayLeft(YEAR, "2026-02-01", 365)).toBe(365);
  });

  it("test_whole_record_is_cut_into_years", () => {
    const all = monthAxis("all", "2026-01-05", "2019-06-03");
    expect(all.byYear).toBe(true);
    expect(all.columns.map(({ key }) => key)).toEqual([
      "2019", "2020", "2021", "2022", "2023", "2024", "2025", "2026",
    ]);
    // Less than a year on record: the months stay.
    expect(monthAxis("all", "2026-01-05", "2025-09-01").byYear).toBe(false);
  });
});

describe("stretches", () => {
  it("test_steps_stop_ninety_days_after_the_last_run", () => {
    const steps = stretches(
      [
        { date: "2025-01-20", value: 30 },
        { date: "2025-02-10", value: 32 },
        { date: "2025-12-20", value: 35 },
      ],
      YEAR,
    );
    expect(steps).toEqual([
      { from: "2025-02-01", to: "2025-02-10", value: 30, joined: false },
      { from: "2025-02-10", to: "2025-05-12", value: 32, joined: true },
      { from: "2025-12-20", to: "2026-01-06", value: 35, joined: false },
    ]);
  });
});

describe("distanceBars", () => {
  it("test_week_across_the_edge_is_clipped_not_dropped", () => {
    const week = {
      bucket: "2025-01-27",
      distance_km: 30,
      duration_seconds: 0,
      run_count: 1,
    };
    const [first] = distanceBars([week], [], YEAR);
    expect(first).toMatchObject({ from: "2025-01-27", km: 30 });
    const box = barBox(YEAR, first.from, first.to, 365);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(2);
  });
});

describe("durability limits", () => {
  it("test_limits_equal_the_current_page", () => {
    expect(FADE_LINE_PCT).toBe(current.FADE_LINE_PCT);
    for (const avg_hr of [119, 120, null]) {
      const run = { avg_hr } as DurabilityActivity;
      expect(isReference(run)).toBe(current.isReference(run));
    }
  });
});

describe("sentences", () => {
  const month = (name: string, pace: number) =>
    ["01", "02", "03"].map((day) => ({
      date: `${name}-${day}`,
      pace_at_hr140: pace,
    }));

  it("test_pace_is_set_against_half_a_year_and_a_year", () => {
    expect(
      paceSentence([
        ...month("2025-03", 421),
        ...month("2025-09", 460),
        ...month("2026-03", 420),
      ]),
    ).toBe(
      "同じ心拍で走ったペースは、3月は半年前の9月（7:40）より1kmあたり40秒速くなっています。1年前の3月（7:01）とほぼ同じです。",
    );
    expect(paceSentence(month("2026-03", 420))).toBe("");
  });

  it("test_four_weeks_with_one_measure_or_two", () => {
    expect(fourWeekSentence({ from: 36, to: 34 }, null)).toBe(
      "直近の4週では、VDOTが36.0から34.0に下がりました。",
    );
    expect(fourWeekSentence({ from: 36, to: 36 }, { from: 420, to: 440 })).toBe(
      "直近の4週では、VDOTは36.0でほぼ同じ、心拍140のペースは20秒遅くなりました。",
    );
    expect(fourWeekSentence(null, null)).toBe("");
  });

  it("test_race_times_of_two_kinds_are_not_compared", () => {
    const run = (activity_date: string, extra: Partial<ActivitySummary>) =>
      ({
        activity_date,
        race_name: "見本10km",
        total_distance_km: 10,
        ...extra,
      }) as ActivitySummary;
    // Net on one side only: both are read off the watch, and marked.
    expect(
      raceSentence([
        run("2026-03-01", { official_net_seconds: 3000, total_time_seconds: 3010 }),
        run("2025-03-01", { total_time_seconds: 3310 }),
      ]),
    ).toBe(
      "2026年3月の見本10kmは、2025年3月の55:10（時計）より5分速い50:10（時計）でした。",
    );
    expect(raceSentence([run("2026-03-01", {})])).toBe("");
  });

  it("test_a_long_run_of_an_earlier_year_carries_its_year", () => {
    const run = (activity_date: string, distance_km: number) =>
      ({ activity_date, distance_km, decoupling_pct: 2, avg_hr: 140 }) as DurabilityActivity;
    const text = fadeSentence(
      [run("2024-03-15", 30), run("2026-03-01", 20)],
      new Map(),
      "2026-03-30",
    );
    expect(text).toContain("いちばん長い2024年3月15日の30.0km");
    expect(text).toContain("直近の3月1日の20.0km");
  });

  it("test_form_is_read_from_the_wrist_alone", () => {
    const run = (gct_delta: number, dynamics_source: "wrist" | "pod") =>
      ({
        date: "2026-03-01",
        gct_delta,
        vo_delta: null,
        vr_delta: null,
        dynamics_source,
      }) as FormTrendPoint;
    const usual = Array.from({ length: 20 }, (_, index) => run(index % 4, "wrist"));
    expect(formSentence([...usual, run(-8, "wrist"), run(30, "pod")], "2026-03-30")).toContain(
      "いつもの範囲より接地時間が短く出ています",
    );
    expect(formSentence([run(-8, "wrist")], "2026-03-30")).toBe("");
  });
});
