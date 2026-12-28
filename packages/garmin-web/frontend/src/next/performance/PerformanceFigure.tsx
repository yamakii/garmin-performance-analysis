import type {
  EasyPacePoint,
  IntensityMonth,
  ObjectiveFitnessTrend,
  VolumeTrendPoint,
} from "../../api/trends";
import {
  monthlyPaces,
  paceMonthsBefore,
} from "../../pages/trends/performanceSeries";
import type { DurabilityActivity } from "../../types";
import { formatPaceValue } from "../../utils/format";
import { robustAxisBounds } from "../../utils/robustBounds";
import { shortDate, weekdayName } from "../dates";
import Figure from "../figure/Figure";
import { BaseLine, RowHead } from "../figure/marks";
import { brokenPath, linear, round, textWidth } from "../figure/scale";
import { Failed } from "../parts";
import { signed } from "../signed";
import {
  datedDay,
  barBox,
  columnName,
  columnOf,
  middle,
  onAxis,
  type MonthAxis,
} from "./axis";
import { ColumnTicks, Pick, PlotNote, Ruled, StepLine } from "./marks";
import {
  columnKm,
  distanceBars,
  easyOnAxis,
  FADE_LINE_PCT,
  hasFaded,
  isReference,
  runDays,
  stretches,
  valueOn,
  vdotReadings,
  zoneBars,
} from "./series";

/** What one row reads; a query fits. */
export interface Source<T> {
  data: T | undefined;
  error: Error | null;
  refetch: () => unknown;
}

interface PerformanceFigureProps {
  axis: MonthAxis;
  pace: Source<EasyPacePoint[]>;
  fitness: Source<ObjectiveFitnessTrend>;
  weeks: Source<VolumeTrendPoint[]>;
  months: Source<VolumeTrendPoint[]>;
  intensity: Source<IntensityMonth[]>;
  longRuns: Source<DurabilityActivity[]>;
  /** Every day with a run, and the race it was. */
  runDates: string[];
  races: Map<string, string>;
}

/** Baselines of the row titles, and the plots under them, from the top. */
const PACE = { head: 12, top: 30, height: 114 };
const VDOT = { head: 200, top: 216, height: 100 };
const KM = { head: 354, top: 370, height: 82 };
const ZONE = { head: 506, top: 528, height: 60 };
const FADE = { head: 628, top: 646, height: 84 };
const AXIS_Y = 756;
const PLOTS = [PACE, VDOT, KM, ZONE, FADE];

/** Smallest rise of the VDOT worth naming the run for. */
const VDOT_RISE = 0.3;

/** Served in decimals: 35.5 − 35.2 falls a hair short of 0.3. */
const ROUNDING = 1e-6;

/** Radius of a long run; the area carries the distance. */
function dotRadius(km: number): number {
  return Math.sqrt(km) * 0.95;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** Multiples of `step` inside [low, high]. */
function ticks([low, high]: [number, number], step: number): number[] {
  const first = Math.ceil(low / step);
  return Array.from(
    { length: Math.max(0, Math.floor(high / step) - first + 1) },
    (_, index) => (first + index) * step,
  );
}

function stateNote(source: Source<unknown>, isEmpty: boolean): string | null {
  if (source.error != null) {
    return "読み込めませんでした";
  }
  if (source.data === undefined) {
    return "読み込んでいます";
  }
  return isEmpty ? "この期間の記録はありません" : null;
}

/**
 * Five measures of one question on one month axis: the pace at the same heart
 * rate, the fitness of the best efforts, how much was run, how easily, and how
 * the long runs held. Reading straight down shows what went with what.
 *
 * A row that failed or is still loading says so in its own place.
 */
export default function PerformanceFigure({
  axis,
  pace,
  fitness,
  weeks,
  months,
  intensity,
  longRuns,
  runDates,
  races,
}: PerformanceFigureProps) {
  const easy = easyOnAxis(pace.data ?? [], axis);
  const medians = monthlyPaces(pace.data ?? []).filter(
    ({ month }) => month >= axis.from.slice(0, 7),
  );
  const vdot = stretches(vdotReadings(fitness.data?.objective_curve ?? []), axis);
  const garmin = stretches(fitness.data?.garmin_vo2max ?? [], axis);
  const distance: Source<VolumeTrendPoint[]> = axis.byYear ? months : weeks;
  const bars = distanceBars(weeks.data ?? [], months.data ?? [], axis);
  const totals = columnKm(months.data ?? [], axis);
  const zones = zoneBars(intensity.data ?? [], axis);
  const long = (longRuns.data ?? []).filter((run) =>
    onAxis(axis, run.activity_date.slice(0, 10)),
  );
  const days = runDays(
    axis,
    runDates,
    easy.map(({ date }) => date),
    (fitness.data?.objective_curve ?? []).map(({ date }) => date),
    long.map((run) => run.activity_date),
  );
  const columnWord = axis.byYear ? "年" : "月";

  const xOf = (index: number, width: number) =>
    middle(axis, days[index], days[index], width);

  const read = (day: string) => {
    const column = columnOf(axis, day);
    const bar = bars.find(({ from, to }) => from <= day && day <= to);
    const zone = zones.find(({ key }) => key === column?.key);
    const run = long.filter((r) => r.activity_date.slice(0, 10) === day);
    return {
      paces: easy.filter(({ date }) => date.slice(0, 10) === day),
      month: medians.find(({ month }) => day.startsWith(month)),
      vdot: valueOn(vdot, day),
      garmin: valueOn(garmin, day),
      bar,
      column,
      zone,
      // The longer one, should a day have two.
      long: run.sort((a, b) => b.distance_km - a.distance_km)[0],
    };
  };
  const barName = ({ from }: { from: string }) =>
    axis.byYear
      ? `${from.slice(0, 4)}年${Number(from.slice(5, 7))}月`
      : `${shortDate(from)}の週`;
  const paceText = (points: EasyPacePoint[]) =>
    points.map((p) => formatPaceValue(p.pace_at_hr140)).join("・");

  const describe = (index: number) => {
    const at = read(days[index]);
    return [
      `心拍140のペース ${at.paces.length > 0 ? paceText(at.paces) : "記録なし"}`,
      `VDOT ${at.vdot?.toFixed(1) ?? "記録なし"}`,
      ...(at.bar != null
        ? [`${barName(at.bar)}の距離 ${at.bar.km.toFixed(1)}km`]
        : []),
      ...(at.zone?.easyPct != null
        ? [`${columnName(at.zone.key)}のゆっくり走った割合 ${at.zone.easyPct.toFixed(0)}%`]
        : []),
      ...(at.long != null
        ? [
            `後半の落ち ${signed(at.long.decoupling_pct)}%${isReference(at.long) ? "（参考）" : ""}`,
          ]
        : []),
    ].join("、");
  };

  // Paces: faster is up. A few very slow runs would flatten the rest, so they
  // sit on the edge of the plot.
  const paceBounds = robustAxisBounds([
    ...easy.map((p) => p.pace_at_hr140),
    ...medians.map((m) => m.pace),
  ]) ?? { min: 360, max: 480 };
  const paceRange: [number, number] = [
    Math.min(paceBounds.min, ...medians.map((m) => m.pace)),
    Math.max(paceBounds.max, ...medians.map((m) => m.pace)),
  ];
  const paceUp = linear([-paceRange[1], -paceRange[0]], PACE.top, PACE.height - 5);
  const paceY = (value: number) =>
    paceUp(-clamp(value, paceRange[0], paceRange[1]));

  const levels = [...vdot, ...garmin].map(({ value }) => value);
  const vdotRange: [number, number] =
    levels.length > 0
      ? [Math.min(...levels) - 1, Math.max(...levels) + 1]
      : [30, 50];
  const vdotY = linear(vdotRange, VDOT.top, VDOT.height);

  const kmBase = KM.top + KM.height;
  const kmY = linear([0, Math.max(1, ...bars.map((bar) => bar.km))], KM.top, KM.height);
  const zoneBase = ZONE.top + ZONE.height;
  const zoneY = linear(
    [0, Math.max(1, ...zones.map((bar) => bar.easyHours + bar.hardHours))],
    ZONE.top,
    ZONE.height,
  );

  const judged = long.filter((run) => !isReference(run));
  const fadeRange: [number, number] = [
    Math.min(-2, ...judged.map((run) => run.decoupling_pct)) - 1,
    Math.max(FADE_LINE_PCT, ...judged.map((run) => run.decoupling_pct)) + 2,
  ];
  // Downwards is worse: the dots sink as the second half did.
  const fadeUp = linear([-fadeRange[1], -fadeRange[0]], FADE.top, FADE.height);
  const fadeY = (value: number) =>
    fadeUp(-clamp(value, fadeRange[0], fadeRange[1]));
  const worst = judged
    .filter(hasFaded)
    .reduce<DurabilityActivity | null>(
      (a, b) => (a == null || b.decoupling_pct > a.decoupling_pct ? b : a),
      null,
    );
  const rise = vdot
    .filter(
      (step, index) =>
        step.joined && step.value - vdot[index - 1].value >= VDOT_RISE - ROUNDING,
    )
    .at(-1);

  const paceState = stateNote(pace, easy.length === 0);
  const vdotState = stateNote(fitness, vdot.length + garmin.length === 0);
  const kmState = stateNote(distance, bars.every((bar) => bar.km === 0));
  const zoneState = stateNote(
    intensity,
    zones.every((bar) => bar.easyPct == null),
  );
  const fadeState =
    longRuns.data !== undefined && longRuns.error == null && long.length === 0
      ? "この期間に10km以上のランはありません"
      : stateNote(longRuns, false);

  const failures = [
    { label: "心拍140のペース", source: pace },
    { label: "VDOT", source: fitness },
    { label: "走った距離", source: distance },
    { label: "月の合計の距離", source: months },
    { label: "心拍ゾーンの時間", source: intensity },
    { label: "長いランの後半の落ち", source: longRuns },
  ].filter(
    ({ source }, index, all) =>
      source.error != null &&
      all.findIndex((other) => other.source === source) === index,
  );

  return (
    <>
      <Figure
        label="走力の推移"
        height={AXIS_Y + 22}
        count={days.length}
        xOf={xOf}
        nameOf={(index) => {
          const day = days[index];
          return `${datedDay(day, axis.today)} ${weekdayName(day)}曜`;
        }}
        describe={describe}
        detail={(index) => races.get(days[index])}
        hint="押すとその日のランの値が出ます"
      >
        {({ width, picked }) => {
          const at = picked == null ? null : read(days[picked]);
          const spot = (day: string) => middle(axis, day, day, width);
          const monthX = (month: string) =>
            middle(axis, `${month}-01`, `${month}-28`, width);
          const last = medians[medians.length - 1];
          const paceLine = medians.flatMap((median, index) => {
            const point = {
              x: monthX(median.month),
              y: paceY(median.pace),
            };
            // A month with too few runs breaks the line.
            const follows =
              index > 0 &&
              paceMonthsBefore(medians, median.month, 1) != null;
            return follows ? [point] : [null, point];
          });
          const lastX =
            last == null ? 0 : Math.min(width, monthX(last.month) + 14);
          const lastY =
            last == null ? 0 : Math.max(PACE.top + 8, paceY(last.pace) - 14);
          const halfYear =
            last == null || axis.byYear
              ? null
              : paceMonthsBefore(medians, last.month, 6);
          const riseX = rise == null ? 0 : spot(rise.from);
          const riseText =
            rise == null
              ? ""
              : `${races.get(rise.from) ?? shortDate(rise.from)}で${rise.value.toFixed(1)}`;
          const worstX = worst == null ? 0 : spot(worst.activity_date);
          const worstText =
            worst == null
              ? ""
              : `${races.get(worst.activity_date.slice(0, 10)) ?? `${axis.byYear ? `${worst.activity_date.slice(0, 4)}年` : ""}${shortDate(worst.activity_date)}`} ${worst.decoupling_pct.toFixed(1)}%落ちた`;
          const worstHalf = textWidth(worstText, 12) / 2;
          return (
            <>
              {picked != null && <Pick x={spot(days[picked])} plots={PLOTS} />}

              <RowHead
                y={PACE.head}
                width={width}
                title="心拍140で走ったペース"
                note={
                  at == null
                    ? "点は1本、線は月の真ん中"
                    : at.month != null
                      ? `${columnName(at.month.month)}の真ん中${formatPaceValue(at.month.pace)}`
                      : null
                }
                value={
                  at == null
                    ? null
                    : at.paces.length > 0
                      ? paceText(at.paces)
                      : "–"
                }
              />
              {paceState != null ? (
                <PlotNote plot={PACE} width={width}>
                  {paceState}
                </PlotNote>
              ) : (
                <Ruled
                  width={width}
                  rules={ticks(
                    paceRange,
                    paceRange[1] - paceRange[0] > 300 ? 120 : 60,
                  ).map((value) => ({
                    y: paceY(value),
                    label: formatPaceValue(value),
                  }))}
                  line={[
                    ...paceLine,
                    // The latest value, top and bottom: no label stands on it.
                    ...(last != null && at == null
                      ? [lastY - 13, lastY].flatMap((y) => [
                          null,
                          { x: lastX - 36, y },
                          { x: lastX, y },
                        ])
                      : []),
                  ]}
                  over={
<>
                  <path
                    d={brokenPath(paceLine)}
                    className="nx-s-run"
                  />
                  {medians
                    .filter(
                      (median) =>
                        paceMonthsBefore(medians, median.month, 1) == null &&
                        paceMonthsBefore(medians, median.month, -1) == null,
                    )
                    .map(({ month, pace: value }) => (
                      <circle
                        key={month}
                        cx={round(monthX(month))}
                        cy={round(paceY(value))}
                        r={2.2}
                        className="nx-f-run"
                      />
                    ))}
                  {last != null && (
                    <>
                      <circle
                        cx={round(monthX(last.month))}
                        cy={round(paceY(last.pace))}
                        r={4}
                        className="nx-f-run"
                      />
                      {at == null && (
                        <text
                          x={round(lastX)}
                          y={round(lastY)}
                          textAnchor="end"
                          className="nx-t-value nx-t-run nx-halo"
                        >
                          {formatPaceValue(last.pace)}
                        </text>
                      )}
                    </>
                  )}
                  {halfYear != null && at == null && (
                    <text
                      x={round(monthX(halfYear.month))}
                      y={round(paceY(halfYear.pace) - 11)}
                      textAnchor="middle"
                      className="nx-t-number nx-t-run nx-halo"
                    >
                      {formatPaceValue(halfYear.pace)}
                    </text>
                  )}
</>
}
                >
                  {easy.map((point, index) => (
                    <circle
                      // eslint-disable-next-line react-x/no-array-index-key -- two runs of one day can be equal
                      key={index}
                      cx={round(spot(point.date))}
                      cy={round(paceY(point.pace_at_hr140))}
                      r={at?.paces.includes(point) ? 4 : axis.byYear ? 1.2 : 2}
                      className={at?.paces.includes(point) ? "nx-f-ink" : "nx-f-past"}
                    />
                  ))}
                </Ruled>
              )}

              <ColumnTicks
                axis={axis}
                y={PACE.top + PACE.height}
                width={width}
              />

              <RowHead
                y={VDOT.head}
                width={width}
                title="VDOT"
                note={
                  at == null
                    ? "青は実走から、灰色はGarminの推定"
                    : at.garmin != null
                      ? `Garmin ${at.garmin.toFixed(0)}`
                      : null
                }
                value={at == null ? null : (at.vdot?.toFixed(1) ?? "–")}
              />
              {vdotState != null ? (
                <PlotNote plot={VDOT} width={width}>
                  {vdotState}
                </PlotNote>
              ) : (
                <Ruled
                  width={width}
                  rules={ticks(
                    vdotRange,
                    vdotRange[1] - vdotRange[0] > 14 ? 10 : 5,
                  ).map((value) => ({ y: vdotY(value), label: String(value) }))}
                  over={
<>
                  <StepLine
                    steps={garmin}
                    axis={axis}
                    width={width}
                    scale={vdotY}
                    className="nx-s-past"
                  />
                  <StepLine
                    steps={vdot}
                    axis={axis}
                    width={width}
                    scale={vdotY}
                    className="nx-s-run"
                  />
                  {at?.vdot != null && picked != null && (
                    <circle
                      cx={round(spot(days[picked]))}
                      cy={round(vdotY(at.vdot))}
                      r={4}
                      className="nx-f-run"
                    />
                  )}
                  {rise != null && at == null && !axis.byYear && (
                    <text
                      x={round(
                        riseX - 6 > textWidth(riseText, 12) ? riseX - 6 : riseX,
                      )}
                      y={round(
                        vdotY(rise.value) +
                          (riseX - 6 > textWidth(riseText, 12) ? 4 : -7),
                      )}
                      textAnchor={
                        riseX - 6 > textWidth(riseText, 12) ? "end" : "start"
                      }
                      className="nx-t-number nx-t-run nx-halo"
                    >
                      {riseText}
                    </text>
                  )}
</>
}
                />
              )}

              <RowHead
                y={KM.head}
                width={width}
                title="走った距離 km"
                note={
                  at == null
                    ? `棒は1${axis.byYear ? "か月" : "週間"}、数字は${columnWord}の合計`
                    : at.bar != null
                      ? barName(at.bar)
                      : null
                }
                value={at == null ? null : (at.bar?.km.toFixed(1) ?? "–")}
              />
              {kmState != null ? (
                <PlotNote plot={KM} width={width}>
                  {kmState}
                </PlotNote>
              ) : (
                <>
                  {bars
                    .filter((bar) => bar.km > 0)
                    .map((bar) => (
                      <rect
                        key={bar.from}
                        {...barBox(axis, bar.from, bar.to, width)}
                        y={round(kmY(bar.km))}
                        height={round(kmBase - kmY(bar.km))}
                        className={
                          at?.bar === bar
                            ? "nx-f-ink"
                            : bar.ongoing
                              ? "nx-f-run-soft"
                              : "nx-f-run"
                        }
                      />
                    ))}
                  {months.data !== undefined &&
                    axis.columns.map(({ key, from, to }, index) => (
                      <text
                        key={key}
                        x={round(middle(axis, from, to, width))}
                        y={kmBase + 16}
                        textAnchor="middle"
                        className="nx-t-number"
                      >
                        {totals[index].toFixed(0)}
                      </text>
                    ))}
                </>
              )}
              <BaseLine y={kmBase} width={width} />

              <RowHead
                y={ZONE.head}
                width={width}
                title="ゆっくり走った時間の割合"
                note={
                  at == null
                    ? "数字は%、棒の高さは時間"
                    : at.column != null
                      ? columnName(at.column.key)
                      : null
                }
                value={at == null ? null : (at.zone?.easyPct?.toFixed(0) ?? "–")}
                unit="%"
              />
              {zoneState != null ? (
                <PlotNote plot={ZONE} width={width}>
                  {zoneState}
                </PlotNote>
              ) : (
                zones.map((bar, index) => {
                  if (bar.easyPct == null) {
                    return null;
                  }
                  const { from, to } = axis.columns[index];
                  const center = middle(axis, from, to, width);
                  const barWidth = Math.min(
                    28,
                    (width / axis.columns.length) * 0.68,
                  );
                  const box = {
                    x: round(center - barWidth / 2),
                    width: round(barWidth),
                  };
                  const top = zoneY(bar.easyHours + bar.hardHours);
                  return (
                    <g key={bar.key}>
                      <rect
                        {...box}
                        y={round(top)}
                        height={round(zoneBase - top)}
                        className="nx-f-run-soft"
                      />
                      <rect
                        {...box}
                        y={round(zoneY(bar.hardHours))}
                        height={round(zoneBase - zoneY(bar.hardHours))}
                        className="nx-f-run"
                      />
                      <text
                        x={round(center)}
                        y={round(top - 5)}
                        textAnchor="middle"
                        className="nx-t-number"
                      >
                        {bar.easyPct.toFixed(0)}
                      </text>
                    </g>
                  );
                })
              )}
              <BaseLine y={zoneBase} width={width} />

              <RowHead
                y={FADE.head}
                width={width}
                title="長いランの後半の落ち"
                note={
                  at == null
                    ? "下ほど落ちた、円は距離"
                    : at.long == null
                      ? "10km以上のランなし"
                      : `${at.long.distance_km.toFixed(1)}km${isReference(at.long) ? "、参考" : ""}`
                }
                value={
                  at == null
                    ? null
                    : at.long == null
                      ? "–"
                      : signed(at.long.decoupling_pct)
                }
                unit={at?.long == null ? undefined : "%"}
                out={at?.long != null && hasFaded(at.long)}
              />
              {fadeState != null ? (
                <PlotNote plot={FADE} width={width}>
                  {fadeState}
                </PlotNote>
              ) : (
                <Ruled width={width} rules={[{ y: fadeY(0), label: "0%" }]}>
                  <path
                    d={`M0 ${round(fadeY(FADE_LINE_PCT))}H${width}`}
                    className="nx-s-limit"
                  />
                  <text
                    x={0}
                    y={round(fadeY(FADE_LINE_PCT) + 13)}
                    className="nx-t-tick nx-halo"
                  >
                    目安の{FADE_LINE_PCT}%
                  </text>
                  {long.map((run) => (
                    <circle
                      key={run.activity_id}
                      cx={round(spot(run.activity_date))}
                      cy={round(fadeY(run.decoupling_pct))}
                      r={round(dotRadius(run.distance_km))}
                      className={
                        isReference(run)
                          ? "nx-s-ring"
                          : hasFaded(run)
                            ? "nx-f-out"
                            : at?.long === run
                              ? "nx-f-ink"
                              : "nx-f-dot"
                      }
                    />
                  ))}
                  {worst != null && at == null && (
                    <text
                      // Under the lowest of the red dots, so it hides none.
                      x={round(clamp(worstX, worstHalf, width - worstHalf))}
                      y={round(
                        fadeY(worst.decoupling_pct) +
                          dotRadius(worst.distance_km) +
                          13,
                      )}
                      textAnchor="middle"
                      className="nx-t-number nx-t-out nx-halo"
                    >
                      {worstText}
                    </text>
                  )}
                </Ruled>
              )}
              <ColumnTicks axis={axis} y={AXIS_Y} width={width} />
            </>
          );
        }}
      </Figure>
      {failures.map(({ label, source }) => (
        <Failed
          key={label}
          label={label}
          onRetry={() => void source.refetch()}
        />
      ))}
    </>
  );
}
