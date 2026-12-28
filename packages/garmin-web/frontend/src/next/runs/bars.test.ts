import { describe, expect, it } from "vitest";
import type { ActivitySummary } from "../../types";
import { linear } from "../figure/scale";
import { barsOf, labelsOf, stackOf, ticksOf, worthLabel } from "./bars";

function run(day: string, km: number, type: string): ActivitySummary {
  return {
    activity_date: day,
    total_distance_km: km,
    session_type: type,
    purpose: null,
    race_name: type === "race" ? "見本ハーフ（春）" : null,
  } as ActivitySummary;
}

describe("bars", () => {
  it("test_a_day_with_two_runs_is_one_stacked_bar", () => {
    const [bar] = barsOf(
      [run("2030-06-09", 3, "easy"), run("2030-06-09", 20, "long")],
      "2030-06-01",
      false,
    );
    expect([bar.slot, bar.km]).toEqual([8, 23]);
    expect(stackOf(bar)).toEqual([
      { tone: "hard", from: 0, to: 20 },
      { tone: "soft", from: 20, to: 23 },
    ]);
  });

  it("test_months_are_placed_over_a_year_end", () => {
    const bars = barsOf(
      [run("2031-01-05", 5, "easy"), run("2030-11-05", 5, "easy")],
      "2030-10-20",
      true,
    );
    expect(bars.map(({ slot }) => slot)).toEqual([1, 3]);
  });

  it("test_labels_never_touch_each_other_or_a_taller_bar", () => {
    const bars = barsOf(
      [
        run("2030-06-05", 9, "long"),
        run("2030-06-04", 21, "race"),
        run("2030-06-03", 20, "long"),
      ],
      "2030-06-01",
      false,
    );
    const labels = labelsOf(bars, {
      x: (slot) => slot * 4 + 100,
      y: linear([0, 21], 40, 100),
      barWidth: 3,
      width: 350,
      wants: worthLabel(bars, false, 90),
    });
    expect(labels.map(({ text }) => text)).toEqual(["見本ハーフ 21"]);
  });

  it("test_a_cut_short_first_year_yields_its_label", () => {
    const labels = ticksOf("2030-10-01", 27, true, 4).map(({ label }) => label);
    expect(labels).toEqual(["2031", "2032"]);
  });
});
