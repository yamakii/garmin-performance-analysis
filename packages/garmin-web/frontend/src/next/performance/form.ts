import type { FormTrendPoint } from "../../api/trends";
import { quantile } from "../../pages/trends/performanceSeries";
import { robustAxisBounds } from "../../utils/robustBounds";
import { datedDay } from "./axis";

/** The three measures of how the runner moves, against the pace's usual. */

export interface FormMetric {
  field: "gct_delta" | "vo_delta" | "vr_delta";
  name: string;
  unit: string;
  digits: number;
  /** "短く" / "長く": how a value under and over the usual range reads. */
  words: { under: string; over: string };
}

export const FORM_METRICS: FormMetric[] = [
  {
    field: "gct_delta",
    name: "接地時間",
    unit: "%",
    digits: 1,
    words: { under: "短く", over: "長く" },
  },
  {
    field: "vo_delta",
    name: "上下動",
    unit: "cm",
    digits: 2,
    words: { under: "小さく", over: "大きく" },
  },
  {
    field: "vr_delta",
    name: "上下動比",
    unit: "%",
    digits: 1,
    words: { under: "低く", over: "高く" },
  },
];

export type Sensor = "wrist" | "pod";

export const SENSOR_NAMES: Record<Sensor, string> = {
  wrist: "手首",
  pod: "ランニングポッド",
};

/** Wrist runs the usual range needs. */
const BAND_MIN_RUNS = 10;

export function valuesOf(runs: FormTrendPoint[], { field }: FormMetric): number[] {
  return runs.flatMap((run) => run[field] ?? []);
}

/** Where most wrist runs lie; null with too few, and for the pod. */
export function usualBand(
  runs: FormTrendPoint[],
  metric: FormMetric,
  sensor: Sensor,
): [number, number] | null {
  const values = valuesOf(runs, metric);
  return sensor === "pod" || values.length < BAND_MIN_RUNS
    ? null
    : [quantile(values, 0.1), quantile(values, 0.9)];
}

/** Value range of one panel; 0 is always on it. */
export function formRange(
  runs: FormTrendPoint[],
  metric: FormMetric,
): [number, number] {
  const bounds = robustAxisBounds(valuesOf(runs, metric));
  return bounds == null
    ? [-1, 1]
    : [Math.min(0, bounds.min), Math.max(0, bounds.max)];
}

/** How the latest wrist run moved against the wrist's usual range. */
export function formSentence(runs: FormTrendPoint[], today: string): string {
  const wrist = runs.filter((run) => run.dynamics_source === "wrist");
  const latest = wrist[wrist.length - 1];
  if (latest == null) {
    return "";
  }
  const judged = FORM_METRICS.flatMap((metric) => {
    const band = usualBand(wrist, metric, "wrist");
    const value = latest[metric.field];
    return band == null || value == null ? [] : [{ metric, band, value }];
  });
  if (judged.length === 0) {
    return "";
  }
  const outside = judged.flatMap(({ metric, band, value }) =>
    value < band[0]
      ? [`${metric.name}が${metric.words.under}`]
      : value > band[1]
        ? [`${metric.name}が${metric.words.over}`]
        : [],
  );
  const run = `手首で測った直近のラン（${datedDay(latest.date, today)}）は、`;
  return outside.length === 0
    ? `${run}${judged.map(({ metric }) => metric.name).join("、")}ともいつもの範囲の中です。`
    : `${run}いつもの範囲より${outside.join("、")}出ています。`;
}
