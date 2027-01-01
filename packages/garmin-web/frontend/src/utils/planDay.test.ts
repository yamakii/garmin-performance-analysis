import { describe, expect, it } from "vitest";
import { day, row, run, week } from "../test/planBuilders";
import {
  dayEntries,
  ladderStepOn,
  mainRun,
  nextLongRun,
  sessionKind,
} from "./planDay";

const TODAY = "2026-09-15";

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
      TODAY,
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
      TODAY,
    );

    expect(extra[0]).toMatchObject({ skipped: true, activity: null });
    expect(extra[1]).toMatchObject({ name: "ラン", skipped: false });
    expect(extra[1].activity?.activity_id).toBe(9000000103);
  });
});

describe("a run on a rest day", () => {
  const rest = row({
    session_type: "rest",
    target_km: null,
    hr_high: null,
    rationale: "用事のため",
  });

  it("test_run_on_a_rest_day_is_one_entry", () => {
    // The status is settled by the next morning's sync, the run is a fact now.
    for (const status of ["prescribed", "done", "replaced"] as const) {
      const entries = dayEntries(
        day({ prescriptions: [{ ...rest, status }], activities: [run()] }),
        TODAY,
      );
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        name: "ラン",
        kind: "easy",
        rest: false,
        changedFrom: "休み",
        reason: null,
      });
    }
    // Not run: still a rest day.
    expect(dayEntries(day({ prescriptions: [rest] }), TODAY)).toMatchObject([
      { rest: true, activity: null, reason: "用事のため" },
    ]);
  });

  it("test_second_run_on_a_rest_day", () => {
    const entries = dayEntries(
      day({
        prescriptions: [rest],
        activities: [run({ activity_id: 1 }), run({ activity_id: 2 })],
      }),
      TODAY,
    );
    expect(
      entries.map((entry) => [entry.activity?.activity_id, entry.changedFrom]),
    ).toEqual([
      [1, "休み"],
      [2, "休み"],
    ]);
  });
});

describe("a day with two runs", () => {
  const warmUp = run({ activity_id: 1, total_distance_km: 2 });
  const race = run({ activity_id: 2, total_distance_km: 10.1 });

  it("test_race_takes_the_race_not_its_warm_up", () => {
    for (const target_km of [10, null]) {
      const entries = dayEntries(
        day({
          prescriptions: [row({ session_type: "race", target_km })],
          activities: [warmUp, race],
        }),
        TODAY,
      );
      expect(entries[0]).toMatchObject({ kind: "race", activity: race });
      expect(entries[1]).toMatchObject({ name: "ラン", activity: warmUp });
      expect(mainRun(entries)).toBe(entries[0]);
    }
  });

  it("leaves a written-off row without the run of the next one", () => {
    const entries = dayEntries(
      day({
        prescriptions: [
          row({ prescription_id: 1, status: "skipped" }),
          row({ prescription_id: 2, session_type: "long", status: "done" }),
        ],
        activities: [race],
      }),
      TODAY,
    );

    expect(entries).toHaveLength(2);
    expect(entries[1]).toMatchObject({ kind: "long", activity: race });
  });
});

describe("a run whose day has passed", () => {
  it("test_unrecorded_past_run_is_not_ahead", () => {
    const pending = day({ prescriptions: [row({ session_type: "long" })] });

    expect(dayEntries(pending, "2026-09-15")[0].ahead).toBe(true);
    expect(dayEntries(pending, "2026-09-16")[0].ahead).toBe(false);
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

  it("test_ladder_yields_to_a_prescribed_week", () => {
    const past = week("2026-09-07", {}, ladder(22));
    expect(ladderStepOn(past, past.week_end, "2026-09-14")).toBeNull();

    // Prescribed without a long run: the plan has spoken, the ladder has not.
    const rested = week(
      "2026-09-14",
      { "2026-09-20": { prescriptions: [row({ session_type: "rest" })] } },
      ladder(24),
    );
    expect(nextLongRun([rested], "2026-09-14")).toBeNull();
  });

  it("does not call a race step of the ladder a long run", () => {
    const raceWeek = week("2026-09-14", {}, {
      ladder_step: { target_km: 42.2, kind: "race" },
    });

    expect(nextLongRun([raceWeek], "2026-09-14")).toBeNull();
    expect(
      dayEntries(raceWeek.days[6], "2026-09-14", raceWeek.ladder_step)[0],
    ).toMatchObject({ kind: "race", name: "レース" });
  });
});
