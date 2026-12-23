import { describe, expect, it } from "vitest";
import type { MetricBaseline } from "../types";
import { hrvNote, usualNote, zBandStyle, zDirection, zDotStyle } from "./baselineZ";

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

describe("zDirection", () => {
  it("test_z_direction_follows_the_metric_polarity", () => {
    // Ground contact time is worse when high: a positive z points the bad way.
    expect(zDirection(1.2, true)).toBe("unfavorable");
    expect(zDirection(-1.2, true)).toBe("favorable");
    // Cadence is worse when low, so the same signs read the other way round.
    expect(zDirection(1.2, false)).toBe("favorable");
    expect(zDirection(-1.2, false)).toBe("unfavorable");
    // No reading, no direction.
    expect(zDirection(null, true)).toBe("neutral");
    expect(zDirection(0, true)).toBe("neutral");
  });
});

describe("zBandStyle / zDotStyle", () => {
  it("test_z_band_is_the_middle_two_thirds", () => {
    // The track is ±3σ and the band is ±2σ, so the band is fixed geometry the
    // dot can be read against (#1270).
    expect(zBandStyle()).toEqual({ left: "16.67%", width: "66.67%" });
  });

  it("test_z_dot_sits_at_the_reading", () => {
    // 0.58σ on the unfavourable side: just right of centre, inside the band.
    expect(zDotStyle({ z: 0.58, direction: "unfavorable" })).toEqual({
      left: "59.67%",
    });
    expect(zDotStyle({ z: 2.1, direction: "favorable" })).toEqual({
      left: "15%",
    });
    // Beyond the track it stops at the end rather than leaving it.
    expect(zDotStyle({ z: 4, direction: "unfavorable" })).toEqual({
      left: "100%",
    });
    // A reading exactly on the baseline sits on the centre line.
    expect(zDotStyle({ z: 0, direction: "neutral" })).toEqual({ left: "50%" });
    // No reading, no mark.
    expect(zDotStyle({ z: null, direction: "neutral" })).toBeNull();
  });
});

describe("usualNote", () => {
  it("test_vitals_note_says_usual_range", () => {
    const band = { mean: 60, std: 5 };
    expect(usualNote(metric("rhr", { ...band, today: 58, adverse: false }))).toBe(
      "いつもは 55–65",
    );
    expect(usualNote(metric("rhr", { ...band, today: 70, adverse: true }))).toBe(
      "いつもの 55–65 より高い",
    );
    expect(usualNote(null)).toBeNull();
  });
});

describe("hrvNote", () => {
  it("test_hrv_note_keeps_garmins_baseline_apart", () => {
    const quiet = { hrv_below_baseline_days: 0, under_recovery: false };
    const low = { hrv_below_baseline_days: 2, under_recovery: true };
    const band = { mean: 60, std: 5 };

    // Outside the personal band while Garmin sees nothing: still outside いつもの.
    expect(hrvNote(metric("hrv", { ...band, adverse: true }), quiet)).toEqual({
      note: "いつもの 55–65 より低い",
      warn: true,
    });
    // Inside the band while Garmin flags a streak: the streak is Garmin's.
    expect(hrvNote(metric("hrv", { ...band, adverse: false }), low)).toEqual({
      note: "いつもは 55–65 · Garmin基準割れ 2日連続",
      warn: true,
    });
    expect(hrvNote(null, null)).toEqual({ note: "基準データなし", warn: false });
  });
});
