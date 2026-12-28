import { useMemo } from "react";
import type { RunRecord } from "../../api/trends";
import ChartKey from "../../components/ChartKey";
import EChart from "../../components/EChart";
import {
  AXIS_STYLE,
  BASE_CHART_OPTION,
  CURRENT_BAR_COLOR,
  READING_DOT_COLOR,
  X_AXIS_STYLE,
} from "../../components/chartTheme";
import type { EChartsOption } from "../../lib/echarts";
import { formatPaceValue } from "../../utils/format";
import { shortDate } from "../../utils/planLabels";

/** Whole or half minutes, however far apart the laps are. */
function paceScale(paces: number[]) {
  const [fast, slow] = [Math.min(...paces), Math.max(...paces)];
  const interval = slow - fast > 150 ? 60 : 30;
  return {
    min: Math.floor(fast / interval) * interval,
    max: Math.ceil(slow / interval) * interval,
    interval,
  };
}

function paceOption(run: RunRecord, other: RunRecord): EChartsOption {
  const laps = [...run.laps, ...other.laps];
  const line = (record: RunRecord, color: string, width: number) => ({
    type: "line" as const,
    symbol: "none",
    lineStyle: { color, width },
    data: record.laps.map((lap) => [lap.end_km, lap.pace_s_per_km]),
  });
  return {
    ...BASE_CHART_OPTION,
    grid: { left: 0, right: 12, top: 8, bottom: 4 },
    xAxis: {
      type: "value",
      min: 0,
      max: Math.ceil(Math.max(...laps.map((lap) => lap.end_km))),
      ...X_AXIS_STYLE,
      axisLabel: { ...X_AXIS_STYLE.axisLabel, formatter: "{value}km" },
    },
    yAxis: {
      type: "value",
      inverse: true,
      ...paceScale(laps.map((lap) => lap.pace_s_per_km)),
      ...AXIS_STYLE,
      axisLabel: {
        ...AXIS_STYLE.axisLabel,
        formatter: (value: number) => formatPaceValue(value),
      },
    },
    series: [
      line(other, READING_DOT_COLOR, 2),
      // Last, so the week's own run is drawn on top.
      line(run, CURRENT_BAR_COLOR, 3),
    ],
  };
}

/** Lap paces of two runs over the distance they were run at. */
export default function PaceCompareChart({
  run,
  other,
}: {
  run: RunRecord;
  other: RunRecord;
}) {
  const option = useMemo(() => paceOption(run, other), [run, other]);
  // One lap is a point, not a course; the table below still compares them.
  if (run.laps.length < 2 || other.laps.length < 2) {
    return null;
  }
  return (
    <div className="flex flex-col gap-2">
      <ChartKey
        items={[
          {
            mark: "line",
            color: CURRENT_BAR_COLOR,
            label: `${shortDate(run.activity_date)} のペース（下ほど遅い）`,
          },
          {
            mark: "line",
            color: READING_DOT_COLOR,
            label: shortDate(other.activity_date),
          },
        ]}
      />
      <EChart
        option={option}
        ariaLabel="2本のランの1kmごとのペースのグラフ"
        height={180}
      />
    </div>
  );
}
