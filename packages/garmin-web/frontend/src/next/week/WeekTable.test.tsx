import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { render, screen, within } from "../../test/utils";
import type { PlanActivity, PlanDay, Prescription } from "../../types";
import { mainSteps, sessionBar, weekRows } from "./sessions";
import WeekTable from "./WeekTable";

function planned(
  id: number,
  values: Partial<Prescription> = {},
): Prescription {
  return {
    prescription_id: id,
    session_type: "easy",
    title: "",
    target_km: null,
    target_minutes: 40,
    hr_high: 145,
    status: "prescribed",
    ...values,
  };
}

function ran(id: number, values: Partial<PlanActivity> = {}): PlanActivity {
  return {
    activity_id: id,
    activity_name: null,
    total_distance_km: 8.04,
    avg_pace_seconds_per_km: 400,
    avg_heart_rate: 139,
    ...values,
  };
}

function day(
  date: string,
  prescriptions: Prescription[] = [],
  activities: PlanActivity[] = [],
): PlanDay {
  return { date, in_month: true, prescriptions, activities };
}

const TODAY = "2026-04-29";
const REST = { session_type: "rest", target_minutes: null, hr_high: null };
const STRUCTURE = [
  { step_type: "run" as const, distance_m: 10000, hr_high: 145 },
  {
    step_type: "run" as const,
    distance_m: 5000,
    hr_high: 160,
    pace_low_s_per_km: 330,
    pace_high_s_per_km: 335,
    label: "MP",
  },
];

const DAYS = [
  day("2026-04-27", [planned(1)], [ran(11)]),
  day("2026-04-28", [planned(2)], [ran(12, { avg_heart_rate: 151 })]),
  day(TODAY, [planned(3, { status: "skipped" })]),
  day("2026-04-30", [planned(4, { ...REST, rationale: "用事のため" })]),
  day("2026-05-01", [planned(5, { ...REST, rationale: "用事のため" })]),
  day("2026-05-02", [
    planned(6, {
      session_type: "long",
      purpose: "long_goal_pace",
      target_km: 15,
      target_minutes: null,
      hr_high: 160,
      rationale: "午前中に",
      structure: STRUCTURE,
    }),
  ]),
  day("2026-05-03"),
];

function rowOf(name: string | RegExp): HTMLElement {
  return screen.getByRole("rowheader", { name }).closest("tbody")!;
}

describe("WeekTable", () => {
  it("test_week_table_shows_plan_and_result", () => {
    render(
      <MemoryRouter>
        <WeekTable label="今週" days={DAYS} todayIso={TODAY} />
      </MemoryRouter>,
    );
    // Run: what was run, with the plan under it, and a way to the run.
    const done = within(rowOf("27 月"));
    expect(done.getByRole("link", { name: "イージー" })).toHaveAttribute(
      "href",
      "/activities/11",
    );
    expect(done.getByText("8.0km")).toBeInTheDocument();
    expect(done.getByText("平均139")).not.toHaveClass("nx-out");
    expect(done.getByText(/予定は40分、心拍145まで/)).toBeInTheDocument();
    // Red only where the average went over the cap.
    expect(within(rowOf("28 火")).getByText("平均151")).toHaveClass("nx-out");
    // Called off.
    expect(within(rowOf("29 水")).getByText("やめました")).toBeInTheDocument();
    // Ahead: the amount, the cap, the steps and the coach's note.
    const ahead = within(rowOf("2 土"));
    expect(ahead.getByText("MPロング")).toBeInTheDocument();
    expect(ahead.getByText("15km")).toBeInTheDocument();
    expect(ahead.getByText("160まで")).toBeInTheDocument();
    expect(ahead.getAllByRole("listitem")).toHaveLength(2);
    expect(ahead.getByText("午前中に。")).toBeInTheDocument();
    expect(within(rowOf("3 日")).getByText("予定なし")).toBeInTheDocument();
  });

  it("test_week_table_joins_rest_days_with_the_same_reason", () => {
    expect(weekRows(DAYS, TODAY).map((row) => row.day)).toEqual([
      "27 月",
      "28 火",
      "29 水",
      "30–5/1",
      "2 土",
      "3 日",
    ]);
    const apart = [
      day("2026-04-30", [planned(4, { ...REST, rationale: "用事のため" })]),
      day("2026-05-01", [planned(5, { ...REST, rationale: "脚を休める" })]),
    ];
    expect(weekRows(apart, TODAY)).toHaveLength(2);
  });

  it("test_week_table_says_a_changed_run_was_changed", () => {
    const rows = weekRows(
      [
        day(
          "2026-04-28",
          [planned(1, { status: "replaced", target_minutes: 60 })],
          [ran(11)],
        ),
        day("2026-04-29", [], [ran(12)]),
      ],
      TODAY,
    );
    expect(rows[0].name).toBe("別の内容で走った");
    expect(rows[0].note).toContain("予定はイージー 60分");
    expect(rows[1].note).toContain("予定になかったラン");
  });

  it("test_week_table_gives_a_run_on_a_rest_day_one_line", () => {
    const rest = (id: number) =>
      planned(id, { ...REST, rationale: "用事のため" });
    const days = [
      day("2026-04-26", [rest(1)]),
      day("2026-04-27", [rest(2)], [ran(11)]),
      day("2026-04-28", [rest(3)]),
    ];
    const rows = weekRows(days, TODAY);
    expect(rows.map((row) => [row.day, row.name])).toEqual([
      ["26 日", "休み"],
      ["27 月", "ラン"],
      ["28 火", "休み"],
    ]);
    expect(rows[1].activityId).toBe(11);
    expect(rows[1].note).toContain("予定は休み");
    expect(rows[1].note).not.toContain("予定になかったラン");
    // "No time to run" under a run would contradict it.
    expect(rows[1].comment).toBe("");
  });

  it("test_session_bar_fills_what_the_session_is_for", () => {
    expect(mainSteps(STRUCTURE)).toEqual([false, true]);
    const reps = [
      { step_type: "warmup" as const, duration_minutes: 10, hr_high: 145 },
      {
        repeat_count: 2,
        steps: [
          { step_type: "run" as const, duration_minutes: 4 },
          { step_type: "recovery" as const, duration_minutes: 1 },
        ],
      },
    ];
    const bar = sessionBar(reps);
    // The jogs between the efforts are left as gaps.
    expect(bar?.map((part) => part.main)).toEqual([false, true, true]);
    expect(bar?.map((part) => part.start)).toEqual([0, 50, 75]);
    // A step without a length cannot be drawn to scale.
    expect(sessionBar([{ step_type: "run", hr_high: 145 }])).toBeNull();
  });
});
