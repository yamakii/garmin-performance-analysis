import { useMemo } from "react";
import { useVolumeTrend } from "../../api/hooks";
import type { VolumeTrendPoint } from "../../api/trends";
import ChartKey from "../../components/ChartKey";
import Disclosure from "../../components/Disclosure";
import EChart from "../../components/EChart";
import QueryBoundary from "../../components/QueryBoundary";
import {
  AXIS_STYLE,
  BASE_CHART_OPTION,
  CURRENT_BAR_COLOR,
  INK_COLOR,
  PAST_BAR_COLOR,
} from "../../components/chartTheme";
import { shortDay } from "../../components/timeAxis";
import type { EChartsOption } from "../../lib/echarts";
import { BlockEmpty, BlockLead } from "./blockShell";
import { bucketAxis, bucketTooltip } from "./performanceChart";
import {
  monthsBetween,
  volumeWeeks,
  type DateWindow,
  type Period,
  type VolumeWeek,
} from "./performanceSeries";

const GRID = { left: 44, right: 12, top: 16, bottom: 24 };

function weeklyOption(weeks: VolumeWeek[]): EChartsOption {
  return {
    ...BASE_CHART_OPTION,
    grid: GRID,
    tooltip: bucketTooltip(
      weeks.map((w) =>
        [
          `${shortDay(w.start)}の週${w.ongoing ? "（途中）" : ""} ${w.km.toFixed(1)}km`,
          ...(w.mean != null ? [`4週平均 ${w.mean.toFixed(1)}km`] : []),
        ].join("<br/>"),
      ),
    ),
    xAxis: bucketAxis(weeks.map((w) => w.start)),
    yAxis: { type: "value", splitNumber: 3, ...AXIS_STYLE },
    series: [
      {
        name: "週の距離",
        type: "bar",
        barCategoryGap: "20%",
        data: weeks.map((w) => ({
          value: w.km,
          itemStyle: {
            color: w.ongoing ? CURRENT_BAR_COLOR : PAST_BAR_COLOR,
            borderRadius: 0,
          },
        })),
      },
      {
        name: "4週平均",
        type: "line",
        symbol: "none",
        itemStyle: { color: INK_COLOR },
        lineStyle: { color: INK_COLOR, width: 2 },
        data: weeks.map((w) => w.mean),
      },
    ],
  };
}

function monthlyOption(
  months: { month: string; km: number }[],
): EChartsOption {
  const last = months.length - 1;
  return {
    ...BASE_CHART_OPTION,
    grid: GRID,
    tooltip: bucketTooltip(
      months.map((m) => `${m.month.replace("-", "/")} ${m.km.toFixed(1)}km`),
    ),
    xAxis: bucketAxis(months.map((m) => `${m.month}-01`)),
    yAxis: { type: "value", splitNumber: 3, ...AXIS_STYLE },
    series: [
      {
        name: "月の距離",
        type: "bar",
        barCategoryGap: "20%",
        data: months.map((m, index) => ({
          value: m.km,
          itemStyle: {
            color: index === last ? CURRENT_BAR_COLOR : PAST_BAR_COLOR,
            borderRadius: 0,
          },
        })),
      },
    ],
  };
}

/** Every month on record; a month without a run stands as an empty place. */
function MonthlyChart({
  data,
  today,
}: {
  data: VolumeTrendPoint[];
  today: string;
}) {
  const option = useMemo(() => {
    const byMonth = new Map(data.map((p) => [p.bucket, p.distance_km]));
    return data.length > 0
      ? monthlyOption(
          monthsBetween(`${data[0].bucket}-01`, today).map((month) => ({
            month,
            km: byMonth.get(month) ?? 0,
          })),
        )
      : null;
  }, [data, today]);
  if (option == null) {
    return <BlockEmpty message="走った記録がありません" />;
  }
  return (
    <div className="flex flex-col gap-3">
      <ChartKey
        items={[
          { mark: "bar", color: PAST_BAR_COLOR, label: "月の距離（km）" },
          { mark: "bar", color: CURRENT_BAR_COLOR, label: "今月（途中）" },
        ]}
      />
      <EChart option={option} ariaLabel="月ごとの距離のグラフ" height={190} />
    </div>
  );
}

function MonthlyVolume({ today }: { today: string }) {
  const query = useVolumeTrend("month");
  return (
    <QueryBoundary label="月ごとの距離" query={query}>
      {(data) => <MonthlyChart data={data} today={today} />}
    </QueryBoundary>
  );
}

/**
 * 走行量: the distance of every week against the four-week average, or of every
 * month when the whole record is shown — years of weekly bars are a texture.
 */
export default function VolumeBlock({
  data,
  window,
  period,
}: {
  data: VolumeTrendPoint[];
  window: DateWindow;
  period: Period;
}) {
  const weeks = useMemo(() => volumeWeeks(data, window.to), [data, window.to]);
  const option = useMemo(
    () => weeklyOption(weeks.filter((w) => w.start >= window.from)),
    [weeks, window.from],
  );
  if (weeks.length === 0) {
    return <BlockEmpty message="走った記録がありません" />;
  }
  const current = weeks[weeks.length - 1];
  const mean = weeks.filter((w) => w.mean != null).at(-1)?.mean;
  return (
    <div className="flex flex-col gap-3">
      <BlockLead>
        {mean != null && (
          <>
            終わった4週の平均は{" "}
            <strong className="text-ink">{mean.toFixed(1)}km</strong> です。
          </>
        )}
        今週は途中で {current.km.toFixed(1)}km です。
      </BlockLead>
      {period === "all" ? (
        <MonthlyVolume today={window.to} />
      ) : (
        <>
          <ChartKey
            items={[
              { mark: "bar", color: PAST_BAR_COLOR, label: "週の距離（km）" },
              { mark: "bar", color: CURRENT_BAR_COLOR, label: "今週（途中）" },
              { mark: "line", color: INK_COLOR, label: "4週平均" },
            ]}
          />
          <EChart
            option={option}
            ariaLabel="週ごとの距離のグラフ"
            height={190}
          />
          <Disclosure title={`${data[0].bucket.slice(0, 4)}年からの月別を見る`} lazy>
            <MonthlyVolume today={window.to} />
          </Disclosure>
        </>
      )}
    </div>
  );
}
