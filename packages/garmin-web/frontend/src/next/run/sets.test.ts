import { describe, expect, it } from "vitest";
import type {
  PlanCheckSegment,
  RunFlowStep,
  RunPlan,
  RunReport,
} from "../../types";
import { againstBand, capIsPartial, paceBand, repBands } from "./sets";

const reps = [1, 2].map((rep) => ({ id: `s${rep}`, rep_no: rep }) as RunFlowStep);

function planOf(axis: string, targets: string[]): RunPlan {
  return {
    verdict: "",
    title: "",
    hr_ceiling: { bpm: 140, seconds_over: 600, pct_over: 30 },
    checks: [
      {
        axis,
        target: "4:20-4:30/km",
        actual: "",
        status: "on_plan",
        on_plan: true,
        segments: targets.map((target) => ({ target }) as PlanCheckSegment),
      },
    ],
  };
}

describe("sets", () => {
  it("test_pace_band_reads_both_ends", () => {
    expect(paceBand("4:20-4:30/km")).toEqual({ fast: 260, slow: 270 });
    expect(paceBand("4:30〜4:20")).toEqual({ fast: 260, slow: 270 });
    expect(paceBand("レースペース")).toBeNull();
    expect(paceBand(undefined)).toBeNull();
  });

  it("test_each_rep_gets_its_own_band_or_none", () => {
    const own = repBands(reps, planOf("pace_band", ["4:20-4:30", "4:00-4:10"]));
    expect(own.get("s2")).toEqual({ fast: 240, slow: 250 });
    expect(repBands(reps, planOf("pace_band", [])).size).toBe(2);
    expect(repBands(reps, planOf("pace_band", ["5:00-5:10"])).size).toBe(0);
  });

  it("test_a_cap_on_some_steps_is_not_one_for_the_run", () => {
    const report = (targets: string[]) =>
      ({ plan: planOf("hr_ceiling", targets), flow: { steps: reps } }) as RunReport;
    expect(capIsPartial(report(["140"]))).toBe(true);
    expect(capIsPartial(report(["140", "140"]))).toBe(false);
    expect(capIsPartial(report([]))).toBe(false);
    expect(capIsPartial(null)).toBe(false);
  });

  it("test_distance_from_the_band", () => {
    const band = { fast: 260, slow: 270 };
    expect(againstBand(255, band)).toBe("5秒速い");
    expect(againstBand(259.6, band)).toBe("範囲内");
    expect(againstBand(273, band)).toBe("3秒遅い");
  });
});
