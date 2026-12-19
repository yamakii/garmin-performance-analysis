import { useMemo } from "react";
import ChartKey from "../../components/ChartKey";
import Disclosure from "../../components/Disclosure";
import EChart from "../../components/EChart";
import {
  AXIS_STYLE,
  INK_COLOR,
  METRIC_COLORS,
  THRESHOLD_LINE,
} from "../../components/chartTheme";
import { dayTime, shortDay } from "../../components/timeAxis";
import type { EChartsOption } from "../../lib/echarts";
import type { DurabilityActivity } from "../../types";
import { formatDateLabel } from "../../utils/format";
import { formatSigned } from "../../utils/formatNumber";
import { BlockEmpty, BlockLead, BlockNote } from "./blockShell";
import { datedChart, hasLabelRoom } from "./performanceChart";
import { roundScale, type DateWindow } from "./performanceSeries";

/** Decoupling above this is a run that faded, in percent. */
export const FADE_LINE_PCT = 5;

/**
 * Average heart rate under which the number is only a reference: on a run with
 * long walks, pace and heart rate part for reasons other than fatigue.
 */
const REFERENCE_HR = 120;

/** Is this run's decoupling only a reference? */
export function isReference(run: DurabilityActivity): boolean {
  return run.avg_hr != null && run.avg_hr < REFERENCE_HR;
}

/** Area carries the distance, so the diameter goes with its square root. */
function dotSize(distanceKm: number): number {
  return Math.sqrt(distanceKm) * 2.5;
}

function fadeOption(
  runs: DurabilityActivity[],
  window: DateWindow,
): EChartsOption {
  const values = runs.map((r) => r.decoupling_pct);
  const longest = runs.reduce((a, b) => (b.distance_km > a.distance_km ? b : a));
  return {
    ...datedChart(window),
    yAxis: {
      type: "value",
      // Downwards is worse: the dots sink as the second half does.
      inverse: true,
      ...roundScale(
        Math.min(0, ...values),
        Math.max(FADE_LINE_PCT, ...values),
        3,
      ),
      ...AXIS_STYLE,
      axisLabel: { ...AXIS_STYLE.axisLabel, formatter: "{value}%" },
    },
    series: [
      {
        name: "後半の落ち",
        type: "scatter",
        data: runs.map((r) => {
          const color =
            r.decoupling_pct > FADE_LINE_PCT ? THRESHOLD_LINE.warn : INK_COLOR;
          const reference = isReference(r);
          return {
            value: [dayTime(r.activity_date), r.decoupling_pct],
            symbolSize: dotSize(r.distance_km),
            itemStyle: {
              opacity: 1,
              color: reference ? "transparent" : color,
              borderColor: color,
              borderWidth: reference ? 1.5 : 0,
            },
            tip: `${formatDateLabel(r.activity_date)} ${r.distance_km.toFixed(1)}km ${formatSigned(r.decoupling_pct)}%`,
            ...(r === longest &&
              hasLabelRoom(window) && {
              label: {
                show: true,
                position: "left" as const,
                color: INK_COLOR,
                formatter: `${r.distance_km.toFixed(1)}km`,
              },
            }),
          };
        }),
        markLine: {
          silent: true,
          symbol: "none",
          lineStyle: { color: THRESHOLD_LINE.warn, type: "dotted" },
          label: { show: false },
          data: [{ yAxis: FADE_LINE_PCT }],
        },
      },
    ],
  };
}

function contactOption(
  runs: { date: string; fade: number }[],
  window: DateWindow,
): EChartsOption {
  const values = runs.map((r) => r.fade);
  return {
    ...datedChart(window),
    yAxis: {
      type: "value",
      ...roundScale(Math.min(0, ...values), Math.max(0, ...values), 3),
      ...AXIS_STYLE,
      axisLabel: { ...AXIS_STYLE.axisLabel, formatter: "{value}%" },
    },
    series: [
      {
        name: "接地時間の変化",
        type: "scatter",
        symbolSize: 6,
        itemStyle: { color: METRIC_COLORS.ground_contact_time, opacity: 1 },
        data: runs.map((r) => ({
          value: [dayTime(r.date), r.fade],
          tip: `${formatDateLabel(r.date)} ${formatSigned(r.fade)}%`,
        })),
      },
    ],
  };
}

/**
 * 後半の落ち: how far pace and heart rate came apart in the second half of
 * every run of 10 km or more. Separate runs weeks apart are not one line, so
 * each is a dot, sized by its distance: 5% after 30 km is not 5% after 10.
 */
export default function DurabilityBlock({
  runs: allRuns,
  window,
}: {
  runs: DurabilityActivity[];
  window: DateWindow;
}) {
  const runs = useMemo(
    () =>
      allRuns.filter(
        (r) => r.activity_date >= window.from && r.activity_date <= window.to,
      ),
    [allRuns, window],
  );
  const contact = useMemo(
    () =>
      runs.flatMap((r) =>
        r.gct_fade_pct != null
          ? [{ date: r.activity_date, fade: r.gct_fade_pct }]
          : [],
      ),
    [runs],
  );
  const options = useMemo(
    () =>
      runs.length > 0
        ? {
            fade: fadeOption(runs, window),
            contact: contactOption(contact, window),
          }
        : null,
    [runs, contact, window],
  );
  const latest = runs[runs.length - 1];
  if (options == null || latest == null) {
    return <BlockEmpty message="この期間に10km以上のランがありません" />;
  }
  const judged = runs.filter((r) => !isReference(r));
  const faded = judged.filter((r) => r.decoupling_pct > FADE_LINE_PCT).length;
  return (
    <div className="flex flex-col gap-3">
      <BlockLead>
        直近の長いラン（{shortDay(latest.activity_date)}・
        {latest.distance_km.toFixed(1)}km）は{" "}
        <strong className="text-ink">
          {formatSigned(latest.decoupling_pct)}%
        </strong>{" "}
        {isReference(latest)
          ? "です（平均心拍が低いので参考値です）。"
          : latest.decoupling_pct > FADE_LINE_PCT
            ? "で、後半に落ちています。"
            : "で、最後まで保てています。"}
        {judged.length > 0 &&
          `参考を除く ${judged.length}本のうち、${FADE_LINE_PCT}%を超えたのは ${faded}本です。`}
      </BlockLead>
      <ChartKey
        items={[
          { mark: "dot", color: INK_COLOR, label: "保てた" },
          { mark: "dot", color: THRESHOLD_LINE.warn, label: "5%超" },
          {
            mark: "ring",
            color: INK_COLOR,
            label: `平均心拍${REFERENCE_HR}未満（参考）`,
          },
        ]}
      />
      <EChart
        option={options.fade}
        ariaLabel="長いランの後半の落ちのグラフ"
        height={230}
      />
      <BlockNote>
        円の大きさは距離です。下にあるほど、後半に心拍のわりにペースが落ちています。点線は目安の5%です。
      </BlockNote>
      {contact.length > 0 && (
        <Disclosure title="接地時間の変化を見る" lazy>
          <div className="flex flex-col gap-3">
            <EChart
              option={options.contact}
              ariaLabel="長いランの後半の接地時間の変化のグラフ"
              height={180}
            />
            <BlockNote>
              後半の接地時間が、前半より何%長くなったかです。上にあるほど、後半に足が地面に長く着いています。
            </BlockNote>
          </div>
        </Disclosure>
      )}
    </div>
  );
}
