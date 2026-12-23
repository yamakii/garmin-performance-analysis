import { describe, expect, it } from "vitest";

import type { RecoveryRecommendation, RecoveryStatus } from "../types";
import { bodyState, conditionVerdict } from "../utils/verdict";
import { RECOVERY_STATE_LABELS } from "./recovery";

function makeStatus(recommendation: RecoveryRecommendation): RecoveryStatus {
  return {
    date: "2026-08-09",
    recommendation,
    score: 72,
    reasons: ["HRVは基準内、睡眠スコアも良好です"],
    training_readiness: 72,
    body_battery_high: 88,
    sleep_score: 74,
    sleep_seconds: 25920,
  };
}

describe("recovery labels", () => {
  /**
   * Home gives the state as the reason under its heading and 体調 as its own
   * heading. Both take the word and the tone from here (#915, #1837).
   */
  it("test_recovery_labels_single_source", () => {
    const recommendations: RecoveryRecommendation[] = [
      "quality",
      "moderate",
      "easy",
      "rest",
      "unknown",
    ];

    for (const recommendation of recommendations) {
      const status = makeStatus(recommendation);

      const home = bodyState(status, null);
      expect(home?.label).toBe(RECOVERY_STATE_LABELS[recommendation]);

      const condition = conditionVerdict(status, null);
      expect(condition.verdict).toBe(`${home?.label}。`);
      expect(condition.tone).toBe(home?.tone);
    }
  });
});
