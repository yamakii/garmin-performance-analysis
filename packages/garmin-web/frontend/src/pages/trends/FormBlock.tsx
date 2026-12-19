import { useMemo } from "react";
import type { FormTrendPoint } from "../../api/trends";
import ChartHeader from "../../components/ChartHeader";
import ChartKey from "../../components/ChartKey";
import EChart from "../../components/EChart";
import {
  AXIS_STYLE,
  BASELINE_BAND_COLOR,
  METRIC_COLORS,
  READING_DOT_COLOR,
} from "../../components/chartTheme";
import { dayTime, shortDay } from "../../components/timeAxis";
import type { EChartsOption } from "../../lib/echarts";
import { formatDateLabel } from "../../utils/format";
import { formatSigned } from "../../utils/formatNumber";
import { robustAxisBounds } from "../../utils/robustBounds";
import { BlockEmpty, BlockLead, BlockNote } from "./blockShell";
import { datedChart } from "./performanceChart";
import {
  inWindow,
  quantile,
  roundScale,
  type DateWindow,
} from "./performanceSeries";

interface Metric {
  field: "gct_delta" | "vo_delta" | "vr_delta";
  name: string;
  unit: string;
}

const METRICS: Metric[] = [
  { field: "gct_delta", name: "接地時間", unit: "%" },
  { field: "vo_delta", name: "上下動", unit: "cm" },
  { field: "vr_delta", name: "上下動比", unit: "%" },
];

const WRIST_COLOR = READING_DOT_COLOR;
const POD_COLOR = METRIC_COLORS.ground_contact_time;

/** Month labels that fit one of three panels side by side. */
const PANEL_LABELS = 4;

/** Wrist runs the usual range needs. */
const BAND_MIN_RUNS = 10;

interface Reading {
  date: string;
  value: number;
  pod: boolean;
}

interface Panel {
  metric: Metric;
  option: EChartsOption;
  /** Runs so far out that the axis leaves them off. */
  clipped: number;
}

function panelOf(
  metric: Metric,
  data: FormTrendPoint[],
  window: DateWindow,
): Panel | null {
  const readings = data.flatMap((p): Reading[] => {
    const value = p[metric.field];
    return value != null
      ? [{ date: p.date, value, pod: p.dynamics_source === "pod" }]
      : [];
  });
  if (readings.length === 0) {
    return null;
  }
  const wrist = readings.filter((r) => !r.pod);
  const pod = readings.filter((r) => r.pod);
  const wristValues = wrist.map((r) => r.value);
  // Bounds per sensor: the pod's spread would count as outliers of the wrist's.
  const bounds = [wristValues, pod.map((r) => r.value)].flatMap((values) => {
    const b = robustAxisBounds(values);
    return b != null ? [b] : [];
  });
  const scale = roundScale(
    Math.min(0, ...bounds.map((b) => b.min)),
    Math.max(0, ...bounds.map((b) => b.max)),
  );
  const points = (rows: Reading[], sensor: string) =>
    rows.map((r) => ({
      value: [dayTime(r.date), r.value],
      tip: `${formatDateLabel(r.date)} ${sensor} ${formatSigned(r.value)}${metric.unit}`,
    }));
  return {
    metric,
    clipped: readings.filter((r) => r.value < scale.min || r.value > scale.max)
      .length,
    option: {
      ...datedChart(window, PANEL_LABELS),
      yAxis: {
        type: "value",
        ...scale,
        ...AXIS_STYLE,
        axisLabel: {
          ...AXIS_STYLE.axisLabel,
          formatter: (value: number) =>
            value === 0 ? "0" : formatSigned(value, scale.interval < 1 ? 1 : 0),
        },
      },
      series: [
        {
          name: "手首",
          type: "scatter",
          symbolSize: 5,
          itemStyle: { color: WRIST_COLOR, opacity: 1 },
          data: points(wrist, "手首"),
          ...(wrist.length >= BAND_MIN_RUNS && {
            markArea: {
              silent: true,
              itemStyle: { color: BASELINE_BAND_COLOR },
              data: [
                [
                  { yAxis: quantile(wristValues, 0.1) },
                  { yAxis: quantile(wristValues, 0.9) },
                ],
              ],
            },
          }),
        },
        {
          name: "ランニングポッド",
          type: "scatter",
          symbolSize: 6,
          itemStyle: {
            color: "transparent",
            borderColor: POD_COLOR,
            borderWidth: 1.5,
            opacity: 1,
          },
          data: points(pod, "ポッド"),
        },
      ],
    },
  };
}

/**
 * フォーム: how far each run was from what its pace usually gives, one panel
 * per measure.
 *
 * The wrist and the running pod read differently, and one line through both
 * turned the change of sensor into a change of form (#1771). They are two kinds
 * of mark, and the usual range is the wrist's alone.
 */
export default function FormBlock({
  data,
  window,
}: {
  data: FormTrendPoint[];
  window: DateWindow;
}) {
  // A run whose sensor is unknown fits neither kind of mark.
  const runs = useMemo(
    () => inWindow(data, window).filter((p) => p.dynamics_source != null),
    [data, window],
  );
  const panels = useMemo(
    () =>
      METRICS.flatMap((metric) => {
        const panel = panelOf(metric, runs, window);
        return panel != null ? [panel] : [];
      }),
    [runs, window],
  );
  if (panels.length === 0) {
    return <BlockEmpty message="この期間のフォームの記録がありません" />;
  }
  const latest = runs[runs.length - 1];
  const hasPod = runs.some((p) => p.dynamics_source === "pod");
  const hasWrist = runs.some((p) => p.dynamics_source === "wrist");
  const readings = METRICS.flatMap(({ field, name, unit }) => {
    const value = latest[field];
    return value != null ? [`${name} ${formatSigned(value)}${unit}`] : [];
  });
  const clipped = Math.max(...panels.map((p) => p.clipped));
  return (
    <div className="flex flex-col gap-3">
      <BlockLead>
        {readings.length > 0 &&
          `直近のラン（${shortDay(latest.date)}${
            latest.dynamics_source === "pod" ? "・ランニングポッド" : ""
          }）は、${readings.join("、")} でした。`}
        {hasPod &&
          hasWrist &&
          "手首とランニングポッドは測り方が違うので、分けて表示しています。"}
      </BlockLead>
      <ChartKey
        items={[
          ...(hasWrist
            ? ([
                { mark: "dot", color: WRIST_COLOR, label: "手首" },
                {
                  mark: "band",
                  color: BASELINE_BAND_COLOR,
                  label: "手首でのいつもの範囲",
                },
              ] as const)
            : []),
          ...(hasPod
            ? ([
                { mark: "ring", color: POD_COLOR, label: "ランニングポッド" },
              ] as const)
            : []),
        ]}
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-4 gap-y-4 md:grid-cols-3">
        {panels.map(({ metric, option }) => (
          <div key={metric.field} className="flex min-w-0 flex-col gap-1">
            <ChartHeader title={`${metric.name}（${metric.unit}）`} />
            <EChart
              option={option}
              ariaLabel={`${metric.name}のずれの推移グラフ`}
              height={160}
            />
          </div>
        ))}
      </div>
      <BlockNote>
        0 は、そのペースでのいつもの値です。
        {clipped > 0 && "大きく外れたランは、枠の外にあります。"}
      </BlockNote>
    </div>
  );
}
