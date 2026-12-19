import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { day, row, run } from "../../test/planBuilders";
import DayCell from "./DayCell";

function renderCell(
  props: Omit<Parameters<typeof DayCell>[0], "todayIso"> & {
    todayIso?: string;
  },
): HTMLElement {
  render(
    <MemoryRouter>
      <DayCell todayIso="2026-09-14" {...props} />
    </MemoryRouter>,
  );
  return screen.getByRole("cell");
}

describe("DayCell", () => {
  it("test_day_cell_links_to_the_activity", () => {
    const cell = renderCell({
      day: day({
        prescriptions: [row({ session_type: "long", status: "done" })],
        activities: [run({ total_distance_km: 20 })],
      }),
    });

    const link = screen.getByRole("link", { name: "9/15 ロング 20.0km の詳細" });
    expect(link).toHaveAttribute("href", "/activities/9000000103");
    // One run, so the whole cell opens it.
    expect(link).toHaveClass("after:inset-0");
    expect(link).toHaveTextContent("6:19/km141bpm");
    expect(cell).toHaveClass("bg-accent-tint");
  });

  it("test_rest_day_is_quiet", () => {
    const cell = renderCell({
      day: day({
        prescriptions: [
          row({
            session_type: "rest",
            target_km: null,
            hr_high: null,
            rationale: "前日の疲れを抜く。",
          }),
        ],
      }),
    });

    expect(cell).toHaveTextContent(/^15休養$/);
    expect(cell.outerHTML).not.toContain("warn");
  });

  it("names the original session of a changed one without a warning colour", () => {
    const cell = renderCell({
      day: day({
        prescriptions: [
          row({ session_type: "long", target_km: 17, status: "replaced" }),
        ],
        activities: [run()],
      }),
    });

    expect(screen.getByText("代替")).toBeInTheDocument();
    expect(screen.getByText("予定: ロング 17km")).toBeInTheDocument();
    expect(cell.outerHTML).not.toContain("warn");
  });

  it("strikes a session that was not done and says so", () => {
    const cell = renderCell({
      day: day({ prescriptions: [row({ status: "skipped" })] }),
    });

    expect(cell.querySelector("s")).toHaveTextContent("イージー 8km");
    expect(screen.getByText("やらなかった")).toBeInTheDocument();
  });

  it("states what a run ahead asks for, strides and purpose included", () => {
    renderCell({
      day: day({
        prescriptions: [
          row({
            session_type: "long",
            purpose: "long_goal_pace",
            target_km: null,
            target_minutes: 35,
            strides: { reps: 4 },
          }),
        ],
      }),
    });

    expect(screen.getByText("MPロング")).toBeInTheDocument();
    expect(screen.getByText("35分 ＋流し4本")).toBeInTheDocument();
    expect(screen.getByText("≤145bpm")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("test_race_day_text_stays_light_on_ink", () => {
    const cell = renderCell({
      day: day({
        prescriptions: [
          row({ session_type: "race", target_km: 10 }),
          row({ prescription_id: 2, session_type: "strength", target_km: null }),
        ],
        activities: [
          run({ activity_id: 1, total_distance_km: 2 }),
          run({ activity_id: 2, total_distance_km: 10 }),
        ],
      }),
    });

    expect(cell).toHaveClass("bg-ink");
    // The warm-up and the strength row sit on the same ink ground.
    expect(cell.outerHTML).not.toMatch(/text-ink\b/);
  });

  it("stops outlining a long run once its day has passed", () => {
    const cell = renderCell({
      day: day({ prescriptions: [row({ session_type: "long" })] }),
      todayIso: "2026-09-16",
    });

    expect(cell.className).not.toContain("shadow");
    expect(cell).toHaveTextContent("記録なし");
  });

  it("keeps both runs of a day reachable", () => {
    renderCell({
      day: day({
        activities: [run(), run({ activity_id: 2, total_distance_km: 3 })],
      }),
    });

    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).not.toHaveClass("after:inset-0");
    }
  });

  it("marks today and dates a neighbouring month in full", () => {
    const cell = renderCell({ day: day(), todayIso: "2026-09-15" });
    expect(cell).toHaveTextContent("15 今日");

    renderCellOutside();
  });
});

function renderCellOutside(): void {
  const { container } = render(
    <MemoryRouter>
      <DayCell
        day={day({ date: "2026-10-02", in_month: false })}
        todayIso="2026-09-15"
      />
    </MemoryRouter>,
  );
  expect(container).toHaveTextContent("10/2");
}
