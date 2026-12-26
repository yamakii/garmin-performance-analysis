import { useMemo } from "react";
import type { IntensityMonth } from "../../api/trends";
import ChartKey, { type ChartKeyItem } from "../../components/ChartKey";
import Disclosure from "../../components/Disclosure";
import EChart from "../../components/EChart";
import {
  AXIS_STYLE,
  BASE_CHART_OPTION,
  HARD_TIME_COLOR,
  INK_COLOR,
  ONGOING_BAR_OPACITY,
  PAST_BAR_COLOR,
  X_AXIS_STYLE,
  ZONE_COLORS,
} from "../../components/chartTheme";
import type { EChartsOption } from "../../lib/echarts";
import { BlockEmpty, BlockLead, BlockNote } from "./blockShell";
import { bucketTooltip } from "./performanceChart";
import {
  intensityBars,
  type DateWindow,
  type IntensityBar,
  type Period,
} from "./performanceSeries";

const EASY_COLOR = PAST_BAR_COLOR;
const HARD_COLOR = HARD_TIME_COLOR;

/** "Z1以下" for the first zone, which also holds the time below it. */
function zoneName(zone: number): string {
  return zone === 0 ? "Z1以下" : `Z${zone + 1}`;
}

/** "12月" for a month bar, "2026年" for a year bar. */
function barName(key: string): string {
  return key.length === 4 ? `${key}年` : `${Number(key.slice(5))}月`;
}

function stackOption(
  bars: IntensityBar[],
  ongoing: IntensityBar | null,
  series: { name: string; color: string; hours: (bar: IntensityBar) => number }[],
): EChartsOption {
  const top = series.length - 1;
  return {
    ...BASE_CHART_OPTION,
    grid: { left: 44, right: 12, top: 24, bottom: 24 },
    tooltip: bucketTooltip(
      bars.map((bar) =>
        [
          `${barName(bar.key)}${bar === ongoing ? "（途中）" : ""}`,
          ...series.map(
            ({ name, hours }) => `${name} ${hours(bar).toFixed(1)}時間`,
          ),
        ].join("<br/>"),
      ),
    ),
    xAxis: {
      type: "category",
      data: bars.map((bar) => barName(bar.key)),
      ...X_AXIS_STYLE,
      axisLabel: {
        ...X_AXIS_STYLE.axisLabel,
        // Twelve names do not fit a phone: every other one, ending on the
        // latest. The shares above the bars keep every bar readable.
        interval: (index: number) =>
          bars.length <= 8 || (bars.length - 1 - index) % 2 === 0,
      },
    },
    yAxis: { type: "value", splitNumber: 3, ...AXIS_STYLE },
    series: series.map(({ name, color, hours }, index) => ({
      name,
      type: "bar" as const,
      stack: "time",
      barCategoryGap: "32%",
      itemStyle: { color, borderRadius: 0 },
      data: bars.map((bar) => ({
        value: hours(bar),
        ...(bar === ongoing && {
          itemStyle: { opacity: ONGOING_BAR_OPACITY },
        }),
      })),
      ...(index === top && {
        label: {
          show: true,
          position: "top" as const,
          color: INK_COLOR,
          // The share stays readable above a faint bar.
          opacity: 1,
          formatter: ({ dataIndex }: { dataIndex: number }) => {
            const pct = bars[dataIndex]?.easyPct;
            return pct != null ? `${pct.toFixed(0)}%` : "";
          },
        },
      }),
    })),
  };
}

/**
 * 強度の配分: hours of running per month, split at the top of Zone 2.
 *
 * The question is whether easy time is easy enough, and that is one boundary,
 * not five zones. Hours rather than shares alone: 60% of three hours and 60% of
 * fifteen are different months.
 */
export default function IntensityBlock({
  data,
  window,
  period,
}: {
  data: IntensityMonth[];
  window: DateWindow;
  period: Period;
}) {
  const bars = useMemo(
    () => intensityBars(data, period, window),
    [data, period, window],
  );
  // The bar the window ends in, once it has a run: its period is not over.
  const ongoing =
    bars.find(
      (bar) => bar.easyPct != null && window.to.startsWith(bar.key),
    ) ?? null;
  const option = useMemo(
    () =>
      stackOption(bars, ongoing, [
        { name: "Z2以下", color: EASY_COLOR, hours: (bar) => bar.easyHours },
        { name: "Z3以上", color: HARD_COLOR, hours: (bar) => bar.hardHours },
      ]),
    [bars, ongoing],
  );
  const zoneOption = useMemo(
    () =>
      stackOption(
        bars,
        ongoing,
        ZONE_COLORS.map((color, zone) => ({
          name: zoneName(zone),
          color,
          hours: (bar: IntensityBar) => bar.zoneHours[zone],
        })),
      ),
    [bars, ongoing],
  );
  const run = bars.filter((bar) => bar.easyPct != null);
  const latest = run[run.length - 1];
  if (latest == null) {
    return <BlockEmpty message="この期間の心拍ゾーンの記録がありません" />;
  }
  const before = run[run.length - 2];
  const ongoingKey: ChartKeyItem[] =
    ongoing != null
      ? [
          {
            mark: "bar",
            color: `color-mix(in srgb, ${HARD_COLOR} ${ONGOING_BAR_OPACITY * 100}%, transparent)`,
            label: `薄い棒は${period === "all" ? "今年" : "今月"}（途中）`,
          },
        ]
      : [];
  return (
    <div className="flex flex-col gap-3">
      <BlockLead>
        {barName(latest.key)}は{latest === ongoing && "ここまで、"}走った時間の{" "}
        <strong className="text-ink">{latest.easyPct?.toFixed(0)}%</strong>{" "}
        が低い強度（Z2以下）{latest === ongoing ? "です" : "でした"}。
        {before != null &&
          `${barName(before.key)}は ${before.easyPct?.toFixed(0)}% でした。`}
      </BlockLead>
      <ChartKey
        items={[
          { mark: "bar", color: EASY_COLOR, label: "低い強度（Z2以下）" },
          { mark: "bar", color: HARD_COLOR, label: "Z3以上" },
          ...ongoingKey,
        ]}
      />
      <EChart
        option={option}
        ariaLabel="走行時間と低い強度の割合のグラフ"
        height={210}
      />
      <BlockNote>
        棒の高さは{period === "all" ? "年" : "月"}
        の走行時間（時間）、上の数字は低い強度の割合（%）です。
      </BlockNote>
      <Disclosure title="Z1〜Z5の内訳を見る" lazy>
        <div className="flex flex-col gap-3">
          <ChartKey
            items={[
              ...ZONE_COLORS.map((color, zone) => ({
                mark: "bar" as const,
                color,
                label: zoneName(zone),
              })),
              ...ongoingKey,
            ]}
          />
          <EChart
            option={zoneOption}
            ariaLabel="心拍ゾーンごとの走行時間のグラフ"
            height={210}
          />
        </div>
      </Disclosure>
    </div>
  );
}
