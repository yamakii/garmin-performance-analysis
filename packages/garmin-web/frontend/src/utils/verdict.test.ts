import { describe, expect, it } from "vitest";
import { makeMonthPlan } from "../test/planFixture";
import type { TrendNarration } from "../api/trends";
import type {
  GoalRace,
  MetricBaseline,
  Prescription,
  RaceReadiness,
  RecoveryStatus,
  WellnessBaselineDeviation,
} from "../types";
import {
  conditionVerdict,
  goalVerdict,
  bodyState,
  homeVerdict,
  isBehindTarget,
  performanceVerdict,
  needsReview,
  prescriptionOn,
  type PerformanceKpis,
} from "./verdict";

function status(
  recommendation: RecoveryStatus["recommendation"],
): RecoveryStatus {
  return {
    date: "2026-09-13",
    recommendation,
    score: 70,
    reasons: [],
    training_readiness: 70,
    body_battery_high: 80,
    sleep_score: 74,
    sleep_seconds: 25920,
  };
}

function prescription(overrides: Partial<Prescription> = {}): Prescription {
  return {
    prescription_id: 1,
    session_type: "easy",
    title: "イージー 10km",
    target_km: 10,
    target_minutes: null,
    hr_high: 145,
    status: "prescribed",
    ...overrides,
  };
}

/** The day `status()` was read. */
const DAY = "2026-09-13";
const DAY_BEFORE = "2026-09-12";

describe("homeVerdict", () => {
  it("test_home_headline_is_the_session_alone", () => {
    expect(homeVerdict(status("moderate"), prescription(), [], DAY)).toEqual({
      verdict: "イージー 10km。",
      tone: "neutral",
      rest: "心拍 145 以下。",
    });
    expect(
      homeVerdict(null, prescription({ hr_high: null }), [], DAY).rest,
    ).toBe("");
  });

  it("test_home_asks_for_a_review_when_recovery_is_low_and_the_plan_is_older", () => {
    const older = prescription({ revised_on: DAY_BEFORE });
    expect(homeVerdict(status("rest"), older, [], DAY)).toEqual({
      verdict: "走る前に見直し。",
      tone: "warn",
      rest: "",
    });
    // A rest day asks for nothing that could be reviewed.
    expect(
      needsReview(status("rest"), { ...older, session_type: "rest" }, DAY),
    ).toBe(false);
    // Yesterday's reading says nothing about this morning.
    expect(
      needsReview({ ...status("rest"), date: DAY_BEFORE }, older, DAY),
    ).toBe(false);
    expect(needsReview(null, older, DAY)).toBe(false);
  });

  it("test_home_keeps_the_session_once_the_plan_was_revised_today", () => {
    expect(
      homeVerdict(
        status("rest"),
        prescription({ revised_on: DAY }),
        [],
        DAY,
      ).verdict,
    ).toBe("イージー 10km。");
  });

  it("test_easy_recovery_does_not_question_an_easy_run", () => {
    const older = { revised_on: DAY_BEFORE };
    expect(needsReview(status("easy"), prescription(older), DAY)).toBe(false);
    for (const session_type of ["long", "threshold"]) {
      expect(
        needsReview(status("easy"), prescription({ ...older, session_type }), DAY),
      ).toBe(true);
      expect(
        needsReview(
          status("moderate"),
          prescription({ ...older, session_type }),
          DAY,
        ),
      ).toBe(false);
    }
  });

  it("test_home_verdict_names_the_session_as_the_plan_does", () => {
    expect(
      homeVerdict(
        status("quality"),
        prescription({ purpose: "recovery", target_km: null, target_minutes: 20 }),
        [],
        DAY,
      ).verdict,
    ).toBe("リカバリー 20分。");
    expect(
      homeVerdict(
        status("quality"),
        prescription({
          target_km: null,
          target_minutes: 35,
          strides: { reps: 4 },
        }),
        [],
        DAY,
      ).verdict,
    ).toBe("イージー 35分 ＋流し4本。");
  });

  it("test_home_verdict_reports_todays_run_once_recorded", () => {
    const run = (activity_id: number, total_distance_km: number) => ({
      activity_id,
      activity_name: "ラン",
      total_distance_km,
      avg_pace_seconds_per_km: 420,
      avg_heart_rate: 140,
    });

    // The whole day counts, not the warm-up that happens to be recorded first,
    // and a run already done is not sent back for review.
    expect(
      homeVerdict(
        status("rest"),
        prescription({ session_type: "long", revised_on: DAY_BEFORE }),
        [run(1, 2.0), run(2, 10.04)],
        DAY,
      ),
    ).toEqual({
      verdict: "今日は 12.0km 走りました。",
      tone: "neutral",
      rest: "",
    });
  });

  it("names a rest day, a dropped session and a day without a plan", () => {
    const say = (row: Prescription | null) =>
      homeVerdict(status("moderate"), row, [], DAY).verdict;
    expect(say(prescription({ session_type: "rest", target_km: null }))).toBe(
      "今日は休養日。",
    );
    expect(say(prescription({ status: "skipped" }))).toBe(
      "今日のイージーはやめました。",
    );
    expect(say(prescription({ status: "replaced" }))).toBe(
      "今日のイージーは別の内容に替えました。",
    );
    expect(
      needsReview(
        status("rest"),
        prescription({ status: "replaced", revised_on: DAY_BEFORE }),
        DAY,
      ),
    ).toBe(false);
    expect(say(null)).toBe("今日の予定はありません。");
  });
});

describe("bodyState", () => {
  it("gives the state, its first reason and what is outside the usual range", () => {
    const reading = { ...status("rest"), reasons: ["睡眠が短い", "二つ目"] };
    expect(bodyState(reading, null)).toEqual({
      label: "回復不足",
      tone: "bad",
      reasons: "睡眠が短い。",
    });
    expect(bodyState(null, null)).toBeNull();
  });
});

const NARRATION: TrendNarration = {
  granularity: "week",
  period_start: "2026-09-07",
  period_end: "2026-09-13",
  analysis_data: { narrative: "今週は積み上げが続いています。" },
  created_at: "2026-09-14 09:00:00",
};

function kpis(overrides: Partial<PerformanceKpis> = {}): PerformanceKpis {
  return {
    vdotDelta4w: null,
    easyPaceDeltaPct4w: null,
    ...overrides,
  };
}

function metric(
  name: MetricBaseline["metric"],
  overrides: Partial<MetricBaseline> = {},
): MetricBaseline {
  return {
    metric: name,
    mean: 50,
    std: 4,
    today: 50,
    z: 0,
    flag: "within",
    adverse: false,
    n: 30,
    ...overrides,
  };
}

describe("performanceVerdict", () => {
  it("test_performance_verdict_improving", () => {
    expect(
      performanceVerdict(
        NARRATION,
        kpis({ vdotDelta4w: 0.8, easyPaceDeltaPct4w: 3 }),
      ),
    ).toEqual({
      verdict: "速くなっている。",
      tone: "neutral",
      // The rest is qualitative: the figures behind it are the VitalsRow
      // directly beneath the line, so the line no longer repeats them (#1190).
      rest: "VDOTも、同じ心拍でのペースも上昇。",
    });

    const declining = performanceVerdict(
      NARRATION,
      kpis({ vdotDelta4w: -0.5 }),
    );
    expect(declining.verdict).toBe("落ちている。");
    expect(declining.tone).toBe("warn");
    // Only VDOT moved, so only VDOT is named.
    expect(declining.rest).toBe("実走のVDOTが下がっている。");
    expect(
      performanceVerdict(NARRATION, kpis({ easyPaceDeltaPct4w: 3 })).rest,
    ).toBe("同じ心拍で走れるペースが上がっている。");
    expect(
      performanceVerdict(NARRATION, kpis({ vdotDelta4w: -0.5, easyPaceDeltaPct4w: -3 }))
        .rest,
    ).toBe("VDOTも、同じ心拍でのペースも低下。");

    // No numbers at all: the page still has prose, so it says the numbers are
    // missing rather than claiming a direction.
    expect(performanceVerdict(NARRATION, kpis())).toEqual({
      verdict: "停滞。",
      tone: "neutral",
      rest: "判断材料が不足。",
    });
    // Neither numbers nor prose: nothing has been generated yet.
    expect(performanceVerdict(null, kpis()).rest).toBe(
      "データがまだありません。",
    );
  });

  it("reads moves inside the noise band as 停滞", () => {
    const flat = performanceVerdict(
      NARRATION,
      kpis({ vdotDelta4w: 0.2, easyPaceDeltaPct4w: 1 }),
    );
    expect(flat.verdict).toBe("停滞。");
    expect(flat.rest).toBe("4週で大きな変化なし。");

    // Disagreeing measures establish nothing either — and the rest says so
    // instead of pretending to a direction.
    const mixed = performanceVerdict(
      NARRATION,
      kpis({ vdotDelta4w: 0.8, easyPaceDeltaPct4w: -3 }),
    );
    expect(mixed.verdict).toBe("停滞。");
    expect(mixed.rest).toBe("VDOTと、同じ心拍でのペースの向きが不一致。");
  });

  it("test_performance_rest_omits_the_vitals_numbers", () => {
    // No 4-week delta, no percentage and no ± figure survives in the rest.
    const rests = [
      performanceVerdict(NARRATION, kpis({ vdotDelta4w: 0.8, easyPaceDeltaPct4w: 3 })),
      performanceVerdict(NARRATION, kpis({ vdotDelta4w: -0.5 })),
      performanceVerdict(NARRATION, kpis({ vdotDelta4w: 0.2, easyPaceDeltaPct4w: 1 })),
    ].map((v) => v.rest);
    for (const rest of rests) {
      expect(rest).not.toMatch(/[+−±]|%/);
    }
  });
});

function baseline(
  overrides: Partial<WellnessBaselineDeviation> = {},
): WellnessBaselineDeviation {
  return {
    date: "2026-09-13",
    hrv: metric("hrv"),
    rhr: metric("rhr"),
    readiness: metric("readiness"),
    overall_flag: false,
    ...overrides,
  };
}

describe("conditionVerdict", () => {
  it("test_condition_verdict_rhr_outside", () => {
    const verdict = conditionVerdict(
      status("moderate"),
      baseline({
        rhr: metric("rhr", { z: 1.8, flag: "high", adverse: true }),
      }),
    );

    expect(verdict.verdict).toBe("回復はほぼ正常。");
    expect(verdict.tone).toBe("neutral");
    expect(verdict.rest).toContain("安静時心拍が基準外");
  });

  it("test_condition_verdict_rest", () => {
    const rest = conditionVerdict(status("rest"), null);
    expect(rest.verdict).toBe("回復不足。");
    expect(rest.tone).toBe("bad");
    // Nothing loaded is not an all-clear: the sentence simply stops.
    expect(rest.rest).toBe("");

    const easy = conditionVerdict(status("easy"), baseline());
    expect(easy.verdict).toBe("回復に注意。");
    expect(easy.tone).toBe("warn");
    expect(easy.rest).toBe("基準外の項目なし。");
  });
});

describe("prescriptionOn", () => {
  it("test_today_prescription_picks_today_row", () => {
    const weeks = makeMonthPlan().weeks;

    expect(prescriptionOn(weeks, "2026-09-13")?.prescription_id).toBe(2);
    expect(prescriptionOn(weeks, "2026-09-12")).toBeNull();
    expect(prescriptionOn([], "2026-09-13")).toBeNull();
  });
});

/** 2026-09-15, so a race on 2026-11-30 is exactly 76 days out. */
const TODAY = new Date(2026, 8, 15);

/** The A race the goal page counts down to. */
function goalRace(overrides: Partial<GoalRace> = {}): GoalRace {
  return {
    goal_id: 1,
    race_name: "新潟マラソン",
    race_date: "2026-11-30",
    priority: "A",
    goal_type: "marathon",
    distance_km: 42.195,
    target_time_seconds: 12000, // 3:20:00
    status: "active",
    notes: null,
    ...overrides,
  };
}

function readiness(
  progress: RaceReadiness["progress"],
  currentVdot = 49.2,
): RaceReadiness {
  return {
    current_vdot: currentVdot,
    vdot_source: "objective",
    predicted_times: { full: progress?.predicted_time_seconds ?? 0 },
    goal: null,
    progress,
  };
}

describe("goalVerdict", () => {
  it("test_goal_verdict_on_track", () => {
    // Inside the backend's ±60 s band, so the prediction trails the target by
    // half a minute and the plan is still on schedule.
    const verdict = goalVerdict(
      readiness({
        predicted_time_seconds: 12030, // 3:20:30
        gap_seconds: 30,
        pace_gap_sec_per_km: 0.7,
        weeks_remaining: 10,
        status: "on_track",
      }),
      goalRace(),
      TODAY,
    );

    expect(verdict.verdict).toBe("目標 3:20:00 に対して予測 3:20:30。");
    expect(verdict.rest).toBe("あと 76 日、順調。");
    // 順調 and a warning colour would contradict each other (#1151).
    expect(verdict.tone).toBe("neutral");
  });

  it("test_goal_verdict_behind", () => {
    const verdict = goalVerdict(
      readiness({
        predicted_time_seconds: 12600, // 3:30:00
        gap_seconds: 600,
        pace_gap_sec_per_km: 14.2,
        weeks_remaining: 10,
        status: "behind",
      }),
      goalRace(),
      TODAY,
    );

    expect(verdict.rest).toBe("あと 76 日、遅れ。");
    expect(verdict.tone).toBe("warn");
  });

  it("test_goal_verdict_without_prediction", () => {
    expect(goalVerdict(null, goalRace(), TODAY)).toEqual({
      verdict: "目標 3:20:00。",
      tone: "neutral",
      rest: "あと 76 日。",
    });

    expect(goalVerdict(null, null, TODAY)).toEqual({
      verdict: "目標レース未登録。",
      tone: "neutral",
      rest: "",
    });
  });

  it("test_goal_verdict_ahead", () => {
    // The live 2026-09-15 figures: an hour inside a 4:30:00 target.
    const verdict = goalVerdict(
      readiness({
        predicted_time_seconds: 12589, // 3:29:49
        gap_seconds: -3611,
        pace_gap_sec_per_km: -85.6,
        weeks_remaining: 10,
        status: "ahead",
      }),
      goalRace({ target_time_seconds: 16200 }),
      TODAY,
    );

    expect(verdict.rest).toBe("あと 76 日、前倒し。");
    expect(verdict.tone).toBe("neutral");
  });

  it("says so when the race has no date or no target", () => {
    expect(goalVerdict(null, goalRace({ race_date: null }), TODAY).rest).toBe(
      "日程未定。",
    );
    expect(
      goalVerdict(null, goalRace({ race_date: "2026-09-01" }), TODAY).rest,
    ).toBe("開催済み。");
    expect(
      goalVerdict(null, goalRace({ target_time_seconds: null }), TODAY).verdict,
    ).toBe("目標タイム未設定。");
  });
});

describe("isBehindTarget", () => {
  it("test_is_behind_target", () => {
    expect(
      isBehindTarget({
        predicted_time_seconds: 12600,
        gap_seconds: 600,
        pace_gap_sec_per_km: 14.2,
        weeks_remaining: 10,
        status: "behind",
      }),
    ).toBe(true);

    // A positive gap inside the on-track band is not a warning.
    expect(
      isBehindTarget({
        predicted_time_seconds: 12030,
        gap_seconds: 30,
        pace_gap_sec_per_km: 0.7,
        weeks_remaining: 10,
        status: "on_track",
      }),
    ).toBe(false);

    expect(
      isBehindTarget({
        predicted_time_seconds: 12589,
        gap_seconds: -3611,
        pace_gap_sec_per_km: -85.6,
        weeks_remaining: 10,
        status: "ahead",
      }),
    ).toBe(false);

    expect(isBehindTarget(null)).toBe(false);
    expect(isBehindTarget(undefined)).toBe(false);
  });
});
