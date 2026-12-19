import { describe, expect, it } from "vitest";
import { kgReadings, sharedSpanScales } from "./bodyCompositionSeries";

function readings(...kgs: number[]) {
  return kgs.map((kg, i) => ({ date: `2026-03-0${i + 1}`, kg }));
}

describe("kgReadings", () => {
  it("test_kg_readings_drop_unmeasured_days", () => {
    const series = [
      { date: "2026-03-01", weight_kg: 70, fat_mass: null, lean_mass: null },
      { date: "2026-03-04", weight_kg: 69, fat_mass: 14, lean_mass: 55 },
    ];
    expect(kgReadings(series, "weight_kg")).toHaveLength(2);
    expect(kgReadings(series, "fat_mass")).toEqual([
      { date: "2026-03-04", kg: 14 },
    ]);
  });
});

describe("sharedSpanScales", () => {
  it("test_body_composition_panels_share_one_span", () => {
    expect(
      sharedSpanScales([readings(70.2, 68.6), readings(14), readings(55.1, 56)]),
    ).toEqual([
      [67, 71],
      [12, 16],
      [54, 58],
    ]);
  });

  it("test_span_grows_until_every_reading_fits", () => {
    // 5.2 kg of weight change: all three axes widen together.
    const components = [readings(70.2, 65), readings(14, 13), readings(55)];
    const scales = sharedSpanScales(components);
    scales.forEach((scale, i) => {
      expect(scale![1] - scale![0]).toBe(6);
      for (const { kg } of components[i]) {
        expect(kg).toBeGreaterThanOrEqual(scale![0]);
        expect(kg).toBeLessThanOrEqual(scale![1]);
      }
    });
  });

  it("test_an_unmeasured_component_has_no_scale", () => {
    expect(sharedSpanScales([readings(70), [], []])).toEqual([
      [68, 72],
      null,
      null,
    ]);
  });
});
