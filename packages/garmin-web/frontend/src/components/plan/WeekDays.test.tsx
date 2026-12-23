import { MemoryRouter } from "react-router-dom";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { PlanDay, Prescription } from "../../types";
import WeekDays from "./WeekDays";

function session(
  id: number,
  rating: string,
  overrides: Partial<Prescription> = {},
): Prescription {
  return {
    prescription_id: id,
    session_type: "easy",
    title: "イージー",
    target_km: 8,
    target_minutes: null,
    hr_high: 145,
    status: "prescribed",
    rating,
    ...overrides,
  };
}

const day = (date: string, prescriptions: Prescription[]): PlanDay => ({
  date,
  in_month: true,
  prescriptions,
  activities: [],
});

function draw(days: PlanDay[]) {
  render(
    <MemoryRouter>
      <WeekDays
        days={days}
        verdict={[]}
        asWritten={false}
        todayIso="2026-06-17"
      />
    </MemoryRouter>,
  );
  return screen.getAllByRole("listitem").map((item) => item.textContent);
}

describe("WeekDays", () => {
  it("test_week_days_mark_only_what_is_ahead", () => {
    const [past, dropped, today, ahead] = draw([
      day("2026-06-15", [session(1, "🟡")]),
      day("2026-06-16", [session(2, "✅", { status: "skipped" })]),
      day("2026-06-17", [session(3, "✅")]),
      day("2026-06-18", [session(4, "🟡")]),
    ]);

    // The rating is about the plan; beside a day gone by it reads as a result.
    expect(past).toContain("記録なし");
    expect(past).not.toContain("注意");
    expect(dropped).toContain("やらなかった");
    expect(dropped).not.toContain("良好");
    expect(today).toContain("今日");
    expect(today).not.toContain("良好");
    expect(ahead).toContain("注意");
  });

  it("names a rest day and other training, and a day without either", () => {
    const [rest, cross, none] = draw([
      day("2026-06-18", [
        session(1, "✅", { session_type: "rest", rationale: "ロング翌日" }),
      ]),
      day("2026-06-19", [
        session(2, "✅", { session_type: "cross", title: "水泳" }),
      ]),
      day("2026-06-20", []),
    ]);

    expect(rest).toContain("休養ロング翌日");
    expect(cross).toContain("水泳");
    expect(none).toContain("予定なし");
  });
});
