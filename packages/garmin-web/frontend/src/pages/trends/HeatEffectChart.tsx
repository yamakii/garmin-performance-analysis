import { useMemo } from "react";
import type { HeatAdjustedTrend } from "../../api/trends";
import EChart from "../../components/EChart";
import { AXIS_STYLE, METRIC_COLORS } from "../../components/chartTheme";
import { dayTime, shortDay } from "../../components/timeAxis";
import type { EChartsOption } from "../../lib/echarts";
import { formatDateLabel } from "../../utils/format";
import { formatNumber } from "../../utils/formatNumber";
import { BlockEmpty, BlockLead, BlockNote } from "./blockShell";
import { datedChart } from "./performanceChart";
import { inWindow, roundScale, type DateWindow } from "./performanceSeries";

type HeatRun = { date: string; cost: number; temp: number | null };

function heatOption(runs: HeatRun[], window: DateWindow): EChartsOption {
  return {
    ...datedChart(window),
    yAxis: {
      type: "value",
      ...roundScale(0, Math.max(1, ...runs.map((r) => r.cost)), 3),
      ...AXIS_STYLE,
    },
    series: [
      {
        name: "暑さで上がった心拍",
        type: "scatter",
        symbolSize: 6,
        itemStyle: { color: METRIC_COLORS.heat_cost, opacity: 1 },
        data: runs.map((r) => ({
          value: [dayTime(r.date), r.cost],
          tip: `${formatDateLabel(r.date)} +${formatNumber(r.cost, 1)}bpm${
            r.temp != null ? `（${formatNumber(r.temp, 0)}°C）` : ""
          }`,
        })),
      },
    ],
  };
}

/** 暑さの影響: how many beats the heat added to each run, by the fitted model. */
export default function HeatEffectChart({
  data,
  window,
}: {
  data: HeatAdjustedTrend;
  window: DateWindow;
}) {
  const { points, status, coefficients } = data;
  const runs = useMemo(
    () =>
      inWindow(points ?? [], window).flatMap((p) =>
        p.heat_cost != null
          ? [{ date: p.date, cost: p.heat_cost, temp: p.temp_c }]
          : [],
      ),
    [points, window],
  );
  const option = useMemo(() => heatOption(runs, window), [runs, window]);

  if (status !== "ok" || coefficients == null || runs.length === 0) {
    return (
      <BlockEmpty message="暑さの影響を計算するには、ランの記録が足りません" />
    );
  }
  if (coefficients.beta_heat <= 0) {
    return (
      <BlockEmpty message="この記録では、暑いほど心拍が上がる関係は見られません" />
    );
  }
  const hottest = runs.reduce((a, b) => (b.cost > a.cost ? b : a));
  return (
    <div className="flex flex-col gap-3">
      <BlockLead>
        {formatNumber(coefficients.ref_temp_c, 0)}°Cを1°C超えるごとに、同じペースでの心拍が約{" "}
        <strong className="text-ink">
          {coefficients.beta_heat.toFixed(2)}bpm
        </strong>{" "}
        上がっています。
        {hottest.cost > 0 &&
          `一番大きかったのは ${shortDay(hottest.date)} の +${formatNumber(hottest.cost, 1)}bpm です。`}
      </BlockLead>
      <EChart
        option={option}
        ariaLabel="暑さで上がった心拍の推移グラフ"
        height={170}
      />
      <BlockNote>縦軸は、暑さで上がったと見積もった心拍（bpm）です。</BlockNote>
    </div>
  );
}
