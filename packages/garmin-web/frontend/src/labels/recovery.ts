import type {
  RecoveryRecommendation,
} from "../types";

/**
 * Japanese wording for the morning recommendation, shared by every surface
 * that shows it (#915). It reads as a state of recovery: what to do today is
 * the plan's to say, and home puts only that in its heading (#1837).
 */
export const RECOVERY_STATE_LABELS: Record<RecoveryRecommendation, string> = {
  quality: "回復は良好",
  moderate: "回復はほぼ正常",
  easy: "回復に注意",
  rest: "回復不足",
  unknown: "回復データなし",
};
