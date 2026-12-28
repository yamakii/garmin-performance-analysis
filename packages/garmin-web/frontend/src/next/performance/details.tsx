import {
  useCriticalSpeed,
  useHeatAdjustedTrend,
  usePhysiologyTrend,
  useVolumeTrend,
} from "../../api/hooks";
import type {
  CriticalSpeedPoint,
  HeatAdjustedTrend,
  IntensityMonth,
  LactateThresholdPoint,
  VolumeTrendPoint,
} from "../../api/trends";
import { volumeWeeks } from "../../pages/trends/performanceSeries";
import type { DurabilityActivity } from "../../types";
import { formatPaceValue } from "../../utils/format";
import { formatNumber } from "../../utils/formatNumber";
import { addDays, daysBetween, longDate, shortDate } from "../dates";
import { brokenPath, round } from "../figure/scale";
import { Caption, Loaded, Prose } from "../parts";
import { signed } from "../signed";
import {
  barBox,
  columnName,
  datedDay,
  monthAxis,
  onAxis,
  yearOf,
  type MonthAxis,
} from "./axis";
import DetailFigure from "./DetailFigure";
import { monthBars, zoneBars } from "./series";

/** What opens under さらに詳しく. Each fetches what it needs when it opens. */

/**
 * Days the heat model is fitted on: under a year it has no summer to set
 * against a winter; over five years the API refuses.
 */
const HEAT_DAYS = { min: 366, max: 1825 };

/** Rows of the two tables; older estimates say nothing about today. */
const TABLE_ROWS = 6;

function MonthlyFigure({ data, today }: { data: VolumeTrendPoint[]; today: string }) {
  if (data.length === 0) {
    return <Prose>走った記録がまだありません。</Prose>;
  }
  const axis = monthAxis("all", today, `${data[0].bucket}-01`);
  const bars = monthBars(data, axis).map((bar) => ({
    ...bar,
    name: `${bar.from.slice(0, 4)}年${Number(bar.from.slice(5, 7))}月`,
    words: `${bar.km.toFixed(1)}km${bar.ongoing ? "（途中）" : ""}`,
  }));
  return (
    <DetailFigure
      label="月ごとの距離"
      axis={axis}
      items={bars}
      range={[0, Math.max(1, ...bars.map((bar) => bar.km))]}
      format={(value) => `${value}km`}
    >
      {({ width, y, base, picked }) =>
        bars.map(
          (bar, index) =>
            bar.km > 0 && (
              <rect
                key={bar.from}
                {...barBox(axis, bar.from, bar.to, width)}
                y={round(y(bar.km))}
                height={round(base - y(bar.km))}
                className={
                  index === picked
                    ? "nx-f-ink"
                    : bar.ongoing
                      ? "nx-f-run-soft"
                      : "nx-f-run"
                }
              />
            ),
        )
      }
    </DetailFigure>
  );
}

export function MonthlyDistance({ today }: { today: string }) {
  const query = useVolumeTrend("month");
  return (
    <Loaded label="月ごとの距離" query={query}>
      {(data) => <MonthlyFigure data={data} today={today} />}
    </Loaded>
  );
}

/** Each week against the mean of the four that end with it. */
export function WeeklyDistance({
  data,
  axis,
}: {
  data: VolumeTrendPoint[];
  axis: MonthAxis;
}) {
  const weeks = volumeWeeks(data, axis.today)
    .map((week) => ({
      ...week,
      from: week.start,
      to: addDays(week.start, 6),
      name: `${yearOf(week.start, axis.today)}${shortDate(week.start)}の週`,
      words: `${week.km.toFixed(1)}km${
        week.ongoing
          ? "（途中）"
          : week.mean != null
            ? `、4週の平均${week.mean.toFixed(1)}km`
            : ""
      }`,
    }))
    .filter(({ to }) => to >= axis.from);
  if (weeks.length === 0) {
    return <Prose>この期間に走った記録がありません。</Prose>;
  }
  return (
    <>
      <DetailFigure
        label="週の距離と4週の平均"
        axis={axis}
        items={weeks}
        range={[0, Math.max(1, ...weeks.map((week) => week.km))]}
        format={(value) => `${value}km`}
      >
        {({ width, y, base, x, picked }) => (
          <>
            {weeks.map(
              (week, index) =>
                week.km > 0 && (
                  <rect
                    key={week.start}
                    {...barBox(axis, week.from, week.to, width)}
                    y={round(y(week.km))}
                    height={round(base - y(week.km))}
                    className={index === picked ? "nx-f-run" : "nx-f-run-soft"}
                  />
                ),
            )}
            <path
              d={brokenPath(
                weeks.map((week) =>
                  week.mean == null ? null : { x: x(week), y: y(week.mean) },
                ),
              )}
              className="nx-s-line"
            />
          </>
        )}
      </DetailFigure>
      <Caption>棒は1週間の距離、線はその週までの4週の平均です。</Caption>
    </>
  );
}

function HeatFigure({ data, axis }: { data: HeatAdjustedTrend; axis: MonthAxis }) {
  const { status, coefficients, points } = data;
  const runs = (points ?? []).flatMap((point) => {
    const day = point.date.slice(0, 10);
    return point.heat_cost == null || !onAxis(axis, day)
      ? []
      : [
          {
            from: day,
            to: day,
            cost: point.heat_cost,
            words: `+${formatNumber(point.heat_cost, 1)}拍${
              point.temp_c == null ? "" : `（${formatNumber(point.temp_c, 0)}℃）`
            }`,
          },
        ];
  });
  if (status !== "ok" || coefficients == null || runs.length === 0) {
    return <Prose>暑さの影響を計算するには、ランの記録が足りません。</Prose>;
  }
  if (coefficients.beta_heat <= 0) {
    return (
      <Prose>この記録では、暑いほど心拍が上がる関係は見られません。</Prose>
    );
  }
  const hottest = runs.reduce((a, b) => (b.cost > a.cost ? b : a));
  return (
    <>
      <Prose>
        {formatNumber(coefficients.ref_temp_c, 0)}℃を1℃超えるごとに、同じペースでの心拍が約
        {coefficients.beta_heat.toFixed(2)}拍上がっています。
        {hottest.cost > 0 &&
          `この期間でいちばん大きかったのは${datedDay(hottest.from, axis.today)}の${hottest.words}です。`}
      </Prose>
      <DetailFigure
        label="暑さで上がった心拍"
        axis={axis}
        items={runs}
        range={[0, Math.max(1, hottest.cost * 1.05)]}
        format={(value) => `+${value}拍`}
      >
        {({ y, x, picked }) =>
          runs.map((run, index) => (
            <circle
              // eslint-disable-next-line react-x/no-array-index-key -- two runs can share a day
              key={index}
              cx={round(x(run))}
              cy={round(y(run.cost))}
              r={index === picked ? 4 : 2}
              className={index === picked ? "nx-f-ink" : "nx-f-dot"}
            />
          ))
        }
      </DetailFigure>
      <Caption>暑さで上がったと見積もった、1分あたりの心拍です。</Caption>
    </>
  );
}

export function Heat({ axis }: { axis: MonthAxis }) {
  const days = daysBetween(axis.from, axis.today);
  const query = useHeatAdjustedTrend(
    Math.min(HEAT_DAYS.max, Math.max(HEAT_DAYS.min, days)),
  );
  return (
    <Loaded label="暑さの影響" query={query}>
      {(data) => <HeatFigure data={data} axis={axis} />}
    </Loaded>
  );
}

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <table className="nx-table">
      <thead>
        <tr>
          {head.map((name) => (
            <th key={name} scope="col">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, ...cells]) => (
          <tr key={`${name}-${cells.join()}`}>
            <th scope="row">{name}</th>
            {cells.map((cell, index) => (
              <td key={head[index + 1]}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ThresholdTable({ data }: { data: LactateThresholdPoint[] }) {
  // An estimate stays attached to every run after it: keep each one once.
  const distinct = new Map(
    data.map((point) => [
      `${point.date}-${point.heart_rate}-${point.speed_mps}`,
      point,
    ]),
  );
  const estimates = [...distinct.values()].slice(-TABLE_ROWS).reverse();
  return estimates.length === 0 ? (
    <Prose>乳酸閾値の推定はまだありません。</Prose>
  ) : (
    <>
      <Table
        head={["乳酸閾値を推定した日", "心拍", "ペース"]}
        rows={estimates.map((point) => [
          `${point.date.slice(0, 4)}年${longDate(point.date)}`,
          point.heart_rate == null ? "–" : String(point.heart_rate),
          point.speed_mps != null && point.speed_mps > 0
            ? formatPaceValue(1000 / point.speed_mps)
            : "–",
        ])}
      />
      <Caption>Garminの推定で、1時間ほど保てる強度の目安です。</Caption>
    </>
  );
}

/** "2026-Q4" → "2026年10–12月" */
function quarterName(quarter: string): string {
  const match = /^(\d{4})-?Q([1-4])$/.exec(quarter);
  if (match == null) {
    return quarter;
  }
  const last = Number(match[2]) * 3;
  return `${match[1]}年${last - 2}–${last}月`;
}

function CriticalSpeedTable({ data }: { data: CriticalSpeedPoint[] }) {
  return data.length === 0 ? (
    <Prose>クリティカルスピードを計算できる記録がまだありません。</Prose>
  ) : (
    <>
      <Table
        head={["クリティカルスピード", "区間の数", "当てはまり", "ペース"]}
        rows={data
          .slice(-TABLE_ROWS)
          .reverse()
          .map((row) => [
            quarterName(row.quarter),
            String(row.n),
            row.r_squared.toFixed(4),
            formatPaceValue(row.cs_pace_sec_per_km),
          ])}
      />
      <Caption>
        3か月ごとの速い区間（2・5・10km）から計算した、閾値に近いペースの目安です。当てはまり（R²）は1に近いほど、計算の線に区間がよく乗っています。短い全力走が無いので、無酸素の能力は分かりません。
      </Caption>
    </>
  );
}

export function Thresholds() {
  const physiology = usePhysiologyTrend();
  const criticalSpeed = useCriticalSpeed();
  return (
    <>
      <Loaded label="乳酸閾値" query={physiology}>
        {(data) => <ThresholdTable data={data.lactate_threshold} />}
      </Loaded>
      <Loaded label="クリティカルスピード" query={criticalSpeed}>
        {(data) => <CriticalSpeedTable data={data} />}
      </Loaded>
    </>
  );
}

const ZONES = [
  { name: "Z1以下", className: "nx-f-zone-a" },
  { name: "Z2", className: "nx-f-zone-b" },
  { name: "Z3", className: "nx-f-zone-c" },
  { name: "Z4", className: "nx-f-zone-d" },
  { name: "Z5", className: "nx-f-zone-e" },
];

/** Hours in each of the five zones, one bar per column. */
export function Zones({ data, axis }: { data: IntensityMonth[]; axis: MonthAxis }) {
  const bars = zoneBars(data, axis).flatMap((bar, index) => {
    if (bar.easyPct == null) {
      return [];
    }
    const { from, to } = axis.columns[index];
    return [
      {
        ...bar,
        from,
        to,
        name: `${columnName(bar.key)}${axis.today.startsWith(bar.key) ? "（途中）" : ""}`,
        words: ZONES.map(
          ({ name }, zone) => `${name} ${bar.zoneHours[zone].toFixed(1)}`,
        ).join("、"),
        hours: bar.easyHours + bar.hardHours,
      },
    ];
  });
  if (bars.length === 0) {
    return <Prose>この期間の心拍ゾーンの記録がありません。</Prose>;
  }
  return (
    <>
      <ul className="nx-key">
        {ZONES.map(({ name, className }) => (
          <li key={name}>
            <svg width={12} height={12} aria-hidden="true">
              <rect width={12} height={12} className={className} />
            </svg>
            {name}
          </li>
        ))}
      </ul>
      <DetailFigure
        label="心拍ゾーンごとの時間"
        axis={axis}
        items={bars}
        range={[0, Math.max(...bars.map((bar) => bar.hours))]}
        format={(value) => `${value}時間`}
      >
        {({ width, y, x, picked }) => {
          const barWidth = Math.min(28, (width / axis.columns.length) * 0.68);
          return (
            <>
              {bars.map((bar, index) => {
                let below = 0;
                return (
                  <g key={bar.key}>
                    {ZONES.map(({ name, className }, zone) => {
                      const from = below;
                      below += bar.zoneHours[zone];
                      return (
                        <rect
                          key={name}
                          x={round(x(bar) - barWidth / 2)}
                          y={round(y(below))}
                          width={round(barWidth)}
                          height={round(y(from) - y(below))}
                          className={className}
                        />
                      );
                    })}
                    {index === picked && (
                      <rect
                        x={round(x(bar) - barWidth / 2 - 2)}
                        y={round(y(bar.hours) - 2)}
                        width={round(barWidth + 4)}
                        height={round(y(0) - y(bar.hours) + 2)}
                        className="nx-s-pick"
                      />
                    )}
                  </g>
                );
              })}
            </>
          );
        }}
      </DetailFigure>
      <Caption>数字は時間です。Z1以下には、Z1に届かない時間も入っています。</Caption>
    </>
  );
}

/** How much longer the feet stayed down in the second half of a long run. */
export function ContactFade({
  runs,
  axis,
}: {
  runs: DurabilityActivity[];
  axis: MonthAxis;
}) {
  const items = runs.flatMap((run) => {
    const day = run.activity_date.slice(0, 10);
    return run.gct_fade_pct == null || !onAxis(axis, day)
      ? []
      : [
          {
            from: day,
            to: day,
            value: run.gct_fade_pct,
            words: `${signed(run.gct_fade_pct)}%（${run.distance_km.toFixed(1)}km）`,
          },
        ];
  });
  if (items.length === 0) {
    return <Prose>この期間に、接地時間を測った10km以上のランがありません。</Prose>;
  }
  const values = items.map((item) => item.value);
  return (
    <>
      <DetailFigure
        label="長いランの後半の接地時間"
        axis={axis}
        items={items}
        range={[Math.min(0, ...values) - 0.5, Math.max(0, ...values) + 0.5]}
        format={(value) => 
          value === 0
            ? "0%"
            : `${signed(value, Number.isInteger(value) ? 0 : 1)}%`
        }
      >
        {({ width, y, x, picked }) => (
          <>
            <path d={`M0 ${round(y(0))}H${width}`} className="nx-s-zero" />
            {items.map((item, index) => (
              <circle
                // eslint-disable-next-line react-x/no-array-index-key -- two runs can share a day
                key={index}
                cx={round(x(item))}
                cy={round(y(item.value))}
                r={index === picked ? 4 : 2.4}
                className={index === picked ? "nx-f-ink" : "nx-f-dot"}
              />
            ))}
          </>
        )}
      </DetailFigure>
      <Caption>
        後半の接地時間が、前半より何%長くなったかです。上にあるほど、後半に足が地面に長く着いています。
      </Caption>
    </>
  );
}
