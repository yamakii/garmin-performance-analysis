import { describe, expect, it } from "vitest";
import { compareRaceTimes, raceTime } from "./raceTime";

const NONE = {
  official_net_seconds: null,
  official_gross_seconds: null,
  official_status: null,
} as const;
const FINAL = {
  official_net_seconds: 7000,
  official_gross_seconds: 7030,
  official_status: "final",
} as const;

describe("raceTime", () => {
  it("shows the net time, and marks every time that is not a final net time", () => {
    expect(raceTime(FINAL, 7012)).toEqual({ seconds: 7000, mark: null });
    expect(
      raceTime({ ...FINAL, official_status: "provisional" }, 7012),
    ).toEqual({ seconds: 7000, mark: "速報" });
    expect(raceTime({ ...FINAL, official_net_seconds: null }, 7012)).toEqual({
      seconds: 7030,
      mark: "グロス",
    });
    expect(raceTime(NONE, 7012)).toEqual({ seconds: 7012, mark: "時計" });
    expect(raceTime(NONE, null)).toBeNull();
  });
});

describe("compareRaceTimes", () => {
  const today = { official: FINAL, watch: 7012 };

  it("compares net with net when both races have one", () => {
    const earlier = { ...FINAL, official_net_seconds: 7600 };
    expect(compareRaceTimes(today, { official: earlier, watch: 7650 })).toEqual(
      { gap: -600, byWatch: false },
    );
  });

  it("falls back to watch with watch, never net with watch", () => {
    expect(compareRaceTimes(today, { official: NONE, watch: 7650 })).toEqual({
      gap: -638,
      byWatch: true,
    });
  });
});
