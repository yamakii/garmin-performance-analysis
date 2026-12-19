import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { makeMonthPlan } from "../../test/planFixture";
import type { MonthPlan, TrainingBlock } from "../../types";
import MonthGrid from "./MonthGrid";

function renderGrid(
  plan: MonthPlan = makeMonthPlan(),
  today = new Date(2026, 8, 13),
) {
  return render(
    <MemoryRouter>
      <MonthGrid plan={plan} today={today} />
    </MemoryRouter>,
  );
}

/** The week's own column, found by its label. */
function weekHeader(name: string): HTMLElement {
  return screen
    .getByRole("link", { name })
    .closest('[role="rowheader"]') as HTMLElement;
}

describe("MonthGrid", () => {
  it("test_month_grid_weekday_header_order", () => {
    renderGrid();
    const labels = screen
      .getAllByRole("columnheader")
      .map((column) => column.textContent);
    // A Monday-start week puts the Sunday long run in the last column.
    expect(labels).toEqual(["週", "月", "火", "水", "木", "金", "土", "日"]);
    // Five week rows for September 2026 (08-31 .. 10-04).
    expect(screen.getAllByRole("rowheader")).toHaveLength(5);
  });

  it("reorders the header for a Sunday-start week", () => {
    renderGrid(makeMonthPlan("2026-09", 6));

    const columns = screen.getAllByRole("columnheader");
    expect(columns[1].textContent).toBe("日");
    expect(columns[7].textContent).toBe("土");
  });

  it("test_phase_heading_sits_above_the_week_it_starts", () => {
    const plan = makeMonthPlan();
    const taper: TrainingBlock = {
      ...plan.blocks[0],
      block_id: 3,
      phase: "taper",
      title: "本番前",
      start_date: "2026-09-21",
    };
    renderGrid({
      ...plan,
      blocks: [{ ...plan.blocks[0], end_date: "2026-09-20" }, taper],
    });

    const rows = screen.getAllByRole("row").map((row) => row.textContent ?? "");
    const at = (text: string) => rows.findIndex((row) => row.startsWith(text));
    // The block already running opens the grid, under the weekday header.
    expect(at("ビルド期")).toBe(1);
    expect(rows[1]).toContain("8/24〜9/20 · ポイント練 週2 · 体重 微減");
    expect(at("テーパー期")).toBe(at("9/21週") - 1);
    // Neither is repeated over the weeks it merely continues through.
    expect(rows.filter((row) => /^(ビルド|テーパー)期/.test(row))).toHaveLength(2);
  });

  it("states what the week came to and how many of its runs happened", () => {
    renderGrid();

    expect(weekHeader("9/7週")).toHaveTextContent("21.4kmラン 2/2本");
    expect(weekHeader("9/14週")).toHaveTextContent("ラン 2/4本");
    expect(weekHeader("9/21週")).toHaveTextContent("未処方");
  });

  it("links every week row to its review", () => {
    renderGrid();

    const reviewed = screen.getByRole("link", { name: "9/7週" });
    expect(reviewed).toHaveAttribute("href", "/weekly-reviews/2026-09-07");
    // The reviewed week is the one carrying the accent.
    expect(reviewed).toHaveClass("text-accent");
    expect(screen.getByRole("link", { name: "9/14週" })).toHaveClass("text-ink");
  });

  it("shows the ladder target only on a long-run day still ahead", () => {
    renderGrid();

    // 9/27 is ahead and unprescribed; 9/6 (19km) is over.
    expect(screen.getByText("16km")).toBeInTheDocument();
    expect(screen.queryByText("19km")).toBeNull();
  });

  it("test_month_grid_rows_use_minmax_columns", () => {
    renderGrid();

    // Every week row is its own grid, so they only line up while their day
    // tracks are free to shrink (#1143).
    for (const header of screen.getAllByRole("rowheader")) {
      const row = header.parentElement as HTMLElement;
      expect(row.className).toContain("repeat(7,minmax(0,1fr))");
      expect(within(row).getAllByRole("cell")).toHaveLength(7);
    }
  });
});
