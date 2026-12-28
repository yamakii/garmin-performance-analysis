import { longDate, weekdayName } from "../dates";
import Figure from "../figure/Figure";
import { BaseLine, Line } from "../figure/marks";
import { linear, round } from "../figure/scale";
import { isBelowBand, type MorningDay } from "./mornings";

const KM_ROW = { plot: 38, height: 54, step: 126 };
const HRV_ROW = { plot: 34, height: 54, step: 128 };
const RHR_ROW = { plot: 34, height: 30, step: 84 };

/** A value lower than its neighbours is named under its dot, clear of the line. */
function isDip(values: (number | null)[], index: number): boolean {
  const value = values[index];
  const beside = [values[index - 1], values[index + 1]].filter(
    (other): other is number => other != null,
  );
  return (
    value != null &&
    beside.length > 0 &&
    value < beside.reduce((sum, other) => sum + other, 0) / beside.length
  );
}

function range(values: (number | null)[], air: number): [number, number] {
  const known = values.filter((value): value is number => value != null);
  return [Math.min(...known) - air, Math.max(...known) + air];
}

/** Readings of the seven mornings: a line, and every value written at its dot. */
function Readings({
  values,
  out = [],
  x,
  scale,
}: {
  values: (number | null)[];
  out?: boolean[];
  x: (index: number) => number;
  scale: (value: number) => number;
}) {
  return (
    <>
      <Line values={values} x={x} scale={scale} />
      {values.map((value, index) =>
        value == null ? null : (
          // eslint-disable-next-line react-x/no-array-index-key -- a day is its place in the week
          <g key={index}>
            <circle
              cx={round(x(index))}
              cy={round(scale(value))}
              r={4}
              className={out[index] ? "nx-f-out" : "nx-f-ink"}
            />
            <text
              x={round(x(index))}
              y={round(scale(value) + (isDip(values, index) ? 19 : -10))}
              textAnchor="middle"
              className={`nx-t-number nx-halo ${out[index] ? "nx-t-out" : ""}`}
            >
              {Math.round(value)}
            </text>
          </g>
        ),
      )}
    </>
  );
}

/**
 * The week's mornings under what was run (#1929): reading down and to the
 * right from a long run shows what the next morning was like.
 */
export default function MorningsFigure({
  days,
  awaitsKm = false,
}: {
  days: MorningDay[];
  /** Keeps the runs' row open, so that it does not push the page down later. */
  awaitsKm?: boolean;
}) {
  const hrv = days.map((day) => day.hrv_overnight_ms);
  const resting = days.map((day) => day.resting_hr);
  const hasKm = awaitsKm || days.some((day) => day.km > 0);
  const hasHrv = hrv.some((value) => value != null);
  const hasResting = resting.some((value) => value != null);

  const kmHead = 12;
  const hrvHead = kmHead + (hasKm ? KM_ROW.step : 0);
  const restingHead = hrvHead + (hasHrv ? HRV_ROW.step : 0);
  const bottom = restingHead + (hasResting ? RHR_ROW.step : 0);

  const tallest = Math.max(1, ...days.map((day) => day.km));
  const kmBase = kmHead + KM_ROW.plot + KM_ROW.height;
  const kmY = linear([0, tallest], kmHead + KM_ROW.plot, KM_ROW.height);
  const bands = days.flatMap((day) => [
    day.hrv_baseline_low,
    day.hrv_baseline_high,
  ]);
  const hrvY = linear(
    range([...hrv, ...bands], 1),
    hrvHead + HRV_ROW.plot,
    HRV_ROW.height,
  );
  const restingY = linear(
    range(resting, 1),
    restingHead + RHR_ROW.plot,
    RHR_ROW.height,
  );
  const xOf = (index: number, width: number) =>
    ((index + 0.5) * width) / days.length;

  const describe = (index: number) => {
    const day = days[index];
    return [
      day.hrv_overnight_ms == null
        ? "HRV 記録なし"
        : `HRV ${Math.round(day.hrv_overnight_ms)}ms`,
      ...(day.hrv_baseline_low != null && day.hrv_baseline_high != null
        ? [
            `いつもは${Math.round(day.hrv_baseline_low)}–${Math.round(day.hrv_baseline_high)}`,
          ]
        : []),
      `安静時心拍 ${day.resting_hr ?? "記録なし"}`,
      ...(day.km > 0 ? [`このあと${day.km.toFixed(1)}km`] : []),
    ];
  };

  return (
    <Figure
      label="7日間の朝の回復"
      height={bottom + 26}
      count={days.length}
      xOf={xOf}
      nameOf={(index) =>
        `${longDate(days[index].date)} ${weekdayName(days[index].date)}曜`
      }
      describe={(index) => describe(index).join("、")}
      detail={(index) =>
        describe(index).map((part) => (
          <span key={part} className="nx-readout-part">
            {part}
          </span>
        ))
      }
      hint="押すとその日の値が出ます"
      backLabel="7日間に戻す"
    >
      {({ width, picked }) => {
        const x = (index: number) => xOf(index, width);
        const column = width / days.length;
        const barWidth = Math.min(column * 0.56, 46);
        return (
          <>
            {/* Under the line of the picked day, which runs through it. */}
            {hasHrv &&
              days.map(
                ({ date, hrv_baseline_low: low, hrv_baseline_high: high }, index) =>
                  low == null || high == null ? null : (
                    <rect
                      key={date}
                      x={round(index * column)}
                      y={round(hrvY(high))}
                      // A hair wider, so no seam shows between two days.
                      width={round(column + (index < days.length - 1 ? 0.5 : 0))}
                      height={round(hrvY(low) - hrvY(high))}
                      className="nx-f-usual"
                    />
                  ),
                )}
            {picked != null && (
              <path
                d={[
                  ...(hasKm ? [[kmHead + 8, kmBase]] : []),
                  ...(hasHrv
                    ? [[hrvHead + 8, hrvHead + HRV_ROW.plot + HRV_ROW.height + 8]]
                    : []),
                  ...(hasResting ? [[restingHead + 8, bottom + 6]] : []),
                ]
                  .map(([from, to]) => `M${round(x(picked))} ${from}V${to}`)
                  .join("")}
                className="nx-s-pick"
              />
            )}
            {hasKm && (
              <>
                <text x={0} y={kmHead} className="nx-t-title">
                  走った距離 km
                </text>
                {days.map(({ date, km }, index) =>
                  km === 0 ? null : (
                    <g key={date}>
                      <rect
                        x={round(x(index) - barWidth / 2)}
                        y={round(kmY(km))}
                        width={round(barWidth)}
                        height={round(kmBase - kmY(km))}
                        className="nx-f-run"
                      />
                      <text
                        x={round(x(index))}
                        y={round(kmY(km) - 7)}
                        textAnchor="middle"
                        className="nx-t-number nx-t-run nx-halo"
                      >
                        {km.toFixed(1)}
                      </text>
                    </g>
                  ),
                )}
                <BaseLine y={kmBase} width={width} />
              </>
            )}
            {hasHrv && (
              <>
                <text x={0} y={hrvHead} className="nx-t-title nx-halo">
                  夜間のHRV ms
                </text>
                {bands.some((value) => value != null) && (
                  <text
                    x={width}
                    y={hrvHead}
                    textAnchor="end"
                    className="nx-t-tick nx-halo"
                  >
                    灰色の帯がいつもの範囲
                  </text>
                )}
                <Readings
                  values={hrv}
                  out={days.map(isBelowBand)}
                  x={x}
                  scale={hrvY}
                />
              </>
            )}
            {hasResting && (
              <>
                <text x={0} y={restingHead} className="nx-t-title nx-halo">
                  安静時心拍
                </text>
                <Readings values={resting} x={x} scale={restingY} />
              </>
            )}
            {days.map(({ date }, index) => (
              <text
                key={date}
                x={round(x(index))}
                y={bottom + 20}
                textAnchor="middle"
                className={
                  index === picked ? "nx-t-today nx-t-run" : "nx-t-tick"
                }
              >
                {Number(date.slice(8, 10))}
                {weekdayName(date)}
              </text>
            ))}
          </>
        );
      }}
    </Figure>
  );
}
