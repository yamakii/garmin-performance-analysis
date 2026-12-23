import { describe, expect, it } from "vitest";

import type { Prescription, PrescriptionStructure } from "../types";
import { dayEntries, sessionName } from "./planDay";
import { sessionStepLines, sessionTotal } from "./sessionSteps";

const REPS: PrescriptionStructure = [
  { step_type: "warmup", duration_minutes: 10, hr_high: 140 },
  {
    repeat_count: 3,
    steps: [
      {
        step_type: "run",
        duration_minutes: 4,
        pace_low_s_per_km: 300,
        pace_high_s_per_km: 310,
      },
      { step_type: "recovery", duration_seconds: 60 },
    ],
  },
  { step_type: "cooldown", duration_minutes: 5 },
];

const session = (overrides: Partial<Prescription> = {}): Prescription => ({
  prescription_id: 1,
  session_type: "threshold",
  title: "4分×3",
  target_km: null,
  target_minutes: 12,
  hr_high: null,
  status: "prescribed",
  ...overrides,
});

describe("sessionSteps", () => {
  it("test_session_steps_total_and_lines", () => {
    expect(sessionTotal(REPS)).toBe("30分");
    expect(sessionStepLines(REPS)).toEqual([
      { name: "アップ", amount: "10分", detail: "心拍140以下" },
      {
        name: "本編",
        amount: "4分×3本",
        detail: "5:00〜5:10/km · つなぎ 1分",
      },
      { name: "ダウン", amount: "5分", detail: "" },
    ]);
  });

  it("test_session_total_is_left_out_when_a_step_has_no_length", () => {
    expect(sessionTotal([...REPS, { step_type: "run" }])).toBeNull();
    // A distance without a pace has no length in time either.
    expect(
      sessionTotal([...REPS, { step_type: "run", distance_m: 1000 }]),
    ).toBeNull();
    expect(sessionTotal(null)).toBeNull();
  });

  it("marks a total that rests on a pace as an estimate", () => {
    expect(
      sessionTotal([
        { step_type: "warmup", duration_minutes: 10 },
        { step_type: "run", distance_m: 2000, pace_low_s_per_km: 300 },
      ]),
    ).toBe("約20分");
  });

  it("names a rep session by the whole time, not its main set", () => {
    expect(sessionName(session({ structure: REPS }))).toMatch(/ 30分$/);
    expect(sessionName(session())).toMatch(/ 12分$/);
    // The week's days say the same amount as the menu above them.
    const [entry] = dayEntries(
      {
        date: "2026-09-13",
        in_month: true,
        prescriptions: [session({ structure: REPS })],
        activities: [],
      },
      "2026-09-13",
    );
    expect(entry.target).toBe("30分");
  });

  it("gives the effort of every part of a round", () => {
    const [line] = sessionStepLines([
      {
        repeat_count: 3,
        steps: [
          { step_type: "run", duration_minutes: 4, pace_low_s_per_km: 300 },
          { step_type: "run", duration_minutes: 1, pace_low_s_per_km: 270 },
        ],
      },
    ]);
    expect(line.amount).toBe("（4分＋1分）×3本");
    expect(line.detail).toBe("5:00/km、4:30/km");
  });

  it("draws no steps for a session of a single step", () => {
    expect(
      sessionStepLines([{ step_type: "run", duration_minutes: 50 }]),
    ).toEqual([]);
  });
});
