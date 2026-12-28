import { describe, expect, it } from "vitest";
import type { ActivitySummary } from "../../types";
import { amongOwn } from "./raceWords";

// Every number below is made up.
const run = (date: string, watch: number, net?: number, race?: string) =>
  ({
    activity_date: date,
    total_time_seconds: watch,
    official_net_seconds: net ?? null,
    race_name: race ?? null,
  }) as ActivitySummary;
const TIMES = { official: { official_net_seconds: 5000 }, watch: 5010 };

describe("amongOwn", () => {
  it("test_fastest_of_all_against_the_last_race", () => {
    expect(
      amongOwn(
        [run("2025-08-01", 5900), run("2025-03-30", 5140, 5130, "見本")],
        TIMES,
      ),
    ).toBe(
      "記録にある同じ距離の中でいちばん速く、前回のレース（2025年3月30日）より2分10秒速いです。",
    );
  });

  it("test_not_fastest_when_an_older_run_was_faster", () => {
    expect(
      amongOwn(
        [run("2025-03-30", 5140, 5130, "見本"), run("2024-03-30", 4900)],
        TIMES,
      ),
    ).toBe("前回のレース（2025年3月30日）より2分10秒速いです。");
  });

  it("test_slower_than_a_race_without_a_net_time", () => {
    expect(amongOwn([run("2025-03-30", 4950, undefined, "見本")], TIMES)).toBe(
      "前回のレース（2025年3月30日）より1分00秒遅いです（時計どうし）。",
    );
  });

  it("test_nothing_to_say_without_earlier_runs", () => {
    expect(amongOwn([], TIMES)).toBeNull();
  });
});
