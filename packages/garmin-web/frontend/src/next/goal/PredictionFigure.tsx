import type { GoalRace, RacePredictionPoint } from "../../types";
import { addDays, daysBetween, longDate, weekdayName } from "../dates";
import Figure from "../figure/Figure";
import { BaseLine, RowHead } from "../figure/marks";
import { linear, round, textWidth } from "../figure/scale";
import { lastRise, monthTicks, stretches, timeAxis } from "./predictionSeries";
import { clock, distanceName, gapToTarget, resultOf } from "./race";

const PLOT = { top: 40, height: 170 };
const BASE = PLOT.top + PLOT.height;
/** Closest a tick's label may come to the target's. */
const LABEL_GAP = 18;
/** Room the race date needs beside the readings; else it moves to the axis. */
const DATE_ROOM = 64;

/** "3時間58分" would not fit the axis; "4:30" does, and "50:00" under an hour. */
function tickLabel(seconds: number, step: number): string {
  return seconds >= 3600 && step % 60 === 0
    ? clock(seconds).slice(0, -3)
    : clock(seconds);
}

/**
 * The predicted time of the race over the year, against the target on the day
 * it is run. Faster is higher. While the prediction is behind, a dotted line
 * joins it to the target: the slope it takes to get there.
 */
export default function PredictionFigure({
  race,
  series,
  today,
  setBy,
  over,
  sourceOn,
}: {
  race: GoalRace;
  series: RacePredictionPoint[];
  today: string;
  /** The race whose run set the current level, by the day it was run. */
  setBy: string | null;
  over: boolean;
  /** The run the prediction of a day was worked out from. */
  sourceOn: (date: string) => string;
}) {
  const target = race.target_time_seconds;
  const day = race.race_date?.slice(0, 10) ?? null;
  const last = series.length - 1;
  const from = series[0].date;
  const end = over && day != null ? addDays(day, -1) : today;
  const until = day != null && day > end ? day : end;
  const span = Math.max(1, daysBetween(from, until));
  const levels = stretches(series, end);
  const newest = levels[levels.length - 1];
  const all = series.map((point) => point.predicted_time_seconds);
  const result = over ? (resultOf(race)?.seconds ?? null) : null;
  const { low, high, ticks } = timeAxis(
    [...all, target, result].filter((seconds) => seconds != null),
  );
  // Turned over: less time is higher.
  const scale = linear([-high, -low], PLOT.top, PLOT.height);
  const y = (seconds: number) => scale(-seconds);
  const at = (iso: string, width: number) =>
    4 + (daysBetween(from, iso) / span) * (width - 8);
  const rise = lastRise(series);
  const against = (index: number) => {
    if (target == null) {
      return "";
    }
    const gap = gapToTarget(series[index].predicted_time_seconds, target);
    return `${gap.lead}${gap.text}`;
  };

  return (
    <Figure
      label="予測タイムの推移"
      height={BASE + 24}
      count={series.length}
      xOf={(index, width) => at(series[index].date, width)}
      nameOf={(index) =>
        `${series[index].date.slice(0, 4) === today.slice(0, 4) ? "" : `${series[index].date.slice(0, 4)}年`}${longDate(series[index].date)} ${weekdayName(series[index].date)}曜`
      }
      detail={(index) => sourceOn(series[index].date)}
      describe={(index) =>
        `${clock(series[index].predicted_time_seconds)} ${against(index)}`
      }
      hint="上ほど速い。押すとその日の予測が出ます"
    >
      {({ width, picked }) => {
        const name = distanceName(race.distance_km);
        const shown = series[picked ?? last];
        const targetY = target == null ? null : y(target);
        const dot =
          picked == null
            ? { x: at(newest.to, width), y: y(newest.seconds) }
            : { x: at(shown.date, width), y: y(shown.predicted_time_seconds) };
        const behind = target != null && newest.seconds > target;
        const riseX = rise == null ? 0 : at(series[rise].date, width) - 6;
        const riseLabel = rise == null ? "" : longDate(series[rise].date);
        const level = rise == null ? 0 : y(series[rise].predicted_time_seconds);
        // Above its level, unless the target runs through the words there.
        const crossed =
          targetY != null && level - targetY > 0 && level - targetY < 24;
        const label =
          !crossed && setBy != null && textWidth(setBy, 12) < riseX - 90
            ? setBy
            : riseLabel;
        const dateOnAxis =
          day != null && at(day, width) - at(newest.to, width) < DATE_ROOM;
        return (
          <>
            <RowHead
              y={12}
              width={width}
              title={`${name == null ? "" : `${name}の`}予測タイム`}
              note={
                picked != null
                  ? against(picked)
                  : over
                    ? `${result == null ? "" : `記録${clock(result)}、`}前日の予測`
                    : null
              }
              value={clock(shown.predicted_time_seconds)}
            />
            {ticks.map((seconds) => (
              <g key={seconds}>
                <path
                  d={`M0 ${round(y(seconds))}H${width}`}
                  className="nx-s-rule"
                />
                {(targetY == null ||
                  Math.abs(y(seconds) - targetY) >= LABEL_GAP) && (
                  <text
                    x={0}
                    y={round(y(seconds) - 4)}
                    className="nx-t-tick nx-halo"
                  >
                    {tickLabel(seconds, ticks[1] - ticks[0] || 60)}
                  </text>
                )}
              </g>
            ))}
            {targetY != null && (
              <path
                d={`M0 ${round(targetY)}H${width}`}
                className="nx-s-target"
              />
            )}
            {!over && behind && day != null && targetY != null && day > newest.to && (
              <path
                d={`M${round(at(newest.to, width))} ${round(y(newest.seconds))}L${round(at(day, width))} ${round(targetY)}`}
                className="nx-s-guide"
              />
            )}
            <path
              d={levels
                .map((level, index) => {
                  const joined = levels[index - 1]?.to === level.from;
                  return `${joined ? "V" : `M${round(at(level.from, width))} `}${round(y(level.seconds))}H${round(at(level.to, width))}`;
                })
                .join("")}
              className="nx-s-line"
            />
            {targetY != null && target != null && (
              <text
                x={0}
                y={round(targetY - 6)}
                className="nx-t-number nx-t-run nx-halo"
              >
                目標{clock(target)}
              </text>
            )}
            {day != null && targetY != null && (
              <>
                <path
                  d={`M${round(at(day, width))} ${round(targetY - 9)}v18`}
                  className="nx-s-race"
                />
                <text
                  x={width}
                  y={dateOnAxis ? BASE + 18 : round(targetY + (behind ? -14 : 25))}
                  textAnchor="end"
                  className="nx-t-label nx-t-run nx-halo"
                >
                  {longDate(day)}
                </text>
              </>
            )}
            {picked == null && rise != null && riseX > 90 && (
              <text
                x={round(riseX)}
                y={round(crossed ? level + 14 : level - 5)}
                textAnchor="end"
                className="nx-t-number nx-halo"
              >
                {label}
              </text>
            )}
            {picked != null && (
              <path
                d={`M${round(dot.x)} ${PLOT.top - 14}V${BASE}`}
                className="nx-s-pick"
              />
            )}
            {result != null && day != null && (
              <circle
                cx={round(at(day, width))}
                cy={round(y(result))}
                r={4}
                className="nx-f-run"
              />
            )}
            {(picked != null || result == null) && (
              <circle
                cx={round(dot.x)}
                cy={round(dot.y)}
                r={4}
                className="nx-f-ink"
              />
            )}
            <BaseLine y={BASE} width={width} />
            {monthTicks(from, until, width / 48).map(({ day: offset, label: month }) => {
              const x = 4 + (offset / span) * (width - 8);
              return (
                x + textWidth(month, 12) <=
                  width + (dateOnAxis ? -DATE_ROOM : 4) && (
                  <g key={offset}>
                    <path d={`M${round(x)} ${BASE}v4`} className="nx-s-base" />
                    <text x={round(x)} y={BASE + 18} className="nx-t-label">
                      {month}
                    </text>
                  </g>
                )
              );
            })}
          </>
        );
      }}
    </Figure>
  );
}
