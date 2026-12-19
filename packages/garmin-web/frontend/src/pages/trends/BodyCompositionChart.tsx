import { useMemo } from "react";
import type { TopLevelFormatterParams } from "echarts/types/dist/shared";
import ChartHeader from "../../components/ChartHeader";
import EChart from "../../components/EChart";
import {
  AXIS_STYLE,
  BASE_CHART_OPTION,
  INK_COLOR,
  METRIC_COLORS,
} from "../../components/chartTheme";
import { dateAxis, dayTime, shortDay } from "../../components/timeAxis";
import type { EChartsOption } from "../../lib/echarts";
import type { BodyCompositionTrend } from "../../types";
import { formatDateLabel } from "../../utils/format";
import { formatSigned } from "../../utils/formatNumber";
import {
  kgReadings,
  sharedSpanScales,
  type KgField,
  type KgReading,
} from "./bodyCompositionSeries";

interface Component {
  field: KgField;
  label: string;
  color: string;
  height: number;
}

const COMPONENTS: Component[] = [
  { field: "weight_kg", label: "体重", color: INK_COLOR, height: 160 },
  {
    field: "fat_mass",
    label: "体脂肪",
    color: METRIC_COLORS.fat_mass,
    height: 130,
  },
  {
    field: "lean_mass",
    label: "除脂肪",
    color: METRIC_COLORS.lean_mass,
    height: 130,
  },
];

/** Change from the first reading to the latest, or null with only one. */
function changeKg(readings: KgReading[]): number | null {
  return readings.length < 2
    ? null
    : readings[readings.length - 1].kg - readings[0].kg;
}

function componentOption(
  { label, color }: Component,
  readings: KgReading[],
  [min, max]: [number, number],
  window: { from: string; to: string },
): EChartsOption {
  return {
    ...BASE_CHART_OPTION,
    grid: { left: 40, right: 8, top: 12, bottom: 24 },
    tooltip: {
      trigger: "axis",
      formatter: (params: TopLevelFormatterParams) => {
        const first = Array.isArray(params) ? params[0] : params;
        const reading = readings[first?.dataIndex ?? -1];
        return reading == null
          ? ""
          : `${formatDateLabel(reading.date)}<br/>${label} ${reading.kg.toFixed(1)}kg`;
      },
    },
    xAxis: dateAxis(window.from, window.to, "month", 2),
    yAxis: {
      type: "value",
      min,
      max,
      interval: (max - min) / 2,
      ...AXIS_STYLE,
    },
    series: [
      {
        name: label,
        type: "line",
        symbol: "circle",
        symbolSize: 5,
        itemStyle: { color },
        // The dots are the weigh-ins; the line between them only joins days
        // nobody measured, so it is the fainter of the two.
        lineStyle: { color, width: 1.5, opacity: 0.5 },
        data: readings.map((r) => [dayTime(r.date), r.kg]),
      },
    ],
  };
}

/**
 * 体組成: weight, fat and lean mass, each in its own kilograms (#1768).
 *
 * One chart of changes from the first weigh-in hid what the runner weighs, and
 * a single odd first reading shifted the whole line. Three panels on real
 * dates show the kilograms, and one shared span keeps their slopes comparable.
 */
export default function BodyCompositionChart({
  data,
}: {
  data: BodyCompositionTrend;
}) {
  const { series, change } = data;

  const panels = useMemo(() => {
    const readings = COMPONENTS.map((c) => kgReadings(series, c.field));
    const scales = sharedSpanScales(readings);
    return COMPONENTS.flatMap((component, index) => {
      const scale = scales[index];
      return scale == null
        ? []
        : [
            {
              component,
              readings: readings[index],
              option: componentOption(component, readings[index], scale, {
                from: series[0].date,
                to: series[series.length - 1].date,
              }),
            },
          ];
    });
  }, [series]);

  if (panels.length === 0) {
    return (
      <p className="text-[15px] leading-[1.7] text-ink-muted">
        体組成の記録がないため、内訳を表示できません
      </p>
    );
  }

  const changes = panels.flatMap(({ component, readings }) => {
    const kg = changeKg(readings);
    return kg != null ? [{ label: component.label, from: readings[0].date, kg }] : [];
  });
  // The sentence dates the change once, so it only takes the components
  // measured since the same day; each panel's header dates its own.
  const since = changes[0]?.from;
  const told = changes.filter((c) => c.from === since);

  return (
    <div className="flex flex-col gap-4">
      {since != null && (
        <p className="text-[15px] leading-[1.7] text-ink-soft">
          {shortDay(since)} から
          {told.map(({ label, kg }, index) => (
            <span key={label}>
              {index > 0 && "、"}
              {label}{" "}
              <strong className="whitespace-nowrap text-ink">
                {formatSigned(kg)}kg
              </strong>
            </span>
          ))}{" "}
          です。
        </p>
      )}
      {change.muscle_loss_warning && (
        <p
          role="alert"
          className="rounded-md border border-bad-line bg-bad-tint px-4 py-3 text-sm text-status-bad"
        >
          除脂肪量の減少が大きめです。減量ペースを緩めてください
        </p>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-4 md:grid-cols-2">
        {panels.map(({ component, readings, option }) => {
          const kg = changeKg(readings);
          return (
            <div
              key={component.field}
              className={`flex min-w-0 flex-col gap-1 ${
                component.field === "weight_kg" ? "md:col-span-2" : ""
              }`}
            >
              <ChartHeader
                title={component.label}
                status={`${readings[readings.length - 1].kg.toFixed(1)}kg${
                  kg != null
                    ? `（${shortDay(readings[0].date)}から${formatSigned(kg)}）`
                    : ""
                }`}
              />
              <EChart
                option={option}
                ariaLabel={`${component.label}の推移グラフ`}
                height={component.height}
              />
            </div>
          );
        })}
      </div>
      {panels.length > 1 && (
        <p className="text-[13px] leading-[1.6] text-ink-muted">
          縦の幅は、どのグラフも同じ kg にそろえています。
        </p>
      )}
    </div>
  );
}
