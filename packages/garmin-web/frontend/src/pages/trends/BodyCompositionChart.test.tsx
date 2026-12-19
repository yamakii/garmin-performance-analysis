import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { dayTime } from "../../components/timeAxis";
import type { BodyCompositionTrend } from "../../types";
import BodyCompositionChart from "./BodyCompositionChart";

interface ChartOption {
  xAxis: { type: string };
  yAxis: { min: number; max: number };
  series: { name: string; data: [number, number][] }[];
}

const captured = vi.hoisted(() => ({ options: [] as unknown[] }));

vi.mock("../../components/EChart", () => ({
  default: (props: { option: unknown; ariaLabel: string }) => {
    captured.options.push(props.option);
    return <div role="img" aria-label={props.ariaLabel} />;
  },
}));

beforeEach(() => {
  captured.options.length = 0;
});

function trend(overrides: Partial<BodyCompositionTrend> = {}): BodyCompositionTrend {
  return {
    weeks: 12,
    series: [
      { date: "2026-03-01", weight_kg: 70.0, fat_mass: 14.0, lean_mass: 56.0 },
      { date: "2026-03-15", weight_kg: 68.847, fat_mass: 13.2, lean_mass: 55.6 },
    ],
    change: {
      delta_weight: -1.2,
      delta_fat: -0.8,
      delta_lean: -0.4,
      lean_loss_ratio: 0.33,
      muscle_loss_warning: false,
    },
    lean_pwr: null,
    ...overrides,
  };
}

describe("BodyCompositionChart", () => {
  it("test_body_composition_plots_kilograms_on_real_dates", () => {
    render(<BodyCompositionChart data={trend()} />);

    const options = captured.options as ChartOption[];
    expect(options.map((o) => o.series[0].name)).toEqual([
      "体重",
      "体脂肪",
      "除脂肪",
    ]);
    for (const option of options) {
      expect(option.xAxis.type).toBe("time");
      expect(option.yAxis.max - option.yAxis.min).toBe(4);
    }
    // The reading itself, not its change from the first one.
    expect(options[0].series[0].data).toEqual([
      [dayTime("2026-03-01"), 70.0],
      [dayTime("2026-03-15"), 68.847],
    ]);
    expect(screen.getByText("68.8kg（3/1から-1.2）")).toBeInTheDocument();
    expect(screen.getByText(/3\/1 から/)).toHaveTextContent(
      "3/1 から体重 -1.2kg、体脂肪 -0.8kg、除脂肪 -0.4kg です。",
    );
  });

  it("test_body_composition_weight_only", () => {
    const series = trend().series.map((p) => ({
      ...p,
      fat_mass: null,
      lean_mass: null,
    }));
    render(<BodyCompositionChart data={trend({ series })} />);

    expect(screen.getAllByRole("img")).toHaveLength(1);
    expect(screen.getByText(/3\/1 から/)).toHaveTextContent(
      "3/1 から体重 -1.2kg です。",
    );
  });

  it("test_body_composition_warns_of_lean_loss", () => {
    const { change } = trend();
    render(
      <BodyCompositionChart
        data={trend({ change: { ...change, muscle_loss_warning: true } })}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("除脂肪量の減少");
  });

  it("test_body_composition_empty", () => {
    render(<BodyCompositionChart data={trend({ series: [] })} />);
    expect(screen.getByText(/体組成の記録がない/)).toBeInTheDocument();
  });
});
