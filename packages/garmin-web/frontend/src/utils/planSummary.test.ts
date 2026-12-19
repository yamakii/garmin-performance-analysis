import { describe, expect, it } from "vitest";
import { row, run, week } from "../test/planBuilders";
import { makeMonthPlan } from "../test/planFixture";
import type { MonthPlan } from "../types";
import { monthSentence, monthSummary } from "./planSummary";

function planOf(days: Parameters<typeof week>[1]): MonthPlan {
  return { ...makeMonthPlan(), weeks: [week("2026-09-14", days)], blocks: [] };
}

describe("monthSummary", () => {
  it("test_month_summary_counts_runs_only", () => {
    const summary = monthSummary(
      planOf({
        "2026-09-14": {
          prescriptions: [row({ session_type: "rest", status: "done" })],
        },
        "2026-09-15": {
          prescriptions: [row({ status: "done" })],
          activities: [run()],
        },
        "2026-09-16": {
          prescriptions: [row({ session_type: "strength", status: "skipped" })],
        },
        "2026-09-17": {
          prescriptions: [row({ session_type: "long", status: "skipped" })],
        },
      }),
      "2026-09-18",
    );

    expect([summary.runsDone, summary.runsSettled]).toEqual([1, 2]);
    expect([summary.skippedRuns, summary.skippedOther]).toEqual([1, 1]);
    expect(summary.actualKm).toBe(8.2);
  });

  it("test_month_summary_counts_a_recorded_run_before_its_status", () => {
    const summary = monthSummary(
      planOf({
        "2026-09-15": {
          prescriptions: [row({ status: "prescribed" })],
          activities: [run()],
        },
        "2026-09-16": {
          prescriptions: [row({ status: "replaced" })],
          activities: [run({ activity_id: 2 })],
        },
        "2026-09-20": { prescriptions: [row({ status: "registered" })] },
      }),
      "2026-09-16",
    );

    expect([summary.runsDone, summary.runsSettled]).toEqual([2, 2]);
    expect(summary.runsReplaced).toBe(1);
  });

  it("states where the month sits in its block", () => {
    const summary = monthSummary(makeMonthPlan(), "2026-09-13");

    expect(summary.phase).toBe("ビルド");
    expect([summary.weekIndex, summary.weekTotal]).toEqual([3, 7]);
    // 9/13's long run is already run; the next one is the 9/20 25km.
    expect(summary.nextLong).toEqual({
      date: "2026-09-20",
      target: "25km",
      hrCeiling: 150,
    });
  });
});

describe("monthSentence", () => {
  it("test_month_sentence", () => {
    const sentence = monthSentence(monthSummary(makeMonthPlan(), "2026-09-13"));

    expect(sentence.lead).toBe("ビルド期 3/7 週。");
    expect(sentence.rest).toBe(
      "今月はここまで 21.4km 走りました。次のロングは 9/20 の 25km。",
    );
  });

  it("gives a past month its distance and no position in a block", () => {
    const sentence = monthSentence(monthSummary(makeMonthPlan(), "2026-12-01"));

    expect(sentence).toEqual({ lead: "", rest: "この月は 21.4km 走りました。" });
  });

  it("says an unplanned month is unplanned instead of reporting 0km", () => {
    const plan: MonthPlan = { ...makeMonthPlan(), weeks: [], blocks: [] };

    expect(monthSentence(monthSummary(plan, "2026-09-13"))).toEqual({
      lead: "",
      rest: "今月の処方はまだありません。",
    });
  });
});
