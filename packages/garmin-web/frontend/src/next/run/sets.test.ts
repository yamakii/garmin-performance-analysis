import { describe, expect, it } from "vitest";
import { againstBand, paceBand } from "./sets";

describe("sets", () => {
  it("test_pace_band_reads_both_ends", () => {
    expect(paceBand("4:20-4:30/km")).toEqual({ fast: 260, slow: 270 });
    expect(paceBand("4:30〜4:20")).toEqual({ fast: 260, slow: 270 });
    expect(paceBand("レースペース")).toBeNull();
    expect(paceBand(undefined)).toBeNull();
  });

  it("test_distance_from_the_band", () => {
    const band = { fast: 260, slow: 270 };
    expect(againstBand(255, band)).toBe("5秒速い");
    expect(againstBand(259.6, band)).toBe("範囲内");
    expect(againstBand(273, band)).toBe("3秒遅い");
  });
});
