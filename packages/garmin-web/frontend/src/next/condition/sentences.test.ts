import { describe, expect, it } from "vitest";
import type { DailyWellness, MetricBaseline } from "../../types";
import { addDays } from "../dates";
import { brokenPath, weekMeans } from "../figure/scale";
import { isOut, metricReading, redDays, usualBand } from "./reading";
import { conditionSentences } from "./sentences";

function baseline(
  metric: MetricBaseline["metric"],
  mean: number,
  std: number,
): MetricBaseline {
  return {
    metric,
    mean,
    std,
    today: null,
    z: null,
    flag: "within",
    adverse: false,
    n: 30,
  };
}

/** Days ending 2026-03-31; the usual ranges are 40–50, 50–70 and 40–80. */
function sentences(
  values: { rhr?: (number | null)[]; readiness?: (number | null)[] },
  overrides: Partial<Parameters<typeof conditionSentences>[0]> = {},
): string {
  const count = 10;
  const fill = (given: (number | null)[] = [], usual: number) => [
    ...Array<number>(count - given.length).fill(usual),
    ...given,
  ];
  const rhr = fill(values.rhr, 45);
  const readiness = fill(values.readiness, 60);
  const days: DailyWellness[] = rhr.map((resting, index) => ({
    date: addDays("2026-03-22", index),
    resting_hr: resting,
    hrv_overnight_ms: 60,
    sleep_seconds: 25200,
    sleep_score: 80,
    training_readiness: readiness[index],
    body_battery_high: 80,
  }));
  const text = conditionSentences({
    dates: days.map((day) => day.date),
    readings: [
      metricReading("rhr", days, baseline("rhr", 45, 5)),
      metricReading("hrv", days, baseline("hrv", 60, 10)),
      metricReading("readiness", days, baseline("readiness", 60, 20)),
    ],
    load: null,
    kmDayBefore: 0,
    garminHrvDays: 0,
    bodyBattery: null,
    isToday: true,
    ...overrides,
  });
  return text.body + text.load;
}

describe("what turns red", () => {
  it("test_red_only_this_morning_or_three_days_in_a_row", () => {
    const f = false;
    const t = true;
    expect(redDays([t, t, f, t, t, t, f, t])).toEqual([f, f, f, t, t, t, f, t]);
    expect(redDays([t, f, f])).toEqual([f, f, f]);
  });

  it("test_good_side_is_never_red", () => {
    expect(isOut(38, [40, 50], "high")).toBe(false);
    expect(isOut(90, [50, 70], "low")).toBe(false);
    expect(isOut(51, [40, 50], "high")).toBe(true);
  });

  it("test_range_is_judged_as_it_is_printed", () => {
    // 50.3–54.9 is printed as 50–55, so a 55 is inside.
    const band = usualBand(baseline("rhr", 52.6, 2.3));
    expect(band).toEqual([50, 55]);
    expect(isOut(55, band, "high")).toBe(false);
    expect(isOut(56, band, "high")).toBe(true);
  });

  it("test_missing_day_breaks_the_streak_and_the_line", () => {
    const text = sentences({ rhr: [55, 55, 55, null, 55] });
    expect(text).toContain("昨日の記録が無く、続いているかは分かりません。");
    const means = weekMeans([1, 1, 1, 1, 1, 1, 1, null, 1]);
    expect(means[6]).toBe(1);
    expect(means[7]).toBeNull();
    expect(means[8]).toBe(1);
    const points = means.slice(5).map((mean, x) =>
      mean == null ? null : { x, y: mean },
    );
    expect(brokenPath(points)).toBe("M1 1M3 1");
    expect(
      brokenPath([{ x: 0, y: 1 }, { x: 1, y: 2 }, null, { x: 3, y: 4 }]),
    ).toBe("M0 1L1 2M3 4");
  });
});

describe("conditionSentences", () => {
  it("test_sentence_tells_first_day_from_a_streak", () => {
    expect(sentences({ rhr: [55], readiness: [20] })).toBe(
      "今朝は安静時心拍と準備度が、いつもの範囲を外れています。" +
        "どちらも今日が1日目です。",
    );
    expect(sentences({ rhr: [55, 55, 55, 55], readiness: [20] })).toContain(
      "安静時心拍は4日続けて外れています。準備度は今日が1日目です。",
    );
    expect(sentences({ rhr: [55, 55], readiness: [20, 20] })).toContain(
      "安静時心拍と準備度は2日続けて外れています。",
    );
  });

  it("test_earlier_streak_is_named_only_beside_a_short_one", () => {
    const earlier = "前に準備度が3日以上続けて外れたのは、3月24日からの4日間です。";
    expect(sentences({ readiness: [20, 20, 20, 20, 60, 60, 60, 20] })).toContain(
      earlier,
    );
    expect(
      sentences({ readiness: [20, 20, 20, 60, 20, 20, 20] }),
    ).not.toContain("前に");
  });

  it("test_good_morning_says_everything_is_as_usual", () => {
    expect(sentences({})).toBe(
      "今朝は安静時心拍、HRV、準備度が、どれもいつもの範囲です。",
    );
    expect(sentences({ rhr: [55, 55, 55, 45] })).toContain(
      "安静時心拍は昨日まで3日続けて外れていました。",
    );
  });

  it("test_a_metric_without_a_record_this_morning_is_said", () => {
    expect(sentences({ readiness: [null] })).toBe(
      "今朝は安静時心拍とHRVが、どちらもいつもの範囲です。準備度は今朝の記録がありません。",
    );
  });

  it("test_yesterdays_record_is_not_called_this_morning", () => {
    const text = sentences({ rhr: [55] }, { isToday: false, kmDayBefore: 12 });
    expect(text).toContain("今朝の記録はまだ届いていません。前の日は12.0km走りました。");
    expect(text).toContain("この朝は安静時心拍が");
    expect(text).toContain("この日が1日目です。");
  });

  it("test_garmins_own_hrv_range_is_named_as_garmins", () => {
    expect(sentences({}, { garminHrvDays: 2 })).toContain(
      "HRVはGarminの出す範囲で見ると、2日続けて低めです。",
    );
  });

  it("test_load_is_named_only_above_its_limit", () => {
    const load = (acwr: number) => ({
      load: {
        end_date: "2026-03-31",
        acute_load_7d: 0,
        chronic_load_28d_weekly: 0,
        acwr,
        status: "optimal" as const,
        load_metric: "distance",
      },
    });
    expect(sentences({}, load(1.3))).not.toContain("負荷");
    expect(sentences({}, load(1.42))).toContain("1.42で、目安の上限の1.3を超えています");
    expect(sentences({}, load(1.6))).toContain("目安の1.5を超えています");
  });
});
