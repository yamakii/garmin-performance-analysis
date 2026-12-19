import { useMemo } from "react";
import type { TopLevelFormatterParams } from "echarts/types/dist/shared";
import ChartHeader from "../../components/ChartHeader";
import ChartKey from "../../components/ChartKey";
import EChart from "../../components/EChart";
import {
  AXIS_STYLE,
  BASELINE_BAND_COLOR,
  BASE_CHART_OPTION,
  INK_COLOR,
  READING_DOT_COLOR,
  THRESHOLD_LINE,
} from "../../components/chartTheme";
import { dateAxis, dayTime } from "../../components/timeAxis";
import type { EChartsOption } from "../../lib/echarts";
import type { RecoveryTrend, WellnessBaselineDeviation } from "../../types";
import { formatDateLabel } from "../../utils/format";
import { formatNumber } from "../../utils/formatNumber";
import {
  bandNote,
  bandOf,
  isAdverseReading,
  judgedMorning,
  morningOf,
  morningSentence,
  rollingMean,
  type Band,
  type JudgedMorning,
  type Reading,
} from "./recoverySeries";

interface RecoveryPanelProps {
  data: RecoveryTrend;
  /** Personal baseline, drawn as the band each series is read against. */
  baseline?: WellnessBaselineDeviation | null;
}

const DAILY_SERIES = "1日の値";
const MEAN_SERIES = "7日平均";

/** Chart height: two stacked panels have to stay comparable at a glance. */
const PANEL_HEIGHT = 160;

/** What sets the two panels apart. */
interface Metric {
  title: string;
  ariaLabel: string;
  unit: string;
  /** The side of the band that is the bad one. */
  adverse: "above" | "below";
  /** The value axis starts, ends and ticks on multiples of this. */
  step: number;
}

const RHR: Metric = {
  title: "安静時心拍（低いほど良い）",
  ariaLabel: "安静時心拍の推移グラフ",
  unit: "bpm",
  adverse: "above",
  step: 5,
};

const HRV: Metric = {
  title: "夜間HRV（高いほど良い）",
  ariaLabel: "夜間HRVの推移グラフ",
  unit: "ms",
  adverse: "below",
  step: 10,
};

/**
 * One metric's panel: every night a dot, the seven-day mean a line, the
 * personal band behind both. One night swings more than the body changes, so
 * a line through the nights drew mostly noise; the mean carries the trend and
 * the dots keep the nights it came from.
 */
function panelOption(
  metric: Metric,
  readings: Reading[],
  band: Band | null,
  judged: JudgedMorning | null,
): EChartsOption {
  const means = rollingMean(readings);
  const measured = readings.filter((r) => r.value != null);
  const latest = measured[measured.length - 1]?.date;
  const extent = [
    ...measured.map((r) => r.value as number),
    ...(band != null ? [band.lo, band.hi] : []),
  ];
  const { step, unit } = metric;

  return {
    ...BASE_CHART_OPTION,
    grid: { left: 40, right: 8, top: 12, bottom: 24 },
    tooltip: {
      trigger: "axis",
      formatter: (params: TopLevelFormatterParams) => {
        const first = (Array.isArray(params) ? params : [params])[0] as {
          value?: unknown;
        };
        const time = Array.isArray(first?.value) ? first.value[0] : null;
        const index = readings.findIndex((r) => dayTime(r.date) === time);
        if (index < 0) {
          return "";
        }
        const mean = means[index];
        return [
          formatDateLabel(readings[index].date),
          `${DAILY_SERIES} ${formatNumber(readings[index].value, 0)}${unit}`,
          ...(mean != null
            ? [`${MEAN_SERIES} ${formatNumber(mean, 1)}${unit}`]
            : []),
        ].join("<br/>");
      },
    },
    xAxis: dateAxis(
      readings[0].date,
      readings[readings.length - 1].date,
      "week",
    ),
    yAxis: {
      type: "value",
      min: Math.floor(Math.min(...extent) / step) * step,
      max: Math.ceil(Math.max(...extent) / step) * step,
      interval: step,
      ...AXIS_STYLE,
    },
    series: [
      {
        name: MEAN_SERIES,
        type: "line",
        symbol: "none",
        itemStyle: { color: INK_COLOR },
        lineStyle: { color: INK_COLOR, width: 2 },
        data: readings.map((r, index) => [dayTime(r.date), means[index]]),
        ...(band != null && {
          markArea: {
            silent: true,
            itemStyle: { color: BASELINE_BAND_COLOR },
            data: [[{ yAxis: band.lo }, { yAxis: band.hi }]],
          },
        }),
      },
      {
        name: DAILY_SERIES,
        type: "scatter",
        data: measured.map((r) => ({
          value: [dayTime(r.date), r.value as number],
          symbolSize: r.date === latest ? 9 : 5,
          itemStyle: {
            opacity: 1,
            color: isAdverseReading(r, band, metric.adverse, judged)
              ? THRESHOLD_LINE.warn
              : READING_DOT_COLOR,
          },
        })),
      },
    ],
  };
}

/** One panel under its own header, or nothing for a metric never measured. */
function MetricPanel({
  metric,
  readings,
  band,
  judged,
}: {
  metric: Metric;
  readings: Reading[];
  band: Band | null;
  judged: JudgedMorning | null;
}) {
  // Memoised so the chart option keeps its identity across renders: EChart
  // re-initialises whenever `option` changes.
  const measured = readings.filter((r) => r.value != null);
  const option = useMemo(
    () =>
      readings.some((r) => r.value != null)
        ? panelOption(metric, readings, band, judged)
        : null,
    [metric, readings, band, judged],
  );
  const latest = measured[measured.length - 1];
  if (option == null || latest == null) {
    return null;
  }
  return (
    <div className="flex flex-col gap-1">
      <ChartHeader
        title={metric.title}
        status={`${morningOf(latest.date)} ${formatNumber(latest.value, 0)}${metric.unit}`}
        statusTone={
          isAdverseReading(latest, band, metric.adverse, judged)
            ? "warn"
            : "muted"
        }
      />
      <EChart
        option={option}
        ariaLabel={metric.ariaLabel}
        height={PANEL_HEIGHT}
      />
    </div>
  );
}

/**
 * 回復の推移: resting heart rate and overnight HRV, one single-axis panel each.
 *
 * The two metrics are read in opposite directions (low RHR = good, high HRV =
 * good), so overlaying them on a dual axis made every crossing meaningless
 * (#691). The section also says what the z-score bars of 個人基準との差 said —
 * which reading is out of the personal band this morning — because the band is
 * already drawn here (#1768).
 */
export default function RecoveryPanel({ data, baseline }: RecoveryPanelProps) {
  const { series } = data;
  const rhrBand = useMemo(() => bandOf(baseline?.rhr), [baseline?.rhr]);
  const hrvBand = useMemo(() => bandOf(baseline?.hrv), [baseline?.hrv]);
  const rhrJudged = useMemo(() => judgedMorning(baseline, "rhr"), [baseline]);
  const hrvJudged = useMemo(() => judgedMorning(baseline, "hrv"), [baseline]);
  const rhr = useMemo(
    () => series.map((p) => ({ date: p.date, value: p.resting_hr })),
    [series],
  );
  const hrv = useMemo(
    () => series.map((p) => ({ date: p.date, value: p.hrv_overnight_ms })),
    [series],
  );

  if (![...rhr, ...hrv].some((r) => r.value != null)) {
    return (
      <p className="text-[15px] leading-[1.7] text-ink-muted">
        回復データ (RHR / HRV) の記録がありません
      </p>
    );
  }

  const daysOutside = (
    readings: Reading[],
    band: Band | null,
    adverse: "above" | "below",
    judged: JudgedMorning | null,
  ) =>
    readings.filter((r) => isAdverseReading(r, band, adverse, judged)).length;
  const counts = [
    ...(rhrBand != null
      ? [
          {
            text: "安静時心拍が高い日が",
            days: daysOutside(rhr, rhrBand, "above", rhrJudged),
          },
        ]
      : []),
    ...(hrvBand != null
      ? [
          {
            text: "HRVが低い日が",
            days: daysOutside(hrv, hrvBand, "below", hrvJudged),
          },
        ]
      : []),
  ];
  const hasBand = counts.length > 0;
  const note = bandNote(baseline);

  return (
    <div className="flex flex-col gap-4">
      {hasBand && (
        <p className="text-[15px] leading-[1.7] text-ink-soft">
          {morningSentence(baseline)}
          {data.weeks}週間では、
          {counts.map(({ text, days }, index) => (
            <span key={text}>
              {index > 0 && "、"}
              {text} <strong className="text-ink">{days}日</strong>
            </span>
          ))}{" "}
          ありました。
        </p>
      )}
      <ChartKey
        items={[
          { mark: "dot", color: READING_DOT_COLOR, label: DAILY_SERIES },
          ...(hasBand
            ? ([
                {
                  mark: "dot",
                  color: THRESHOLD_LINE.warn,
                  label: "基準の外（悪い側）",
                },
              ] as const)
            : []),
          { mark: "line", color: INK_COLOR, label: MEAN_SERIES },
          ...(hasBand
            ? ([
                { mark: "band", color: BASELINE_BAND_COLOR, label: "基準の範囲" },
              ] as const)
            : []),
        ]}
      />
      <MetricPanel
        metric={RHR}
        readings={rhr}
        band={rhrBand}
        judged={rhrJudged}
      />
      <MetricPanel
        metric={HRV}
        readings={hrv}
        band={hrvBand}
        judged={hrvJudged}
      />
      {note !== "" && (
        <p className="text-[13px] leading-[1.6] text-ink-muted">{note}</p>
      )}
    </div>
  );
}
