import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { row, run, week } from "../../test/planBuilders";
import type { PlanWeek } from "../../types";
import WeekStrip from "./WeekStrip";

function show(shown: PlanWeek, todayIso = "2026-09-16", weekStartDay = 0) {
  return render(
    <MemoryRouter>
      <WeekStrip week={shown} weekStartDay={weekStartDay} todayIso={todayIso} />
    </MemoryRouter>,
  );
}

const WEEK = week("2026-09-14", {
  "2026-09-14": {
    prescriptions: [
      row({ session_type: "rest", rationale: "前日の疲れを抜く。" }),
    ],
  },
  "2026-09-15": {
    prescriptions: [row({ session_type: "tempo", status: "replaced" })],
    activities: [run()],
  },
  "2026-09-16": { prescriptions: [row()] },
});

describe("WeekStrip", () => {
  it("test_week_strip_lists_seven_days_for_phones", () => {
    show(WEEK);

    const list = screen.getByRole("list");
    expect(list.closest(".md\\:hidden")).not.toBeNull();
    const lines = within(list).getAllByRole("listitem");
    expect(lines).toHaveLength(7);
    expect(lines[0]).toHaveTextContent("14 月休養前日の疲れを抜く。");
    expect(lines[2]).toHaveTextContent("16 水イージー今日145bpm以下8km");
    expect(within(list).getByRole("link")).toHaveAttribute(
      "href",
      "/activities/9000000103",
    );
    // Home states 今週 itself, so the list must not say it again.
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  });

  it("test_week_strip_lays_out_seven_cells_for_wide_screens", () => {
    show(WEEK, "2026-09-16", 0);

    const table = screen.getByRole("table", { name: "今週" });
    expect(table).toHaveClass("hidden", "md:block");
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual(["月", "火", "水", "木", "金", "土", "日"]);
    const cells = within(table).getAllByRole("cell");
    expect(cells).toHaveLength(7);
    expect(cells[2]).toHaveTextContent("16 今日イージー8km≤145bpm");
    expect(within(cells[1]).getByRole("link")).toHaveAttribute(
      "href",
      "/activities/9000000103",
    );
    // A tablet holds the seven columns, so nothing scrolls sideways.
    expect(table.closest(".overflow-x-auto")).toBeNull();
  });

  it("test_week_strip_does_not_mute_the_next_month", () => {
    show(
      week("2026-09-28", {
        "2026-10-01": {
          in_month: false,
          prescriptions: [row({ session_type: "long" })],
          activities: [run()],
        },
      }),
      "2026-10-02",
    );

    const cell = within(screen.getByRole("table")).getAllByRole("cell")[3];
    expect(cell).toHaveClass("bg-accent-tint");
    expect(within(cell).getByText("ロング")).toHaveClass("text-accent");
  });

  it("test_week_strip_rest_and_replaced_are_not_warnings", () => {
    const { container } = show(WEEK);

    expect(container.innerHTML).not.toMatch(/warn/);
    expect(container).toHaveTextContent("予定: テンポ 8km");
  });
});
