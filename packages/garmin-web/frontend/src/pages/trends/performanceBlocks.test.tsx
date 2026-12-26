import type { ReactElement } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  CURRENT_BAR_COLOR,
  INK_COLOR,
  METRIC_COLORS,
  PAST_BAR_COLOR,
  THRESHOLD_LINE,
} from "../../components/chartTheme";
import type { FormTrendPoint } from "../../api/trends";
import type { DurabilityActivity, WeightEconomyCoupling } from "../../types";
import DurabilityBlock from "./DurabilityBlock";
import EasyPaceBlock from "./EasyPaceBlock";
import FitnessBlock from "./FitnessBlock";
import FormBlock from "./FormBlock";
import HeatEffectChart from "./HeatEffectChart";
import IntensityBlock from "./IntensityBlock";
import LactateThresholdTable from "./LactateThresholdTable";
import VolumeBlock from "./VolumeBlock";

// EChart is replaced by a collector: what matters here is the option each
// block hands to the renderer, not the canvas.
const captured = vi.hoisted(() => ({ options: [] as ChartOption[] }));

vi.mock("../../components/EChart", () => ({
  default: (props: { option: unknown }) => {
    captured.options.push(props.option as ChartOption);
    return null;
  },
}));

interface Datum {
  value: [number, number] | number;
  symbolSize?: number;
  symbol?: string;
  itemStyle?: { color?: string; borderColor?: string; opacity?: number };
  label?: unknown;
}
interface ChartOption {
  xAxis?: { type?: string; min?: number };
  yAxis?: { min?: number; max?: number; inverse?: boolean };
  series: {
    name?: string;
    type?: string;
    data: Datum[];
    itemStyle?: { color?: string };
    markArea?: { data: { yAxis: number }[][] };
    markLine?: { data: { yAxis: number }[] };
  }[];
}

/** Render a block and return the options it fed to EChart, in render order. */
function optionsOf(ui: ReactElement): ChartOption[] {
  captured.options.length = 0;
  render(ui);
  return [...captured.options];
}

const WINDOW = { from: "2026-01-01", to: "2026-07-01" };

const longRun = (
  activity_date: string,
  distance_km: number,
  decoupling_pct: number,
  avg_hr: number | null = 145,
): DurabilityActivity => ({
  activity_id: Number(activity_date.replaceAll("-", "")),
  activity_date,
  distance_km,
  decoupling_pct,
  avg_hr,
  pace_fade_pct: 1,
  gct_fade_pct: null,
  vo_fade_pct: null,
  vr_fade_pct: null,
});

describe("FitnessBlock", () => {
  it("draws the best efforts as steps and marks the runs that raised them", () => {
    const [option] = optionsOf(
      <FitnessBlock
        data={{
          objective_curve: [
            { date: "2026-04-01", vdot: 34, source_distance_km: 5 },
            { date: "2026-06-10", vdot: 36, source_distance_km: 10 },
          ],
          garmin_vo2max: [{ date: "2026-06-10", value: 48 }],
          optimism_gap: null,
        }}
        window={WINDOW}
      />,
    );
    expect(option.xAxis?.type).toBe("time");
    const vdot = option.series.find((s) => s.name === "実走からのVDOT");
    // Level, up, level: no stroke runs at a slant from one value to the next.
    expect(vdot?.data.map((d) => (d.value as number[])[1])).toEqual([
      34, 34, null, 34, 36, null, 36, 36, null,
    ]);
    expect(option.series[2].data).toHaveLength(1);
    expect(screen.getByText(/6\/10 の10km区間で/)).toHaveTextContent(
      "6/10 の10km区間で 36.0 に上がりました。Garmin の VO2max は 48 で、実走より高めに出ています。",
    );
  });

  const REST_NOTE = /線の切れ目は/;
  const fitness = (first: string, second: string) =>
    optionsOf(
      <FitnessBlock
        data={{
          objective_curve: [
            { date: first, vdot: 34, source_distance_km: 5 },
            { date: second, vdot: 36, source_distance_km: 10 },
          ],
          garmin_vo2max: [
            { date: first, value: 47 },
            { date: second, value: 48 },
          ],
          optimism_gap: null,
        }}
        window={WINDOW}
      />,
    )[0];
  const pairs = (option: ChartOption, name: string) =>
    option.series
      .find((s) => s.name === name)!
      .data.map((d) => d.value as [number, number]);

  it("test_fitness_line_breaks_over_a_long_rest", () => {
    // 129 days without a run: the best effort behind the value has expired.
    const option = fitness("2026-02-01", "2026-06-10");
    const vdot = pairs(option, "実走からのVDOT");
    expect(vdot.map(([, value]) => value)).toEqual([34, 34, null, 36, 36, null]);
    expect(vdot[1][0]).toBe(new Date("2026-05-02T00:00:00").getTime());
    expect(pairs(option, "Garmin VO2max").map(([, value]) => value)).toEqual([
      47,
      null,
      48,
    ]);
    expect(screen.getByText(REST_NOTE)).toBeInTheDocument();
    // Alone on its side of the break, a reading has no line to show it.
    const garmin = option.series.find((s) => s.name === "Garmin VO2max")!;
    expect(garmin.data.map((d) => d.symbol)).toEqual([
      "circle",
      undefined,
      "circle",
    ]);
  });

  it("shows the value of a first run back on the last day", () => {
    const option = fitness("2026-02-01", "2026-07-01");
    const vdot = option.series.find((s) => s.name === "実走からのVDOT")!;
    expect(vdot.data[3]).toMatchObject({
      value: [new Date("2026-07-01T00:00:00").getTime(), 36],
      symbol: "circle",
    });
  });

  it("explains no break when only the watch stopped estimating", () => {
    optionsOf(
      <FitnessBlock
        data={{
          objective_curve: ["2026-01-10", "2026-03-20", "2026-06-10"].map(
            (date) => ({ date, vdot: 34, source_distance_km: 5 }),
          ),
          garmin_vo2max: [
            { date: "2026-01-10", value: 47 },
            { date: "2026-01-20", value: 47 },
          ],
          optimism_gap: null,
        }}
        window={WINDOW}
      />,
    );
    expect(screen.queryByText(REST_NOTE)).toBeNull();
  });

  it("test_fitness_line_holds_over_a_short_rest", () => {
    const option = fitness("2026-04-01", "2026-06-10");
    expect(pairs(option, "Garmin VO2max").map(([, value]) => value)).toEqual([
      47, 48,
    ]);
    expect(screen.queryByText(REST_NOTE)).toBeNull();
  });
});

describe("EasyPaceBlock", () => {
  const runs = ["2026-06-02", "2026-06-12", "2026-06-22"].map((date, i) => ({
    date,
    pace_at_hr140: 420 + i * 10,
  }));
  const block = (weightEconomy: WeightEconomyCoupling | null) => (
    <EasyPaceBlock
      data={runs}
      window={WINDOW}
      weightEconomy={weightEconomy}
      heatDays={366}
    />
  );

  it("plots every run and the month's median, faster side up", () => {
    const [option] = optionsOf(block(null));
    expect(option.yAxis?.inverse).toBe(true);
    expect(option.series[0].data).toHaveLength(3);
    expect(option.series[1].data.map((d) => (d as unknown as number[])[1])).toEqual(
      [430, 430, null],
    );
    expect(screen.getByText("7:10")).toBeInTheDocument();
    expect(screen.queryByText(/体重/)).toBeNull();
  });

  it("claims a link with weight only when the model finds one", () => {
    const economy = (p_value: number): WeightEconomyCoupling => ({
      weeks: 52,
      n_matched: 20,
      weight_spread_kg: 3,
      model: {
        n: 20,
        r_squared: 0.3,
        weight: { coef: -0.0004, p_value, vif: 1.2 },
        days: { coef: 0, p_value: 0.5, vif: 1.2 },
        fitness: null,
        delta_ef_per_5kg_loss: 0.002,
        collinearity_flag: false,
        note: "",
      },
      series: [],
      note: "",
    });
    const { unmount } = render(block(economy(0.4)));
    expect(screen.getByText(/はっきりしません/)).toBeInTheDocument();
    unmount();
    render(block(economy(0.01)));
    expect(screen.getByText(/体重が軽い時期ほど/)).toBeInTheDocument();
  });
});

describe("HeatEffectChart", () => {
  const data = (beta_heat: number) => ({
    status: "ok" as const,
    coefficients: { beta_heat, ref_temp_c: 15, n: 12 },
    neutral_hr_slope: 0,
    points: [
      {
        date: "2026-06-20",
        temp_c: 28,
        raw_hr: 150,
        heat_cost: 13 * beta_heat,
        neutral_hr: 146,
      },
    ],
  });

  it("charts the beats the heat added, and nothing when it added none", () => {
    expect(
      optionsOf(<HeatEffectChart data={data(0.3)} window={WINDOW} />),
    ).toHaveLength(1);
    expect(screen.getByText("0.30bpm")).toBeInTheDocument();
    expect(
      optionsOf(<HeatEffectChart data={data(-0.1)} window={WINDOW} />),
    ).toHaveLength(0);
    expect(screen.getByText(/関係は見られません/)).toBeInTheDocument();
  });

  it("says the runs are too few when the model was not fitted", () => {
    expect(
      optionsOf(
        <HeatEffectChart
          data={{ status: "insufficient_data" }}
          window={WINDOW}
        />,
      ),
    ).toHaveLength(0);
    expect(screen.getByText(/ランの記録が足りません/)).toBeInTheDocument();
  });
});

describe("VolumeBlock", () => {
  it("sets the week still being run apart", () => {
    const [option] = optionsOf(
      <VolumeBlock
        data={[40, 20, 30, 50, 12].map((distance_km, i) => ({
          bucket: ["2026-06-01", "2026-06-08", "2026-06-15", "2026-06-22", "2026-06-29"][i],
          distance_km,
          duration_seconds: 3600,
          run_count: 1,
        }))}
        window={WINDOW}
        period="half"
      />,
    );
    const colors = option.series[0].data.map((d) => d.itemStyle?.color);
    expect(colors.slice(-2)).toEqual([PAST_BAR_COLOR, CURRENT_BAR_COLOR]);
    expect(screen.getByText(/終わった4週の平均/)).toHaveTextContent(
      "終わった4週の平均は 35.0km です。今週は途中で 12.0km です。",
    );
  });
});

describe("IntensityBlock", () => {
  it("stacks the easy hours under the hard ones", () => {
    const [option] = optionsOf(
      <IntensityBlock
        data={[{ month: "2026-06", zone_seconds: [3600, 7200, 3600, 0, 0] }]}
        window={WINDOW}
        period="half"
      />,
    );
    const june = option.series.map((s) => s.data[4].value);
    expect(june).toEqual([3, 1]);
    expect(screen.getByText(/低い強度（Z2以下）でした/)).toHaveTextContent(
      "6月は走った時間の 75% が低い強度（Z2以下）でした。",
    );
  });

  const intensity = (month: string) =>
    optionsOf(
      <IntensityBlock
        data={[
          { month: "2026-05", zone_seconds: [0, 3600, 3600, 0, 0] },
          { month, zone_seconds: [0, 3600, 3600, 0, 0] },
        ]}
        window={WINDOW}
        period="half"
      />,
    )[0];

  it("test_intensity_labels_carry_percent", () => {
    // A bare 50 above a bar on an axis of hours reads as 50 hours (#1874).
    const top = intensity("2026-06").series.at(-1) as unknown as {
      label: { formatter: (p: { dataIndex: number }) => string };
    };
    expect(top.label.formatter({ dataIndex: 3 })).toBe("50%");
    expect(top.label.formatter({ dataIndex: 0 })).toBe("");
  });

  it("test_running_month_is_told_as_so_far", () => {
    intensity("2026-07");
    expect(screen.getByText(/低い強度（Z2以下）です/)).toHaveTextContent(
      "7月はここまで、走った時間の 50% が低い強度（Z2以下）です。5月は 50% でした。",
    );
  });

  it("test_finished_month_is_told_as_past", () => {
    intensity("2026-06");
    expect(screen.queryByText(/ここまで/)).not.toBeInTheDocument();
  });

  it("test_running_year_is_told_as_so_far", () => {
    optionsOf(
      <IntensityBlock
        data={[
          { month: "2025-05", zone_seconds: [0, 3600, 3600, 0, 0] },
          { month: "2026-06", zone_seconds: [0, 3600, 3600, 0, 0] },
        ]}
        window={{ ...WINDOW, from: "2025-01-01" }}
        period="all"
      />,
    );
    expect(screen.getByText(/低い強度（Z2以下）です/)).toHaveTextContent(
      "2026年はここまで、走った時間の 50% が低い強度（Z2以下）です。2025年は 50% でした。",
    );
  });

  it("test_running_month_is_faint", () => {
    // The window ends on 7/1, so July is the month still being run.
    const option = intensity("2026-07");
    for (const { data } of option.series) {
      const faint = data.map((d) => (d.itemStyle?.opacity ?? 1) < 1);
      expect(faint).toEqual([false, false, false, false, false, true]);
    }
    expect(screen.getByText("薄い棒は今月（途中）")).toBeInTheDocument();
  });

  it("names no faint bar while the month has no run", () => {
    intensity("2026-06");
    expect(screen.queryByText(/薄い棒は/)).toBeNull();
  });
});

describe("DurabilityBlock", () => {
  it("test_durability_marks", () => {
    const [option] = optionsOf(
      <DurabilityBlock
        runs={[
          longRun("2025-12-01", 30, 9),
          longRun("2026-03-01", 16, 2),
          longRun("2026-04-01", 36, 8),
          longRun("2026-05-01", 25, 15, 105),
        ]}
        window={WINDOW}
      />,
    );
    const [held, faded, reference] = option.series[0].data;
    // The run before the window is not drawn.
    expect(option.series[0].data).toHaveLength(3);
    expect(held.itemStyle?.color).toBe(INK_COLOR);
    expect(faded.itemStyle?.color).toBe(THRESHOLD_LINE.warn);
    expect(reference.itemStyle).toMatchObject({
      color: "transparent",
      borderColor: THRESHOLD_LINE.warn,
    });
    // Area follows distance: 36 km is 1.5 times as wide as 16 km.
    expect(faded.symbolSize! / held.symbolSize!).toBeCloseTo(1.5);
    expect(faded.label).toBeDefined();
    expect(option.yAxis?.inverse).toBe(true);
    expect(option.series[0].markLine?.data).toEqual([{ yAxis: 5 }]);
    // A reference run is neither judged nor counted.
    expect(screen.getByText(/直近の長いラン/)).toHaveTextContent(
      "参考値です）。参考を除く 2本のうち、5%を超えたのは 1本です。",
    );
  });
});

describe("FormBlock", () => {
  it("test_form_panels_split_by_sensor", () => {
    const point = (
      date: string,
      gct_delta: number,
      dynamics_source: FormTrendPoint["dynamics_source"],
    ): FormTrendPoint => ({
      date,
      overall_score: 4,
      gct_delta,
      vo_delta: 0.1,
      vr_delta: 0.5,
      dynamics_source,
    });
    const wrist = Array.from({ length: 11 }, (_, i) =>
      point(`2026-02-${String(i + 10)}`, i - 5, "wrist"),
    );
    const options = optionsOf(
      <FormBlock
        data={[
          ...wrist,
          point("2026-05-01", 30, null),
          point("2026-06-01", -9, "pod"),
        ]}
        window={WINDOW}
      />,
    );
    expect(options).toHaveLength(3);
    const [dots, rings] = options[0].series;
    expect(dots.data).toHaveLength(11);
    expect(rings.data).toHaveLength(1);
    expect(rings.itemStyle).toMatchObject({
      color: "transparent",
      borderColor: METRIC_COLORS.ground_contact_time,
    });
    // The usual range is the wrist's own, untouched by the pod's reading, and
    // the pod's reading is still on the axis.
    expect(dots.markArea?.data[0].map((p) => p.yAxis)).toEqual([-4, 4]);
    expect(options[0].yAxis?.min).toBeLessThanOrEqual(-9);
  });
});

describe("LactateThresholdTable", () => {
  it("lists each estimate once, newest first", () => {
    const a = { date: "2026-05-01", heart_rate: 164, speed_mps: 3 };
    const b = { date: "2026-05-01", heart_rate: 170, speed_mps: 3 };
    const c = { date: "2026-06-01", heart_rate: 168, speed_mps: 4 };
    render(<LactateThresholdTable data={[a, b, a, b, c, c]} />);
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows.map((r) => r.children[1].textContent)).toEqual([
      "168",
      "170",
      "164",
    ]);
    expect(rows[0]).toHaveTextContent("4:10/km");
  });
});
