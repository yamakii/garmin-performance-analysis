import type { RunFlowStep, RunPlan, RunReport } from "../../types";

/** Reading a session of several steps (#1898). */

export interface PaceBand {
  fast: number;
  slow: number;
}

/** "4:20-4:30/km" → its two ends in seconds; null for any other wording. */
export function paceBand(text: string | undefined): PaceBand | null {
  const match = /(\d+):(\d{2})\s*[-–〜~]\s*(\d+):(\d{2})/.exec(text ?? "");
  if (match == null) {
    return null;
  }
  const [a, b, c, d] = match.slice(1).map(Number);
  const ends = [a * 60 + b, c * 60 + d];
  return { fast: Math.min(...ends), slow: Math.max(...ends) };
}

/**
 * Whether the heart-rate cap was set for some of the steps only: the reps of
 * a session are meant to run above the cap of its warm-up.
 */
export function capIsPartial(report: RunReport | null): boolean {
  const capped =
    report?.plan?.checks.find(({ axis }) => axis === "hr_ceiling")?.segments ??
    [];
  return capped.length > 0 && (report?.flow?.steps.length ?? 0) > capped.length;
}

export function repsOf(steps: RunFlowStep[]): RunFlowStep[] {
  return steps.filter((step) => step.rep_no != null);
}

/**
 * The pace asked of each rep, by step id. The plan lists its steps in the
 * order they were run, so they are matched only when there is one per rep.
 */
export function repBands(
  reps: RunFlowStep[],
  plan: RunPlan | null,
): Map<string, PaceBand> {
  const check = plan?.checks.find(({ axis }) => /^pace_band/.test(axis));
  const segments = check?.segments ?? [];
  // Fewer or more steps than reps: which rep a band was for is not known.
  if (segments.length > 0 && segments.length !== reps.length) {
    return new Map();
  }
  const bands = new Map<string, PaceBand>();
  reps.forEach((rep, at) => {
    const band = paceBand(
      segments.length > 0 ? segments[at].target : check?.target,
    );
    if (band != null) {
      bands.set(rep.id, band);
    }
  });
  return bands;
}

/** "4秒速い" / "範囲内" / "3秒遅い" */
export function againstBand(pace: number, { fast, slow }: PaceBand): string {
  const shown = Math.round(pace);
  if (shown < fast) {
    return `${fast - shown}秒速い`;
  }
  return shown > slow ? `${shown - slow}秒遅い` : "範囲内";
}
