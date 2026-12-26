import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import BodyCompositionChart from "./BodyCompositionChart";
import RecoveryPanel from "./RecoveryPanel";
import TrainingLoadBlock from "./TrainingLoadBlock";
import {
  CURRENT_BAR_COLOR,
  INK_COLOR,
  PAST_BAR_COLOR,
  READING_DOT_COLOR,
  THRESHOLD_LINE,
} from "../../components/chartTheme";
import type {
  AcwrTrend,
  BodyCompositionTrend,
  RecoveryTrend,
  WellnessBaselineDeviation,
} from "../../types";

// EChart is replaced by a collector: these are option-semantics tests, so what
// matters is the option each block hands to the renderer, not the canvas.
const captured = vi.hoisted(() => ({ options: [] as ChartOption[] }));

vi.mock("../../components/EChart", () => ({
  default: (props: { option: unknown }) => {
    captured.options.push(props.option as ChartOption);
    return null;
  },
}));

type ColorStyle = { color?: string };
type MarkPoint = {
  yAxis?: number;
  itemStyle?: ColorStyle;
  lineStyle?: ColorStyle;
};
type Series = {
  name?: string;
  type?: string;
  itemStyle?: ColorStyle & { borderRadius?: number | number[] };
  lineStyle?: ColorStyle;
  markArea?: { data?: MarkPoint[][] };
  markLine?: { data?: MarkPoint[]; lineStyle?: ColorStyle };
};
type Axis = { name?: string; nameTextStyle?: ColorStyle };
type Grid = { left?: number; right?: number; top?: number; bottom?: number };
type ChartOption = {
  grid?: Grid;
  tooltip?: { formatter?: unknown };
  legend?: unknown;
  yAxis?: Axis | Axis[];
  series?: Series[];
};

/** Render a block and return the options it fed to EChart, in render order. */
function optionsOf(ui: ReactElement): ChartOption[] {
  captured.options.length = 0;
  render(ui);
  return [...captured.options];
}

const LOAD: AcwrTrend = {
  current: {
    end_date: "2026-07-01",
    acute_load_7d: 26.4,
    chronic_load_28d_weekly: 25.9,
    acwr: 1.02,
    status: "optimal",
    load_metric: "distance_km",
  },
  trend: {
    weeks: [
      { week_start: "2026-06-22", load_km: 26.4, acwr: 0.99, status: "optimal" },
      { week_start: "2026-06-29", load_km: 30.1, acwr: 1.12, status: "optimal" },
    ],
    load_metric: "distance_km",
  },
};

const RECOVERY: RecoveryTrend = {
  weeks: 8,
  rhr: { median_7d: 45, median_30d: 46, rhr_trend: "stable" },
  hrv: {
    latest_ms: 51,
    status: "balanced",
    hrv_below_baseline_days: 0,
    under_recovery: false,
  },
  series: [
    { date: "2026-06-30", resting_hr: 45, hrv_overnight_ms: 47 },
    { date: "2026-07-01", resting_hr: 46, hrv_overnight_ms: 51 },
  ],
};

const BASELINE: WellnessBaselineDeviation = {
  date: "2026-07-01",
  hrv: {
    metric: "hrv",
    mean: 50,
    std: 6,
    today: 51,
    z: 0.17,
    flag: "within",
    adverse: false,
    n: 30,
  },
  rhr: {
    metric: "rhr",
    mean: 45,
    std: 2,
    today: 46,
    z: 0.5,
    flag: "within",
    adverse: false,
    n: 30,
  },
  readiness: {
    metric: "readiness",
    mean: 70,
    std: 8,
    today: 72,
    z: 0.25,
    flag: "within",
    adverse: false,
    n: 30,
  },
  overall_flag: false,
};

const BODY: BodyCompositionTrend = {
  weeks: 12,
  series: [
    { date: "2026-06-01", weight_kg: 78.2, fat_mass: 14.1, lean_mass: 64.1 },
  ],
  change: {
    delta_weight: -1.2,
    delta_fat: -1,
    delta_lean: -0.2,
    lean_loss_ratio: 0.17,
    muscle_loss_warning: false,
  },
  lean_pwr: null,
};

describe("TrainingLoadBlock", () => {
  it("test_training_load_two_panels", () => {
    const [option] = optionsOf(
      <TrainingLoadBlock data={LOAD} today="2026-07-05" />,
    );
    const [load, acwr] = (option.series ?? []) as (Series & {
      yAxisIndex?: number;
      data?: { value: number; itemStyle?: ColorStyle }[];
    })[];

    // Distance and ratio no longer share a plot: each has its own grid.
    expect(option.grid).toHaveLength(2);
    expect([load.yAxisIndex, acwr.yAxisIndex]).toEqual([0, 1]);
    // 7/5 is the Sunday of the last week: it is still being run.
    expect(load.data?.map((d) => d.itemStyle?.color)).toEqual([
      PAST_BAR_COLOR,
      CURRENT_BAR_COLOR,
    ]);

    const band = acwr.markArea?.data?.[0];
    expect(band?.map((point) => point.yAxis)).toEqual([0.8, 1.3]);
    // One line only: the shaded band already states the lower bound, so 1.5 —
    // the edge worth a colour — is the single threshold drawn (#1120).
    expect(acwr.markLine?.data).toHaveLength(1);
    expect(acwr.markLine?.data?.[0].yAxis).toBe(1.5);
    expect(acwr.markLine?.data?.[0].lineStyle?.color).toBe(THRESHOLD_LINE.bad);
  });

  it("test_training_load_marks_high_risk_weeks", () => {
    const weeks = LOAD.trend.weeks.map((week, index) => ({
      ...week,
      // 1.503 is high risk and served as 1.5; 1.5 itself is not.
      acwr: 1.5,
      status: index === 0 ? ("high_risk" as const) : ("caution" as const),
    }));
    const [option] = optionsOf(
      <TrainingLoadBlock
        data={{
          current: { ...LOAD.current, end_date: "2026-07-04" },
          trend: { ...LOAD.trend, weeks },
        }}
        today="2026-07-07"
      />,
    );
    const [load, acwr] = (option.series ?? []) as {
      data?: { itemStyle?: ColorStyle }[];
    }[];
    expect(acwr.data?.map((d) => d.itemStyle?.color)).toEqual([
      THRESHOLD_LINE.bad,
      undefined,
    ]);
    // The last run was on Saturday and the next week has begun: that week is
    // over although the trend ends before its Sunday.
    expect(load.data?.[1].itemStyle?.color).toBe(PAST_BAR_COLOR);
  });

  it("test_acwr_warning_text_stays_off_the_line", () => {
    const [option] = optionsOf(<TrainingLoadBlock data={LOAD} />);
    const line = option.series?.[1].markLine?.data?.[0] as unknown as {
      label: { show: boolean };
    };
    // On the plot the words sat where a high week's dot and value go (#1876).
    expect(line.label.show).toBe(false);
    expect((option.yAxis as Axis[])[1].name).toContain("1.5から高リスク");
  });

  it.each([
    [1.49, "bottom"],
    [1.5, "top"],
    [1.56, "top"],
  ])(
    "test_last_ratio_label_clears_the_warning_line (%s -> %s)",
    (acwr, position) => {
      const weeks = LOAD.trend.weeks.map((week) => ({ ...week, acwr }));
      const [option] = optionsOf(
        <TrainingLoadBlock
          data={{ ...LOAD, trend: { ...LOAD.trend, weeks } }}
        />,
      );
      const { data } = option.series?.[1] as unknown as {
        data: { label?: { position: string } }[];
      };
      expect(data.map((d) => d.label?.position)).toEqual([undefined, position]);
    },
  );
});

describe("RecoveryPanel", () => {
  type Dot = { value: [number, number]; itemStyle: { color: string } };
  const dotsOf = (option: ChartOption) =>
    (option.series?.[1] as unknown as { data: Dot[] }).data;

  it("test_recovery_panels_dots_mean_and_band", () => {
    const options = optionsOf(
      <RecoveryPanel
        data={{
          ...RECOVERY,
          series: [
            { date: "2026-06-29", resting_hr: 50, hrv_overnight_ms: 60 },
            { date: "2026-07-01", resting_hr: 45, hrv_overnight_ms: 40 },
          ],
        }}
        baseline={{
          ...BASELINE,
          rhr: { ...BASELINE.rhr, today: 45, z: 0 },
          hrv: {
            ...BASELINE.hrv,
            today: 40,
            z: -1.67,
            flag: "low",
            adverse: true,
          },
        }}
      />,
    );

    // RHR (low = good) and HRV (high = good) do not share a dual axis.
    expect(options).toHaveLength(2);
    for (const option of options) {
      expect(Array.isArray(option.yAxis)).toBe(false);
      expect((option as { xAxis?: { type?: string } }).xAxis?.type).toBe("time");
      expect(option.series?.map((s) => s.type)).toEqual(["line", "scatter"]);
      expect(option.series?.[0].lineStyle?.color).toBe(INK_COLOR);
    }

    // Each panel is read against its own personal band (mean ± σ):
    // RHR 45 ± 2 and HRV 50 ± 6.
    const bands = options.map((o) =>
      o.series?.[0].markArea?.data?.[0].map((point) => point.yAxis),
    );
    expect(bands).toEqual([
      [43, 47],
      [44, 56],
    ]);

    // Only the bad side is marked: a high RHR and a low HRV, not a high HRV.
    const [rhr, hrv] = options.map((o) =>
      dotsOf(o).map((dot) => dot.itemStyle.color),
    );
    expect(rhr).toEqual([THRESHOLD_LINE.warn, READING_DOT_COLOR]);
    expect(hrv).toEqual([READING_DOT_COLOR, THRESHOLD_LINE.warn]);
  });

  it("omits the band when no baseline is served", () => {
    for (const option of optionsOf(<RecoveryPanel data={RECOVERY} />)) {
      expect(option.series?.[0].markArea).toBeUndefined();
      expect(dotsOf(option).every((d) => d.itemStyle.color === READING_DOT_COLOR))
        .toBe(true);
    }
  });

  it("draws only the metric that was measured", () => {
    const options = optionsOf(
      <RecoveryPanel
        data={{
          ...RECOVERY,
          series: RECOVERY.series.map((p) => ({ ...p, hrv_overnight_ms: null })),
        }}
        baseline={BASELINE}
      />,
    );
    expect(options).toHaveLength(1);
  });
});

describe("tooltips", () => {
  it("test_tooltip_formatter_applied", () => {
    const charts: ReactElement[] = [
      <RecoveryPanel data={RECOVERY} />,
      <BodyCompositionChart data={BODY} />,
    ];

    for (const chart of charts) {
      const options = optionsOf(chart);
      expect(options.length).toBeGreaterThan(0);
      for (const option of options) {
        expect(typeof option.tooltip?.formatter).toBe("function");
      }
    }
  });
});
