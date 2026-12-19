import { describe, expect, it } from "vitest";
import { conditionsParts } from "./conditions";

describe("conditionsParts", () => {
  it("test_conditions_read_in_one_order", () => {
    expect(
      conditionsParts({
        temp_c: 24.1,
        humidity_pct: 68,
        wind_mps: 2.1,
        terrain: "undulating",
        elevation_gain_m: 128.4,
      }),
    ).toEqual([
      "気温 24.1°C",
      "湿度 68%",
      "風 2.1m/s",
      "地形 起伏あり",
      "獲得標高 128m",
    ]);
  });

  it("test_conditions_omit_what_was_not_measured", () => {
    // A missing reading is left out rather than printed as a dash.
    expect(
      conditionsParts({
        temp_c: 18.0,
        humidity_pct: null,
        wind_mps: null,
        terrain: null,
        elevation_gain_m: null,
      }),
    ).toEqual(["気温 18°C"]);
  });
});
