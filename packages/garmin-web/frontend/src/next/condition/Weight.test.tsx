import { describe, expect, it } from "vitest";
import { render, screen } from "../../test/utils";
import Weight from "./Weight";

const point = (date: string, weight_kg: number, fat_mass: number) => ({
  date,
  weight_kg,
  fat_mass,
  lean_mass: weight_kg - fat_mass,
});

const START = [
  point("2026-01-01", 60, 13),
  point("2026-01-05", 61, 13),
  point("2026-01-14", 62, 13),
];

const data = (series: ReturnType<typeof point>[]) => ({
  weeks: 12,
  series,
  change: {
    delta_weight: -5,
    delta_fat: 0,
    delta_lean: -5,
    lean_loss_ratio: 1,
    muscle_loss_warning: true,
  },
  lean_pwr: null,
});

describe("Weight", () => {
  it("test_sentence_and_table_compare_the_same_two_week_means", () => {
    render(
      <Weight
        data={data([
          ...START,
          point("2026-02-20", 62, 12),
          point("2026-02-25", 64, 12),
          point("2026-03-01", 57, 12),
        ])}
      />,
    );
    // One light last day; the server's two-day warning must not show either.
    expect(
      screen.getByText(
        "はじめの2週間と直近の2週間の平均を比べると、体脂肪は1.0kg少なく、除脂肪は1.0kg多くなっています。体重はほぼ同じです。",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("row").map((row) => row.textContent),
    ).toEqual([
      "2週間の平均1/1〜1/142/16〜3/1",
      "体重61.0kg61.0kg",
      "体脂肪13.0kg12.0kg",
      "除脂肪48.0kg49.0kg",
    ]);
  });

  it("test_a_difference_smaller_than_the_scatter_is_about_the_same", () => {
    const later = (kg: number) => [
      point("2026-02-20", kg, 13),
      point("2026-02-25", kg, 13),
      point("2026-03-01", kg, 13),
    ];
    const { unmount } = render(
      <Weight data={data([...START, ...later(60.6)])} />,
    );
    expect(
      screen.getByText(/比べると、体重・体脂肪・除脂肪はほぼ同じです。$/),
    ).toBeInTheDocument();
    unmount();
    render(<Weight data={data([...START, ...later(60.5)])} />);
    expect(screen.getByText(/体重は0.5kg少なく/)).toBeInTheDocument();
  });

  it("test_too_few_weigh_ins_say_so_and_show_no_table", () => {
    render(<Weight data={data([...START, point("2026-03-01", 57, 12)])} />);
    expect(screen.getByText(/比べられません/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("test_goal_line_and_distance_are_shown", () => {
    const { container } = render(
      <Weight
        data={data([
          ...START,
          point("2026-02-20", 61, 13),
          point("2026-02-25", 61, 13),
          point("2026-03-01", 61, 13),
        ])}
        goal={{
          target_weight_kg: 58,
          target_date: "2026-09-01",
          weekly_change_kg: 0.25,
        }}
      />,
    );
    // From the mean of the last two weeks, not from the last weigh-in.
    expect(
      screen.getByText(
        /目標は58\.0kg（2026年9月1日まで）で、直近の2週間の平均からあと3\.0kgです。/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("目標 58.0")).toBeInTheDocument();
    expect(container.querySelectorAll(".nx-s-goal")).toHaveLength(1);
  });

  it("test_without_a_goal_nothing_is_added", () => {
    const { container } = render(<Weight data={data(START)} goal={null} />);
    expect(screen.queryByText(/目標/)).toBeNull();
    expect(container.querySelector(".nx-s-goal")).toBeNull();
  });
});
