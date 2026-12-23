import { describe, expect, it } from "vitest";
import { compareRaceTimes, raceTime } from "./raceTime";

const NONE = {
  official_net_seconds: null,
  official_gross_seconds: null,
  official_announced_seconds: null,
  official_status: null,
} as const;
const FINAL = {
  official_net_seconds: 7000,
  official_gross_seconds: 7030,
  official_announced_seconds: null,
  official_status: "final",
} as const;

/** One published time, with no word on whether it is net or gross. */
const ANNOUNCED = { ...NONE, official_announced_seconds: 7025 } as const;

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
    expect(raceTime(ANNOUNCED, 7012)).toEqual({ seconds: 7025, mark: "発表" });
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

  it("falls back to watch with watch, never net with another kind", () => {
    for (const official of [NONE, ANNOUNCED]) {
      expect(compareRaceTimes(today, { official, watch: 7650 })).toEqual({
        gap: -638,
        byWatch: true,
      });
    }
  });
});
