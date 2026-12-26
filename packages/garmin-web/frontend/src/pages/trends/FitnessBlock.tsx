import { useMemo } from "react";
import { useCriticalSpeed, usePhysiologyTrend } from "../../api/hooks";
import type { ObjectiveFitnessTrend } from "../../api/trends";
import ChartKey from "../../components/ChartKey";
import Disclosure from "../../components/Disclosure";
import EChart from "../../components/EChart";
import QueryBoundary from "../../components/QueryBoundary";
import {
  AXIS_STYLE,
  INK_COLOR,
  METRIC_COLORS,
  READING_DOT_COLOR,
} from "../../components/chartTheme";
import { dayTime, shortDay } from "../../components/timeAxis";
import type { EChartsOption } from "../../lib/echarts";
import { formatDateLabel } from "../../utils/format";
import { formatNumber } from "../../utils/formatNumber";
import { BlockEmpty, BlockLead, BlockNote } from "./blockShell";
import CriticalSpeedPanel from "./CriticalSpeedPanel";
import LactateThresholdTable from "./LactateThresholdTable";
import { datedChart, hasLabelRoom, type TipPoint } from "./performanceChart";
import {
  BEST_EFFORT_DAYS,
  inWindow,
  outsideRests,
  restSpans,
  roundScale,
  vdotSteps,
  type DateWindow,
  type RestSpan,
  type VdotStep,
} from "./performanceSeries";

const VDOT_COLOR = METRIC_COLORS.objective_vdot;

/** A line hides its points, so one with no line on either side gets a dot. */
const LONE_POINT = { symbol: "circle", symbolSize: 5 } as const;

/**
 * The steps as separate strokes: one along each value, one between two values.
 * ECharts skips points closer than two pixels, so on a single line a small
 * change of value turned the level stretch after it into a slope.
 *
 * Nothing is drawn over a rest: a level line through months without a run read
 * as fitness that was kept (#1874).
 */
function stepStrokes(
  steps: VdotStep[],
  end: string,
  rests: RestSpan[],
): (TipPoint | { value: [null, null] })[] {
  return steps.flatMap((step, index) => {
    const next = steps[index + 1];
    const until = dayTime(next?.date ?? end);
    const tip = `${formatDateLabel(step.date)} 実走からのVDOT ${step.vdot.toFixed(1)}`;
    const gap = { value: [null, null] as [null, null] };
    const rested = rests.some((r) => r.from < until && until <= r.to);
    return [
      ...outsideRests(dayTime(step.date), until, rests).flatMap(
        ([from, to]) => [
          {
            value: [from, step.vdot] as [number, number],
            tip,
            ...(from === to && LONE_POINT),
          },
          { value: [to, step.vdot] as [number, number], tip },
          gap,
        ],
      ),
      ...(next != null && !rested
        ? [
            { value: [until, step.vdot] as [number, number], tip: "" },
            { value: [until, next.vdot] as [number, number], tip: "" },
            gap,
          ]
        : []),
    ];
  });
}

/** "12/13 の10km区間で" — the stretch the value was measured over. */
function sourceText(step: VdotStep): string {
  return `${shortDay(step.date)} の${formatNumber(step.distanceKm, 1)}km区間で`;
}

function fitnessOption(
  steps: VdotStep[],
  garmin: { date: string; value: number }[],
  rests: { vdot: RestSpan[]; garmin: RestSpan[] },
  window: DateWindow,
): EChartsOption {
  const rises = steps.filter((s) => s.rose);
  const lastRise = rises[rises.length - 1];
  const point = (date: string, vdot: number, tip: string): TipPoint => ({
    value: [dayTime(date), vdot],
    tip,
  });
  const values = [...steps.map((s) => s.vdot), ...garmin.map((g) => g.value)];
  /** Is the line broken right before this reading? */
  const breaksAt = (g?: { date: string }) =>
    g != null && rests.garmin.some((r) => r.to === dayTime(g.date));
  return {
    ...datedChart(window),
    yAxis: {
      type: "value",
      ...roundScale(Math.min(...values), Math.max(...values), 3),
      ...AXIS_STYLE,
    },
    series: [
      {
        name: "Garmin VO2max",
        type: "line",
        symbol: "none",
        itemStyle: { color: READING_DOT_COLOR },
        lineStyle: { color: READING_DOT_COLOR, width: 1.5 },
        connectNulls: false,
        data: garmin.flatMap((g, index) => {
          const next = garmin[index + 1];
          const alone =
            (index === 0 || breaksAt(g)) && (next == null || breaksAt(next));
          return [
            ...(breaksAt(g) ? [{ value: [null, null] }] : []),
            {
              ...point(
                g.date,
                g.value,
                `${formatDateLabel(g.date)} Garmin VO2max ${formatNumber(g.value, 1)}`,
              ),
              ...(alone && LONE_POINT),
            },
          ];
        }),
      },
      {
        name: "実走からのVDOT",
        type: "line",
        symbol: "none",
        connectNulls: false,
        itemStyle: { color: VDOT_COLOR },
        lineStyle: { color: VDOT_COLOR, width: 2 },
        data: stepStrokes(steps, window.to, rests.vdot),
      },
      {
        name: "VDOTが上がったラン",
        type: "scatter",
        symbolSize: 8,
        itemStyle: { color: VDOT_COLOR, opacity: 1 },
        data: rises.map((s) => ({
          ...point(s.date, s.vdot, ""),
          ...(s === lastRise &&
            hasLabelRoom(window) && {
            label: {
              show: true,
              // Up and to the left: level with the dot it would sit on the
              // line once the whole record is shown.
              position: "top" as const,
              align: "right" as const,
              distance: 8,
              color: INK_COLOR,
              fontWeight: 600,
              formatter: `${shortDay(s.date)} ${s.vdot.toFixed(1)}`,
            },
          }),
        })),
      },
    ],
  };
}

/** The two slower measures of the same thing, fetched when asked for. */
function FitnessDetails() {
  const physiologyQuery = usePhysiologyTrend();
  const criticalSpeedQuery = useCriticalSpeed();
  return (
    <div className="flex flex-col gap-8">
      <QueryBoundary label="乳酸閾値" query={physiologyQuery}>
        {(data) => <LactateThresholdTable data={data.lactate_threshold} />}
      </QueryBoundary>
      <QueryBoundary label="クリティカルスピード" query={criticalSpeedQuery}>
        {(data) => <CriticalSpeedPanel data={data} />}
      </QueryBoundary>
    </div>
  );
}

/**
 * 走力: what the runner's own best efforts say, with the watch's estimate
 * behind it.
 *
 * The real-run VDOT holds its value for up to 90 days and then jumps, so it is
 * a step line, and only the jumps a run caused are marked: a fall is an old
 * best leaving the window, not a bad day.
 */
export default function FitnessBlock({
  data,
  window,
}: {
  data: ObjectiveFitnessTrend;
  window: DateWindow;
}) {
  const steps = useMemo(
    () => vdotSteps(data.objective_curve, window),
    [data.objective_curve, window],
  );
  const garmin = useMemo(
    () => inWindow(data.garmin_vo2max, window),
    [data.garmin_vo2max, window],
  );
  // Rests are looked for in the whole curve: one can reach into the window.
  const rests = useMemo(() => {
    const start = dayTime(window.from);
    const runDays = data.objective_curve
      .map((p) => p.date)
      .filter((date) => date <= window.to);
    const readingDays = garmin.map((g) => g.date);
    return {
      vdot: restSpans(runDays, window.to).filter((rest) => rest.to > start),
      // This line ends at its last reading, so nothing breaks after that.
      garmin: restSpans(readingDays, readingDays.at(-1) ?? window.to),
    };
  }, [data.objective_curve, garmin, window]);
  const option = useMemo(
    () =>
      steps.length > 0 || garmin.length > 0
        ? fitnessOption(steps, garmin, rests, window)
        : null,
    [steps, garmin, rests, window],
  );

  const last = steps[steps.length - 1];
  const watch = garmin[garmin.length - 1];
  return (
    <div className="flex flex-col gap-3">
      {option == null ? (
        <BlockEmpty message="この期間の記録がありません" />
      ) : (
        <>
          <BlockLead>
            {last != null && (
              <>
                {last.rose ? `${sourceText(last)} ` : "直近90日の走りでは "}
                <strong className="text-ink">{last.vdot.toFixed(1)}</strong>{" "}
                {last.rose ? "に上がりました。" : "です。"}
              </>
            )}
            {watch != null && (
              <>
                Garmin の VO2max は {formatNumber(watch.value, 1)}
                {last != null && watch.value > last.vdot
                  ? " で、実走より高めに出ています。"
                  : " です。"}
              </>
            )}
          </BlockLead>
          <ChartKey
            items={[
              { mark: "line", color: VDOT_COLOR, label: "実走からのVDOT" },
              { mark: "dot", color: VDOT_COLOR, label: "上がったラン" },
              {
                mark: "line",
                color: READING_DOT_COLOR,
                label: "Garmin VO2max",
              },
            ]}
          />
          <EChart
            option={option}
            ariaLabel="実走からのVDOTとGarmin VO2maxの推移グラフ"
            height={220}
          />
          <BlockNote>
            VDOT は直近90日の一番良い走りで決まるので、古い記録が期限を過ぎると下がります。
            {rests.vdot.length + rests.garmin.length > 0 &&
              `線の切れ目は、${BEST_EFFORT_DAYS}日を超えて記録が無い期間です。`}
          </BlockNote>
        </>
      )}
      <Disclosure title="乳酸閾値とクリティカルスピードを見る" lazy>
        <FitnessDetails />
      </Disclosure>
    </div>
  );
}
