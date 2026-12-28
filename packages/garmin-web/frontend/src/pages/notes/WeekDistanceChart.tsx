import { useMemo } from "react";
import type { NarratedWeek, VolumeTrendPoint } from "../../api/trends";
import EChart from "../../components/EChart";
import {
  AXIS_LABEL_COLOR,
  BASE_CHART_OPTION,
  CHART_FONT_FAMILY,
  CURRENT_BAR_COLOR,
  PAST_BAR_COLOR,
  X_AXIS_STYLE,
} from "../../components/chartTheme";
import { shortDay } from "../../components/timeAxis";
import type { EChartsOption } from "../../lib/echarts";
import { volumeWeeks, type VolumeWeek } from "../trends/performanceSeries";

/** The week and the eight before it: two months of context, one phone wide. */
const WEEKS_SHOWN = 9;

function distanceOption(weeks: VolumeWeek[]): EChartsOption {
  const last = weeks.length - 1;
  return {
    ...BASE_CHART_OPTION,
    grid: { left: 0, right: 0, top: 20, bottom: 24 },
    xAxis: {
      type: "category",
      data: weeks.map((week) => shortDay(week.start)),
      ...X_AXIS_STYLE,
      axisLabel: {
        ...X_AXIS_STYLE.axisLabel,
        // Every other week, counted back so the week itself is always named.
        interval: (index: number) => (last - index) % 2 === 0,
      },
    },
    yAxis: { type: "value", show: false },
    series: [
      {
        type: "bar",
        barCategoryGap: "20%",
        data: weeks.map((week, index) => ({
          value: week.km,
          itemStyle: {
            color: index === last ? CURRENT_BAR_COLOR : PAST_BAR_COLOR,
            borderRadius: 0,
          },
        })),
        label: {
          show: true,
          position: "top",
          fontFamily: CHART_FONT_FAMILY,
          color: AXIS_LABEL_COLOR,
          formatter: ({ value }) => Number(value).toFixed(0),
        },
      },
    ],
  };
}

/** Distance of the week beside the weeks that led up to it. */
export default function WeekDistanceChart({
  data,
  week,
}: {
  data: VolumeTrendPoint[];
  week: NarratedWeek;
}) {
  const weeks = useMemo(
    () => volumeWeeks(data, week.period_end).slice(-WEEKS_SHOWN),
    [data, week.period_end],
  );
  const option = useMemo(() => distanceOption(weeks), [weeks]);
  if (weeks.length === 0) {
    return <p className="text-sm text-ink-muted">走った記録がありません</p>;
  }
  return (
    <div className="flex max-w-[720px] flex-col gap-2">
      <p className="text-[13px] text-ink-muted">
        km・日付は週の始まり・濃い棒がこの週（
        {weeks[weeks.length - 1].km.toFixed(1)}km）
      </p>
      <EChart option={option} ariaLabel="週の距離のグラフ" height={160} />
    </div>
  );
}
