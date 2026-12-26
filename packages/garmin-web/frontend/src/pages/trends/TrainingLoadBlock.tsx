import { useMemo } from "react";
import type { TopLevelFormatterParams } from "echarts/types/dist/shared";
import ChartKey from "../../components/ChartKey";
import EChart from "../../components/EChart";
import {
  AXIS_LABEL_COLOR,
  AXIS_STYLE,
  BASELINE_BAND_COLOR,
  BASE_CHART_OPTION,
  CURRENT_BAR_COLOR,
  CHART_FONT_FAMILY,
  INK_COLOR,
  PAPER_COLOR,
  PAST_BAR_COLOR,
  THRESHOLD_LINE,
  X_AXIS_STYLE,
} from "../../components/chartTheme";
import { dayTime, shortDay } from "../../components/timeAxis";
import type { EChartsOption } from "../../lib/echarts";
import type { AcwrStatus, AcwrTrend, AcwrWeek } from "../../types";
import { toIsoDate } from "../../utils/format";
import { formatNumber } from "../../utils/formatNumber";

interface TrainingLoadBlockProps {
  data: AcwrTrend;
  /** Injectable clock for tests; decides whether the last week is over. */
  today?: string;
}

/** ACWR warning line: ratios above 1.5 carry elevated injury risk. */
const ACWR_WARNING_LINE = 1.5;
/** The 0.8-1.3 sweet spot: enough stimulus without an injury-risk spike. */
const ACWR_OPTIMAL_MIN = 0.8;
const ACWR_OPTIMAL_MAX = 1.3;

const LOAD_SERIES = "週の距離";
const ACWR_SERIES = "ACWR";

const CHART_HEIGHT = 310;

/** What the current ratio means, after "ACWR は 1.19 で、". */
const STATUS_TEXT: Record<
  Exclude<AcwrStatus, "insufficient_data">,
  { text: string; className: string }
> = {
  undertraining: {
    text: `最適の範囲（${ACWR_OPTIMAL_MIN}〜${ACWR_OPTIMAL_MAX}）を下回っています。`,
    className: "",
  },
  optimal: {
    text: `最適の範囲（${ACWR_OPTIMAL_MIN}〜${ACWR_OPTIMAL_MAX}）に入っています。`,
    className: "",
  },
  caution: {
    text: `最適の範囲（${ACWR_OPTIMAL_MIN}〜${ACWR_OPTIMAL_MAX}）を上回っています。`,
    className: "font-bold text-status-warn",
  },
  high_risk: {
    text: `高リスクの目安（${ACWR_WARNING_LINE}）を超えています。`,
    className: "font-bold text-status-bad",
  },
};

/**
 * Weekly distance over its acute:chronic ratio, as two panels on one week axis.
 *
 * On one plot with two value axes the line crossed the bars wherever the two
 * scales happened to put it, and the crossings read as events (#1768). Each
 * panel has its own scale now, and the week they share is the only thing that
 * lines up. `ongoing` marks the last bar as a week still being run.
 */
function loadOption(weeks: AcwrWeek[], ongoing: boolean): EChartsOption {
  const last = weeks.length - 1;
  const ratios = weeks
    .map((w) => w.acwr)
    .filter((value): value is number => value != null);
  const title = {
    nameLocation: "end" as const,
    nameTextStyle: {
      color: INK_COLOR,
      fontWeight: 600,
      fontFamily: CHART_FONT_FAMILY,
      align: "left" as const,
    },
  };
  return {
    ...BASE_CHART_OPTION,
    grid: [
      { left: 40, right: 8, top: 28, height: 100 },
      { left: 40, right: 8, top: 174, height: 110 },
    ],
    axisPointer: { link: [{ xAxisIndex: "all" }] },
    tooltip: {
      trigger: "axis",
      formatter: (params: TopLevelFormatterParams) => {
        const first = Array.isArray(params) ? params[0] : params;
        const week = weeks[first?.dataIndex ?? -1];
        return week == null
          ? ""
          : [
              `${shortDay(week.week_start)}の週`,
              `${LOAD_SERIES} ${formatNumber(week.load_km, 1)}km`,
              `${ACWR_SERIES} ${formatNumber(week.acwr, 2)}`,
            ].join("<br/>");
      },
    },
    xAxis: [0, 1].map((gridIndex) => ({
      type: "category" as const,
      gridIndex,
      data: weeks.map((w) => w.week_start),
      ...X_AXIS_STYLE,
      axisLabel: {
        ...X_AXIS_STYLE.axisLabel,
        show: gridIndex === 1,
        formatter: (value: string) => shortDay(value),
      },
    })),
    yAxis: [
      {
        type: "value",
        gridIndex: 0,
        name: "週の距離（km）",
        splitNumber: 3,
        ...title,
        ...AXIS_STYLE,
      },
      {
        type: "value",
        gridIndex: 1,
        // The warning is named up here, not on its line: a week above it puts
        // its dot and value where the words would be (#1876).
        name: `急な増え方（ACWR） {warning|${ACWR_WARNING_LINE}から高リスク}`,
        min: 0,
        max: Math.max(2, Math.ceil(Math.max(0, ...ratios) * 2) / 2),
        interval: 0.5,
        ...title,
        nameTextStyle: {
          ...title.nameTextStyle,
          rich: {
            warning: {
              color: THRESHOLD_LINE.bad,
              fontFamily: CHART_FONT_FAMILY,
            },
          },
        },
        ...AXIS_STYLE,
      },
    ],
    series: [
      {
        name: LOAD_SERIES,
        type: "bar",
        xAxisIndex: 0,
        yAxisIndex: 0,
        data: weeks.map((w, index) => ({
          value: w.load_km,
          itemStyle: {
            color:
              ongoing && index === last ? CURRENT_BAR_COLOR : PAST_BAR_COLOR,
            borderRadius: 0,
          },
        })),
      },
      {
        name: ACWR_SERIES,
        type: "line",
        xAxisIndex: 1,
        yAxisIndex: 1,
        symbol: "circle",
        symbolSize: 7,
        itemStyle: { color: INK_COLOR },
        lineStyle: { color: INK_COLOR, width: 2 },
        data: weeks.map((w, index) => ({
          value: w.acwr,
          // The served status, not the rounded ratio: 1.503 arrives as 1.5.
          ...(w.status === "high_risk" && {
            itemStyle: { color: THRESHOLD_LINE.bad },
          }),
          ...(index === last && {
            label: {
              show: true,
              // Away from the warning line, whichever side the dot is on.
              position:
                w.acwr != null && w.acwr >= ACWR_WARNING_LINE
                  ? ("top" as const)
                  : ("bottom" as const),
              color: INK_COLOR,
              fontWeight: 600,
              // A steep fall runs down through the number.
              textBorderColor: PAPER_COLOR,
              textBorderWidth: 4,
              formatter: formatNumber(w.acwr, 2),
            },
          }),
        })),
        markArea: {
          silent: true,
          itemStyle: { color: BASELINE_BAND_COLOR },
          data: [[{ yAxis: ACWR_OPTIMAL_MIN }, { yAxis: ACWR_OPTIMAL_MAX }]],
        },
        markLine: {
          silent: true,
          symbol: "none",
          data: [
            {
              yAxis: ACWR_WARNING_LINE,
              lineStyle: { color: THRESHOLD_LINE.bad, type: "dotted" },
              label: { show: false },
            },
          ],
        },
      },
    ],
    textStyle: { ...BASE_CHART_OPTION.textStyle, color: AXIS_LABEL_COLOR },
  };
}

/**
 * Is the last week of the trend still being run? Judged by today: the trend
 * ends on the last day that has a run, which can be weeks ago.
 */
function isOngoing(weeks: AcwrWeek[], today: string): boolean {
  const last = weeks[weeks.length - 1];
  if (last == null) {
    return false;
  }
  const lastDay = new Date(dayTime(last.week_start));
  lastDay.setDate(lastDay.getDate() + 6);
  return dayTime(today) <= lastDay.getTime();
}

/** 訓練の負荷: what the ratio says now, then the weeks behind it. */
export default function TrainingLoadBlock({
  data,
  today = toIsoDate(new Date()),
}: TrainingLoadBlockProps) {
  const { current, trend } = data;
  const weeks = trend.weeks;
  const ongoing = isOngoing(weeks, today);
  const option = useMemo(() => loadOption(weeks, ongoing), [weeks, ongoing]);

  if (current.status === "insufficient_data" || current.acwr == null) {
    return (
      <p className="text-[15px] leading-[1.7] text-ink-muted">
        ACWRを算出するためのデータが不足しています
      </p>
    );
  }
  const status = STATUS_TEXT[current.status];

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[15px] leading-[1.7] text-ink-soft">
        ACWR は{" "}
        <strong className="text-ink">{formatNumber(current.acwr, 2)}</strong>{" "}
        で、<span className={status.className}>{status.text}</span>
      </p>
      {current.status === "high_risk" && (
        <p
          role="alert"
          className="rounded-md border border-bad-line bg-bad-tint px-4 py-3 text-sm text-status-bad"
        >
          急性負荷が慢性負荷を大きく上回っています。故障リスクが高いため、ボリュームを抑えてください。
        </p>
      )}
      {ongoing && (
        <ChartKey
          items={[
            { mark: "bar", color: PAST_BAR_COLOR, label: "終わった週" },
            { mark: "bar", color: CURRENT_BAR_COLOR, label: "今週（途中）" },
          ]}
        />
      )}
      <EChart
        option={option}
        ariaLabel="週の距離とACWRの推移グラフ"
        height={CHART_HEIGHT}
      />
      <p className="text-[13px] leading-[1.6] text-ink-muted">
        ACWR は、直近7日の距離（{formatNumber(current.acute_load_7d, 1)}
        km）を28日の週平均（
        {formatNumber(current.chronic_load_28d_weekly, 1)}km）で割った値です。
      </p>
    </div>
  );
}
