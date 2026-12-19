import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { row, run, week } from "../../test/planBuilders";
import WeekList from "./WeekList";

describe("WeekList", () => {
  it("test_week_list_shows_seven_days_with_rest_reasons", () => {
    render(
      <MemoryRouter>
        <WeekList
          week={week("2026-09-14", {
            "2026-09-14": {
              prescriptions: [
                row({ session_type: "rest", rationale: "前日の疲れを抜く。" }),
              ],
            },
            "2026-09-15": {
              prescriptions: [row({ status: "done" })],
              activities: [run()],
            },
            "2026-09-16": { prescriptions: [row()] },
          })}
          weekStartDay={0}
          todayIso="2026-09-16"
        />
      </MemoryRouter>,
    );

    const lines = screen.getAllByRole("listitem");
    expect(lines).toHaveLength(7);
    expect(lines[0]).toHaveTextContent("14 月休養前日の疲れを抜く。");
    expect(lines[1]).toHaveTextContent("15 火イージー6:19/km 141bpm8.2km");
    expect(lines[2]).toHaveTextContent("16 水イージー今日145bpm以下8km");
    expect(lines[6]).toHaveTextContent("20 日予定なし");

    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "/activities/9000000103",
    );
    expect(screen.getByRole("heading")).toHaveTextContent("今週 9/14〜9/20");
  });
});
