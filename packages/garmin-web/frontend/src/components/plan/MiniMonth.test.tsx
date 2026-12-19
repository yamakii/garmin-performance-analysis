import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { run, week } from "../../test/planBuilders";
import { makeMonthPlan } from "../../test/planFixture";
import MiniMonth from "./MiniMonth";

describe("MiniMonth", () => {
  it("totals a day with two runs and opens the longer one", () => {
    const plan = {
      ...makeMonthPlan(),
      weeks: [
        week(
          "2026-09-14",
          {
            "2026-09-15": {
              activities: [
                run({ activity_id: 1, total_distance_km: 2 }),
                run({ activity_id: 2, total_distance_km: 10.4 }),
              ],
            },
          },
          { ladder_step: { target_km: 24 } },
        ),
      ],
    };
    render(
      <MemoryRouter>
        <MiniMonth plan={plan} todayIso="2026-09-16" />
      </MemoryRouter>,
    );

    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "/activities/2");
    expect(link).toHaveTextContent("1512");
    expect(link).toHaveClass("min-h-11");
    // The long run still ahead is bracketed.
    expect(screen.getByText("(24)")).toBeInTheDocument();
  });
});
