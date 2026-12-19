import type { PlanActivity, PlanDay, PlanWeek, Prescription } from "../types";

/** Small plan rows for the plan tests; every number is made up. */
export function row(overrides: Partial<Prescription> = {}): Prescription {
  return {
    prescription_id: 1,
    session_type: "easy",
    title: "イージー 8km",
    target_km: 8,
    target_minutes: null,
    hr_high: 145,
    status: "prescribed",
    ...overrides,
  };
}

export function run(overrides: Partial<PlanActivity> = {}): PlanActivity {
  return {
    activity_id: 9000000103,
    activity_name: "ジョグ",
    total_distance_km: 8.2,
    avg_pace_seconds_per_km: 378.5,
    avg_heart_rate: 141,
    ...overrides,
  };
}

export function day(overrides: Partial<PlanDay> = {}): PlanDay {
  return {
    date: "2026-09-15",
    in_month: true,
    prescriptions: [],
    activities: [],
    ...overrides,
  };
}

/** A Monday-start week from `weekStart`, with the given days filled in. */
export function week(
  weekStart: string,
  days: Record<string, Partial<PlanDay>> = {},
  overrides: Partial<PlanWeek> = {},
): PlanWeek {
  const start = Date.parse(`${weekStart}T00:00:00Z`);
  const dates = Array.from({ length: 7 }, (_, i) =>
    new Date(start + i * 86_400_000).toISOString().slice(0, 10),
  );
  return {
    week_start: weekStart,
    week_end: dates[6],
    in_month: true,
    ladder_step: null,
    review_exists: false,
    adherence: { prescribed: 0, done: 0, replaced: 0, skipped: 0, pending: 0 },
    days: dates.map((date) => day({ date, ...days[date] })),
    ...overrides,
  };
}
