import type { TopLevelFormatterParams } from "echarts/types/dist/shared";
import {
  BASE_CHART_OPTION,
  X_AXIS_STYLE,
} from "../../components/chartTheme";
import {
  dateAxis,
  dayTime,
  isLabelledMonth,
  monthLabel,
  monthStep,
} from "../../components/timeAxis";
import type { DateWindow } from "./performanceSeries";

/** A plotted value that carries the line its tooltip prints. */
export interface TipPoint {
  value: [number, number];
  tip: string;
}

/** Prints the `tip` of every hovered point, once each. */
function tipFormatter(params: TopLevelFormatterParams): string {
  const list = Array.isArray(params) ? params : [params];
  const tips = list.map((p) => (p.data as { tip?: string } | null)?.tip ?? "");
  return [...new Set(tips)].filter((tip) => tip !== "").join("<br/>");
}

/** Days over which a label beside one point lands on its neighbours. */
const LABEL_MAX_DAYS = 400;

/** Is there room to label a single point in this window? */
export function hasLabelRoom({ from, to }: DateWindow): boolean {
  return (dayTime(to) - dayTime(from)) / 86_400_000 <= LABEL_MAX_DAYS;
}

/** What the charts on real dates share: margins, the window, the tooltip. */
export function datedChart(window: DateWindow, maxLabels?: number) {
  return {
    ...BASE_CHART_OPTION,
    grid: { left: 44, right: 12, top: 16, bottom: 24 },
    tooltip: { trigger: "axis" as const, formatter: tipFormatter },
    xAxis: dateAxis(window.from, window.to, "month", 2, maxLabels),
  };
}

/**
 * The x axis of bars that each cover a week or a month. The bars stand side by
 * side, so it is a category axis; the labels follow the same month step as the
 * dated charts, at the first bar of each labelled month.
 */
export function bucketAxis(starts: string[]) {
  const step =
    starts.length > 0 ? monthStep(starts[0], starts[starts.length - 1]) : 1;
  const labels = starts.map((start, index) => {
    const time = dayTime(start);
    const opens =
      index === 0
        ? new Date(time).getDate() === 1
        : starts[index - 1].slice(0, 7) !== start.slice(0, 7);
    return opens && isLabelledMonth(time, step) ? monthLabel(time, step) : "";
  });
  return {
    type: "category" as const,
    data: starts,
    ...X_AXIS_STYLE,
    axisLabel: {
      ...X_AXIS_STYLE.axisLabel,
      // The labels are already spaced; thinning them again leaves holes.
      hideOverlap: false,
      interval: (index: number) => labels[index] !== "",
      formatter: (_: string, index: number) => labels[index],
    },
  };
}

/** The tooltip for those bars: one prepared text per bar. */
export function bucketTooltip(tips: string[]) {
  return {
    trigger: "axis" as const,
    formatter: (params: TopLevelFormatterParams) => {
      const first = Array.isArray(params) ? params[0] : params;
      return tips[first?.dataIndex ?? -1] ?? "";
    },
  };
}
