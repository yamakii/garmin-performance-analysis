import { useMemo } from "react";
import type { Morning, NarratedWeek } from "../../api/trends";
import ChartKey from "../../components/ChartKey";
import EChart from "../../components/EChart";
import {
  BASELINE_BAND_COLOR,
  BASE_CHART_OPTION,
  CHART_FONT_FAMILY,
  INK_COLOR,
  THRESHOLD_LINE,
} from "../../components/chartTheme";
import { shortDay } from "../../components/timeAxis";
import type { EChartsOption } from "../../lib/echarts";
import { WEEKDAYS } from "../../utils/week";
import { addDays } from "../trends/performanceSeries";

const BAND_STYLE = {
  type: "line",
  stack: "band",
  symbol: "none",
  silent: true,
  lineStyle: { opacity: 0 },
} as const;

/** All seven days, so a morning without a record keeps its place. */
function sevenMornings(mornings: Morning[], start: string): Morning[] {
  const byDate = new Map(mornings.map((m) => [m.date, m]));
  return Array.from({ length: 7 }, (_, i) => addDays(start, i)).map(
    (date) =>
      byDate.get(date) ?? {
        date,
        resting_hr: null,
        hrv_overnight_ms: null,
        hrv_baseline_low: null,
        hrv_baseline_high: null,
      },
  );
}

function isBelowBand(m: Morning): boolean {
  return (
    m.hrv_overnight_ms != null &&
    m.hrv_baseline_low != null &&
    m.hrv_overnight_ms < m.hrv_baseline_low
  );
}

function hrvOption(days: Morning[]): EChartsOption {
  const values = days
    .flatMap((m) => [m.hrv_overnight_ms, m.hrv_baseline_low, m.hrv_baseline_high])
    .filter((value) => value != null);
  return {
    ...BASE_CHART_OPTION,
    // No side margins: the seven columns line up with the row of numbers below.
    grid: { left: 0, right: 0, top: 20, bottom: 24 },
    xAxis: { type: "category", data: days.map((m) => m.date), show: false },
    yAxis: {
      type: "value",
      show: false,
      min: Math.min(...values) - 5,
      max: Math.max(...values),
    },
    series: [
      {
        ...BAND_STYLE,
        // The y axis does not start at zero, so the stack must not either.
        stackStrategy: "all",
        data: days.map((m) => m.hrv_baseline_low),
      },
      {
        ...BAND_STYLE,
        stackStrategy: "all",
        areaStyle: { color: BASELINE_BAND_COLOR },
        data: days.map((m) =>
          m.hrv_baseline_low != null && m.hrv_baseline_high != null
            ? m.hrv_baseline_high - m.hrv_baseline_low
            : null,
        ),
      },
      {
        type: "line",
        symbol: "circle",
        symbolSize: 8,
        lineStyle: { color: INK_COLOR, width: 2 },
        data: days.map((m) => {
          const below = isBelowBand(m);
          const color = below ? THRESHOLD_LINE.warn : INK_COLOR;
          return {
            value: m.hrv_overnight_ms,
            itemStyle: { color },
            // Under a dip, where the line coming down does not cross it.
            label: { color, position: below ? "bottom" : "top" },
          };
        }),
        label: {
          show: true,
          fontFamily: CHART_FONT_FAMILY,
          fontSize: 13,
          formatter: ({ value }) => Number(value).toFixed(0),
        },
      },
    ],
  };
}

/** The week's mornings: overnight HRV on its band, resting HR in numbers. */
export default function MorningsChart({
  mornings,
  week,
}: {
  mornings: Morning[];
  week: NarratedWeek;
}) {
  const days = useMemo(
    () => sevenMornings(mornings, week.period_start),
    [mornings, week.period_start],
  );
  const option = useMemo(() => hrvOption(days), [days]);
  if (mornings.length === 0) {
    return <p className="text-sm text-ink-muted">朝の記録がありません</p>;
  }
  return (
    <div className="flex max-w-[720px] flex-col gap-2">
      <ChartKey
        items={[
          { mark: "line", color: INK_COLOR, label: "夜間の心拍変動（ms）" },
          { mark: "band", color: BASELINE_BAND_COLOR, label: "いつもの範囲" },
          { mark: "dot", color: THRESHOLD_LINE.warn, label: "範囲より低い" },
        ]}
      />
      {days.some((m) => m.hrv_overnight_ms != null) && (
        <EChart option={option} ariaLabel="夜間の心拍変動のグラフ" height={140} />
      )}
      <table className="w-full table-fixed text-center font-mono text-[13px]">
        <caption className="pb-1 text-left font-sans text-xs text-ink-muted">
          安静時心拍（bpm）
        </caption>
        <tbody>
          <tr className="text-[15px] text-ink">
            {days.map((m) => (
              <td key={m.date}>{m.resting_hr ?? "—"}</td>
            ))}
          </tr>
        </tbody>
        <tfoot>
          <tr className="text-xs text-ink-muted">
            {days.map((m) => (
              <th key={m.date} scope="col" className="pt-1 font-normal">
                {shortDay(m.date)}
                <span className="block">
                  {WEEKDAYS[new Date(`${m.date}T00:00:00Z`).getUTCDay()]}
                </span>
              </th>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
