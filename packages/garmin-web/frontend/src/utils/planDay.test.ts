import { describe, expect, it } from "vitest";
import { day, row, run, week } from "../test/planBuilders";
import { dayEntries, ladderStepOn, nextLongRun, sessionKind } from "./planDay";

describe("sessionKind", () => {
  it("names a session by its type, then by a purpose that changes it", () => {
    expect(sessionKind(row())).toBe("easy");
    expect(sessionKind(row({ session_type: "long_run" }))).toBe("long");
    expect(sessionKind(row({ session_type: "threshold" }))).toBe("quality");
    expect(sessionKind(row({ purpose: "progression" }))).toBe("quality");
    expect(sessionKind(row({ session_type: "long", purpose: "race" }))).toBe(
      "race",
    );
    expect(sessionKind(row({ session_type: "rest" }))).toBe("other");
  });
});

describe("dayEntries", () => {
  it("pairs the run with the running row, not with the strength one", () => {
    const entries = dayEntries(
      day({
        prescriptions: [
          row({ prescription_id: 1, session_type: "strength", target_km: null }),
          row({ prescription_id: 2 }),
        ],
        activities: [run()],
      }),
    );

    expect(entries.map((entry) => [entry.name, entry.activity != null])).toEqual(
      [
        ["イージー", true],
        ["筋トレ", false],
      ],
    );
  });

  it("lists a run nobody prescribed, also beside one that was written off", () => {
    const extra = dayEntries(
      day({
        prescriptions: [row({ status: "skipped" })],
        activities: [run()],
      }),
    );

    expect(extra[0]).toMatchObject({ skipped: true, activity: null });
    expect(extra[1]).toMatchObject({ name: "ラン", skipped: false });
    expect(extra[1].activity?.activity_id).toBe(9000000103);
  });
});

describe("nextLongRun", () => {
  const ladder = (target_km: number) => ({ ladder_step: { target_km } });

  it("test_next_long_moves_on_once_run", () => {
    const weeks = [
      // Saturday's long run is recorded, though its row still says 予定.
      week(
        "2026-09-14",
        {
          "2026-09-19": {
            prescriptions: [row({ session_type: "long", target_km: 20 })],
            activities: [run({ total_distance_km: 20.1 })],
          },
        },
        ladder(20),
      ),
      week("2026-09-21", {}, ladder(24)),
    ];

    expect(nextLongRun(weeks, "2026-09-19")).toEqual({
      date: "2026-09-27",
      target: "24km",
      hrCeiling: null,
    });
    // The day before, the prescribed one is still next.
    weeks[0].days[5].activities = [];
    expect(nextLongRun(weeks, "2026-09-18")).toMatchObject({
      date: "2026-09-19",
      target: "20km",
    });
  });

  it("keeps the ladder off a week that is over or already has its long run", () => {
    const past = week("2026-09-07", {}, ladder(22));
    expect(ladderStepOn(past, past.week_end, "2026-09-14")).toBeNull();

    const prescribed = week(
      "2026-09-14",
      { "2026-09-19": { prescriptions: [row({ session_type: "long" })] } },
      ladder(25),
    );
    expect(ladderStepOn(prescribed, "2026-09-20", "2026-09-14")).toBeNull();
  });
});
