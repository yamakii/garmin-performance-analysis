import { describe, expect, it } from "vitest";
import type { MetricBaseline, WellnessBaselineDeviation } from "../../types";
import {
  bandNote,
  bandOf,
  isAdverse,
  isAdverseReading,
  judgedMorning,
  morningSentence,
  rollingMean,
} from "./recoverySeries";

const TODAY = new Date(2026, 2, 10);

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

function baseline(
  rhr: Partial<MetricBaseline>,
  hrv: Partial<MetricBaseline>,
  date = "2026-03-10",
): WellnessBaselineDeviation {
  return {
    date,
    rhr: metric("rhr", rhr),
    hrv: metric("hrv", hrv),
    readiness: metric("readiness"),
    overall_flag: false,
  };
}

describe("rollingMean", () => {
  it("test_rolling_mean_needs_four_readings_in_seven_days", () => {
    const readings = [40, 42, 44, 46, 48].map((value, i) => ({
      date: `2026-03-0${i + 1}`,
      value,
    }));
    expect(rollingMean(readings)).toEqual([null, null, null, 43, 44]);
  });

  it("test_rolling_mean_counts_days_not_readings", () => {
    const readings = [
      { date: "2026-03-01", value: 90 },
      { date: "2026-03-02", value: 40 },
      { date: "2026-03-03", value: 40 },
      { date: "2026-03-05", value: null },
      { date: "2026-03-07", value: 40 },
      // 3/2 – 3/8: the 90 of 3/1 is out of the window, the null is not a day.
      { date: "2026-03-08", value: 44 },
      // 3/14 – 3/20 holds one reading.
      { date: "2026-03-20", value: 44 },
    ];
    expect(rollingMean(readings).slice(-2)).toEqual([41, null]);
  });
});

describe("isAdverse", () => {
  it("test_only_the_bad_side_is_adverse", () => {
    const band = { lo: 46, hi: 54 };
    expect(isAdverse(55, band, "above")).toBe(true);
    expect(isAdverse(45, band, "above")).toBe(false);
    expect(isAdverse(45, band, "below")).toBe(true);
    expect(isAdverse(46, band, "below")).toBe(false);
    expect(isAdverse(null, band, "below")).toBe(false);
    expect(isAdverse(45, null, "below")).toBe(false);
  });
});

/** What the server returns for a night without a reading: no band either. */
const NOT_MEASURED = { mean: null, std: null, today: null, z: null } as const;

describe("isAdverseReading", () => {
  it("test_judged_morning_follows_the_server", () => {
    // The served band is rounded: 47 sits on 44.9 + 2.1, but is adverse.
    const served = baseline(
      { mean: 44.9, std: 2.1, today: 47, adverse: true },
      {},
    );
    const band = bandOf(served.rhr);
    const judged = judgedMorning(served, "rhr");
    expect(
      isAdverseReading({ date: "2026-03-10", value: 47 }, band, "above", judged),
    ).toBe(true);
    // Any other day is compared with the band itself.
    expect(
      isAdverseReading({ date: "2026-03-09", value: 47 }, band, "above", judged),
    ).toBe(false);
    expect(
      isAdverseReading({ date: "2026-03-09", value: 48 }, band, "above", judged),
    ).toBe(true);
  });
});

describe("bandNote", () => {
  it("test_band_note_names_the_reason", () => {
    const drawn = "基準の範囲は、直近30日の平均±標準偏差です。";
    expect(bandNote(baseline({}, {}), TODAY)).toBe(drawn);
    // 30 nights of history, but none last night.
    expect(bandNote(baseline({}, NOT_MEASURED), TODAY)).toBe(
      `${drawn}HRVは今朝の記録が無いので、範囲を描いていません。`,
    );
    expect(bandNote(baseline(NOT_MEASURED, NOT_MEASURED), TODAY)).toBe(
      "安静時心拍とHRVは今朝の記録が無いので、範囲を描いていません。",
    );
    expect(
      bandNote(baseline({}, { mean: null, std: null, n: 5 }), TODAY),
    ).toBe(`${drawn}HRVは個人の基準がまだ無いので、範囲を描いていません。`);
    // Loading or failed: nothing is claimed about the baseline.
    expect(bandNote(null, TODAY)).toBe("");
  });
});

describe("morningSentence", () => {
  it("test_recovery_sentence", () => {
    expect(
      morningSentence(baseline({ adverse: true }, { adverse: true }), TODAY),
    ).toBe("今朝は2つとも基準の外です。");
    expect(morningSentence(baseline({}, { adverse: true }), TODAY)).toBe(
      "今朝はHRVが基準の外です。",
    );
    expect(morningSentence(baseline({}, {}), TODAY)).toBe(
      "今朝は2つとも、悪いほうには外れていません。",
    );
    // A night that was not recorded is not called fine.
    expect(morningSentence(baseline({}, NOT_MEASURED), TODAY)).toBe(
      "今朝の安静時心拍は、悪いほうには外れていません。",
    );
    // An old reading is dated rather than called this morning.
    expect(
      morningSentence(baseline({ adverse: true }, {}, "2026-03-08"), TODAY),
    ).toBe("3/8の朝は安静時心拍が基準の外です。");
    expect(
      morningSentence(
        baseline({ mean: null, std: null }, { mean: null, std: null }),
        TODAY,
      ),
    ).toBeNull();
    expect(morningSentence(null, TODAY)).toBeNull();
  });
});
