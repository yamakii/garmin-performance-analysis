import { useMemo } from "react";
import { useHeatAdjustedTrend } from "../../api/hooks";
import type { EasyPacePoint } from "../../api/trends";
import ChartKey from "../../components/ChartKey";
import Disclosure from "../../components/Disclosure";
import EChart from "../../components/EChart";
import QueryBoundary from "../../components/QueryBoundary";
import {
  AXIS_STYLE,
  INK_COLOR,
  RUN_DOT_COLOR,
} from "../../components/chartTheme";
import { dayTime } from "../../components/timeAxis";
import type { EChartsOption } from "../../lib/echarts";
import type { WeightEconomyCoupling } from "../../types";
import { formatDateLabel, formatPaceValue } from "../../utils/format";
import { BlockEmpty, BlockLead, BlockNote } from "./blockShell";
import HeatEffectChart from "./HeatEffectChart";
import { datedChart } from "./performanceChart";
import {
  inWindow,
  monthlyPaces,
  paceMonthsBefore,
  type DateWindow,
  type MonthlyPace,
} from "./performanceSeries";

/** Seconds between two ticks of the pace axis; it may start on a half step. */
const PACE_STEP = 60;

/** The axis ends: a half step at the fast end, then whole steps. */
function paceScale(paces: number[]): { min: number; max: number } {
  const half = PACE_STEP / 2;
  const min = Math.floor(Math.min(...paces) / half) * half;
  const steps = Math.ceil((Math.max(...paces) - min) / PACE_STEP);
  return { min, max: min + Math.max(1, steps) * PACE_STEP };
}

/** p-value under which the weight association is worth a sentence. */
const WEIGHT_P = 0.05;

/** "12月" */
export function monthText(month: string): string {
  return `${Number(month.slice(5, 7))}月`;
}

/** The month's line: from its first day to its last, cut to the window. */
function monthSegment(
  { month, pace }: MonthlyPace,
  window: DateWindow,
): ([number, number] | null[])[] {
  const first = new Date(dayTime(`${month}-01`));
  const end = new Date(first.getFullYear(), first.getMonth() + 1, 0);
  const from = Math.max(first.getTime(), dayTime(window.from));
  const to = Math.min(end.getTime(), dayTime(window.to));
  // The empty pair ends the stroke, so the months are not joined up.
  return [
    [from, pace],
    [to, pace],
    [null, null],
  ];
}

function easyPaceOption(
  points: EasyPacePoint[],
  months: MonthlyPace[],
  window: DateWindow,
): EChartsOption {
  const paces = points.map((p) => p.pace_at_hr140);
  return {
    ...datedChart(window),
    yAxis: {
      type: "value",
      // Faster is up, as on the activity page.
      inverse: true,
      ...paceScale(paces),
      interval: PACE_STEP,
      ...AXIS_STYLE,
      axisLabel: {
        ...AXIS_STYLE.axisLabel,
        formatter: (value: number) => formatPaceValue(value),
      },
    },
    series: [
      {
        name: "イージー1本",
        type: "scatter",
        symbolSize: 6,
        itemStyle: { color: RUN_DOT_COLOR, opacity: 1 },
        data: points.map((p) => ({
          value: [dayTime(p.date), p.pace_at_hr140],
          tip: `${formatDateLabel(p.date)} ${formatPaceValue(p.pace_at_hr140)}/km`,
        })),
      },
      {
        name: "月の真ん中の値",
        type: "line",
        symbol: "none",
        connectNulls: false,
        itemStyle: { color: INK_COLOR },
        lineStyle: { color: INK_COLOR, width: 3 },
        data: months.flatMap((month) => monthSegment(month, window)),
      },
    ],
  };
}

/** What the fitted model says about weight, or null when there is no model. */
function weightSentence(data: WeightEconomyCoupling | null): string | null {
  const model = data?.model;
  if (model == null) {
    return null;
  }
  if (model.weight.p_value >= WEIGHT_P || model.collinearity_flag) {
    return "体重との関係は、この1年の記録でははっきりしません。";
  }
  return model.weight.coef < 0
    ? "この1年は、体重が軽い時期ほど同じ心拍で速く走れています（体重だけの効果とは限りません）。"
    : "この1年は、体重が軽い時期に速くなる関係は見られません。";
}

/** The heat model's numbers, fetched when asked for. */
function HeatDetails({ days, window }: { days: number; window: DateWindow }) {
  const query = useHeatAdjustedTrend(days);
  return (
    <QueryBoundary label="暑さの影響" query={query}>
      {(data) => <HeatEffectChart data={data} window={window} />}
    </QueryBoundary>
  );
}

/**
 * 同じ心拍でのペース: every easy run as the pace it would have had at 140 bpm.
 *
 * Efficiency was told three times on this page, as an efficiency factor, a
 * climate-neutral heart rate and a weight model, none in a unit a runner uses.
 * A pace at one heart rate says the same thing and can be compared with
 * tomorrow's run.
 */
export default function EasyPaceBlock({
  data,
  window,
  weightEconomy,
  heatDays,
}: {
  data: EasyPacePoint[];
  window: DateWindow;
  weightEconomy: WeightEconomyCoupling | null;
  /** Days of history the heat disclosure asks for. */
  heatDays: number;
}) {
  const points = useMemo(() => inWindow(data, window), [data, window]);
  const months = useMemo(() => monthlyPaces(data), [data]);
  const option = useMemo(() => {
    const shown = months.filter(
      (m) =>
        m.month >= window.from.slice(0, 7) && m.month <= window.to.slice(0, 7),
    );
    return points.length > 0 ? easyPaceOption(points, shown, window) : null;
  }, [points, months, window]);

  const latest = months[months.length - 1];
  const halfYearAgo =
    latest != null ? paceMonthsBefore(months, latest.month, 6) : null;
  const yearAgo =
    latest != null ? paceMonthsBefore(months, latest.month, 12) : null;
  const earlier = [
    ...(halfYearAgo != null
      ? [`${monthText(halfYearAgo.month)}は ${formatPaceValue(halfYearAgo.pace)}`]
      : []),
    ...(yearAgo != null
      ? [`1年前の${monthText(yearAgo.month)}は ${formatPaceValue(yearAgo.pace)}`]
      : []),
  ];
  const weight = weightSentence(weightEconomy);

  return (
    <div className="flex flex-col gap-3">
      {option == null ? (
        <BlockEmpty message="この期間にイージーのランがありません" />
      ) : (
        <>
          {latest != null && (
            <BlockLead>
              心拍140に換算したイージーのペースは、{monthText(latest.month)}が{" "}
              <strong className="text-ink">{formatPaceValue(latest.pace)}</strong>{" "}
              です。
              {earlier.length > 0 && `${earlier.join("、")} でした。`}
            </BlockLead>
          )}
          <ChartKey
            items={[
              { mark: "dot", color: RUN_DOT_COLOR, label: "イージー1本" },
              { mark: "line", color: INK_COLOR, label: "月の真ん中の値" },
            ]}
          />
          <EChart
            option={option}
            ariaLabel="心拍140に換算したペースの推移グラフ"
            height={230}
          />
          <BlockNote>
            上にあるほど速いペースです。真ん中の値は、3本以上走った月だけ描いています。
            {weight}
          </BlockNote>
        </>
      )}
      <Disclosure title="暑さの影響を見る" lazy>
        <HeatDetails days={heatDays} window={window} />
      </Disclosure>
    </div>
  );
}
