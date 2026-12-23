import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { TrainingBlockDetail } from "../../types";
import BlockLedger from "./BlockLedger";

const BLOCKS: TrainingBlockDetail[] = [
  {
    block_id: 166,
    sequence: 5,
    phase: "race",
    title: "戸田 全力ハーフ",
    start_date: "2026-11-30",
    end_date: "2026-12-20",
    weight_mode: "維持",
    quality_sessions_per_week: 1,
    purpose: "戸田を全力で走ってエンジンを判定する",
    long_run_ladder: [
      { week_start: "2026-12-07", target_km: 21.1, kind: "race" },
    ],
  },
  {
    block_id: 167,
    sequence: 6,
    phase: "build",
    title: "エンジン＋距離",
    start_date: "2026-12-21",
    end_date: "2027-01-24",
    weight_mode: "維持",
    quality_sessions_per_week: 3,
    purpose: "エンジンを鍛えながら日曜のロングで距離の時間を積む",
    long_run_ladder: [
      {
        week_start: "2026-12-21",
        target_km: 30,
        kind: "hold",
        hr_ceiling: 150,
      },
      {
        week_start: "2026-12-28",
        target_km: 25,
        kind: "hold",
        hr_ceiling: 158,
      },
      { week_start: "2027-01-04", target_minutes: 40, kind: "cutback" },
    ],
  },
  {
    block_id: 168,
    sequence: 7,
    phase: "taper",
    title: "さいたまテーパー＋本番",
    start_date: "2027-01-25",
    end_date: "2027-02-14",
    weight_mode: "維持",
    quality_sessions_per_week: 2,
    purpose: "3週テーパー",
    long_run_ladder: [],
  },
];

describe("BlockLedger", () => {
  it("lists every block in order with phase, title and range", () => {
    render(<BlockLedger blocks={BLOCKS} todayIso="2026-12-22" />);

    const items = screen.getAllByRole("listitem", { name: /期/ });
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent("ビルド期");
    expect(items[0]).toHaveTextContent("エンジン＋距離");
    expect(items[0]).toHaveTextContent("12/21〜1/24");
    expect(items[1]).toHaveTextContent("テーパー期");
    // The block that is over comes last, behind its fold.
    expect(items[2]).toHaveTextContent("レース期");
  });

  it("test_finished_blocks_fold_into_one_line", () => {
    render(<BlockLedger blocks={BLOCKS} todayIso="2026-12-22" />);

    // The plan opens on the block being run; what is over is one line (#1835).
    const folded = screen.getByText("終わった期間 1つ").closest("details");
    expect(folded).not.toHaveAttribute("open");
    expect(
      within(folded as HTMLElement).getAllByRole("listitem", { name: /期/ }),
    ).toHaveLength(1);
    const ahead = within(
      screen.getByRole("list", { name: "トレーニングブロック" }),
    ).getAllByRole("listitem", { name: /期/ });
    expect(ahead).toHaveLength(2);
    expect(ahead[0]).toHaveTextContent("ビルド期");
  });

  it("leaves out the fold while nothing is over", () => {
    render(<BlockLedger blocks={BLOCKS} todayIso="2026-12-01" />);
    expect(screen.queryByText(/終わった期間/)).not.toBeInTheDocument();
  });

  it("shows only the fold once every block is over", () => {
    render(<BlockLedger blocks={BLOCKS} todayIso="2027-03-01" />);
    expect(screen.getByText("終わった期間 3つ")).toBeInTheDocument();
    expect(
      screen.queryByRole("list", { name: "トレーニングブロック" }),
    ).not.toBeInTheDocument();
  });

  it("expands the block covering today with purpose and ladder", () => {
    render(<BlockLedger blocks={BLOCKS} todayIso="2026-12-22" />);

    const current = screen.getByRole("listitem", { name: /ビルド期/ });
    expect(current).toHaveAttribute("aria-current", "true");
    expect(current).toHaveTextContent("いまここ · 1/5週");
    expect(
      within(current).getByText(
        "エンジンを鍛えながら日曜のロングで距離の時間を積む",
      ),
    ).toBeInTheDocument();

    const ladder = within(current).getByRole("list", { name: "ロングの段" });
    const steps = within(ladder).getAllByRole("listitem");
    expect(steps).toHaveLength(3);
    expect(steps[0]).toHaveTextContent("12/21週");
    expect(steps[0]).toHaveTextContent("30km");
    expect(steps[0]).toHaveTextContent("HR150以下");
    expect(steps[0]).toHaveAttribute("aria-current", "date");
    expect(steps[2]).toHaveTextContent("40分");
    expect(steps[2]).toHaveTextContent("カットバック");

    // Only the current block opens up; the others keep to one line.
    expect(
      screen.queryByText("戸田を全力で走ってエンジンを判定する"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("3週テーパー")).not.toBeInTheDocument();
  });

  it("mutes the blocks that are over", () => {
    render(<BlockLedger blocks={BLOCKS} todayIso="2026-12-22" />);

    expect(screen.getByRole("listitem", { name: /レース期/ })).toHaveClass(
      "text-ink-muted",
    );
    expect(
      screen.getByRole("listitem", { name: /テーパー期/ }),
    ).not.toHaveClass("text-ink-muted");
  });

  it("renders nothing when no block is registered", () => {
    const { container } = render(
      <BlockLedger blocks={[]} todayIso="2026-12-22" />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
