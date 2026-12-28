import { longDate, weekdayName } from "../dates";
import Figure from "../figure/Figure";
import { BaseLine } from "../figure/marks";
import { linear, round } from "../figure/scale";
import type { FigureDay } from "./week";

const KM = { head: 12, top: 44, height: 92 };
const KM_BASE = KM.top + KM.height;
const HR_HEAD = KM_BASE + 66;
const HR = { top: HR_HEAD + 28, height: 34 };
const BOTTOM = HR.top + HR.height + 22;

/** One decimal, as in the table; a distance asked for in whole km stays so. */
function kmText(km: number): string {
  return Number.isInteger(km) ? String(km) : km.toFixed(1);
}

/**
 * The seven days on one axis (#1903): how far, against what was planned, and
 * under it the heart rate against the cap it was given.
 */
export default function WeekFigure({
  days,
  todayIso,
}: {
  days: FigureDay[];
  todayIso: string;
}) {
  const tallest = Math.max(1, ...days.flatMap((day) => [day.km, day.plannedKm]));
  const rates = days.flatMap((day) => [day.hr ?? [], day.cap ?? []].flat());
  const hasRates = days.some((day) => day.hr != null);
  const today = days.findIndex((day) => day.date === todayIso);
  const xOf = (index: number, width: number) =>
    ((index + 0.5) * width) / days.length;
  const planShown = days.some((day) => day.plannedKm > 0);
  const capShown = days.some((day) => day.cap != null);
  return (
    <Figure
      label="7日間の距離と心拍"
      height={hasRates ? BOTTOM : KM_BASE + 38}
      count={days.length}
      latest={today >= 0 ? today : days.length - 1}
      xOf={xOf}
      nameOf={(index) =>
        `${longDate(days[index].date)} ${weekdayName(days[index].date)}曜`
      }
      describe={(index) => days[index].parts.join("、")}
      detail={(index) =>
        days[index].parts.map((part, position) => (
          // eslint-disable-next-line react-x/no-array-index-key -- two runs can read alike
          <span key={position} className="nx-readout-part">
            {part}
          </span>
        ))
      }
      hint="押すとその日の値が出ます"
    >
      {({ width, picked }) => {
        const x = (index: number) => xOf(index, width);
        const barWidth = Math.min((width / days.length) * 0.56, 46);
        const kmY = linear([0, tallest], KM.top, KM.height);
        const low = Math.min(...rates);
        const high = Math.max(...rates);
        const hrY = linear([low - 2, high + 2], HR.top, HR.height);
        return (
          <>
            {picked != null && (
              <path
                d={`M${round(x(picked))} ${KM_BASE + 40}V${hasRates ? BOTTOM : KM_BASE + 40}`}
                className="nx-s-pick"
              />
            )}
            <text x={0} y={KM.head} className="nx-t-title">
              走った距離 km
            </text>
            {planShown && (
              <text x={width} y={KM.head} textAnchor="end" className="nx-t-tick">
                横線は予定の距離
              </text>
            )}
            {days.map(({ date, km, plannedKm, ahead }, index) => {
              const value = km > 0 ? km : plannedKm;
              if (value === 0) {
                return null;
              }
              const left = round(x(index) - barWidth / 2);
              const top = kmY(value);
              const mark = km > 0 && plannedKm > 0 ? kmY(plannedKm) : null;
              // The number stands clear of both the bar and the line.
              const head = Math.min(top, mark ?? top) - 7;
              return (
                <g key={date}>
                  <rect
                    x={left}
                    y={round(top)}
                    width={round(barWidth)}
                    height={round(KM_BASE - top)}
                    className={
                      km > 0
                        ? "nx-f-run"
                        : ahead
                          ? "nx-bar-ahead"
                          : "nx-bar-dropped"
                    }
                  />
                  {mark != null && (
                    <path
                      d={`M${round(left - 4)} ${round(mark)}h${round(barWidth + 8)}`}
                      className="nx-s-goal"
                    />
                  )}
                  <text
                    x={round(x(index))}
                    y={round(head)}
                    textAnchor="middle"
                    className={
                      km > 0 || ahead ? "nx-t-number nx-t-run" : "nx-t-label"
                    }
                  >
                    {km > 0 ? km.toFixed(1) : kmText(value)}
                  </text>
                </g>
              );
            })}
            <BaseLine y={KM_BASE} width={width} />
            {days.map(({ date }, index) => {
              const name =
                index === picked
                  ? "nx-t-today nx-t-run"
                  : index === today
                    ? "nx-t-today"
                    : "nx-t-tick";
              return (
                <g key={date}>
                  <text
                    x={round(x(index))}
                    y={KM_BASE + 17}
                    textAnchor="middle"
                    className={name}
                  >
                    {Number(date.slice(8, 10))}
                  </text>
                  <text
                    x={round(x(index))}
                    y={KM_BASE + 32}
                    textAnchor="middle"
                    className={name}
                  >
                    {weekdayName(date)}
                  </text>
                </g>
              );
            })}
            {hasRates && (
              <>
                <text x={0} y={HR_HEAD} className="nx-t-title nx-halo">
                  平均心拍
                </text>
                {capShown && (
                  <text
                    x={width}
                    y={HR_HEAD}
                    textAnchor="end"
                    className="nx-t-tick nx-halo"
                  >
                    横線は上限
                  </text>
                )}
                {days.map(({ date, hr, cap, hrOut }, index) => (
                  <g key={date}>
                    {cap != null && (
                      <path
                        d={`M${round(x(index) - barWidth / 2)} ${round(hrY(cap))}h${round(barWidth)}`}
                        className="nx-s-goal"
                      />
                    )}
                    {hr != null && (
                      <>
                        <circle
                          cx={round(x(index))}
                          cy={round(hrY(hr))}
                          r={4}
                          className={hrOut ? "nx-f-out" : "nx-f-run"}
                        />
                        <text
                          x={round(x(index))}
                          y={round(hrY(hr) + (hrOut ? -8 : 17))}
                          textAnchor="middle"
                          className={`nx-t-number nx-halo ${hrOut ? "nx-t-out" : ""}`}
                        >
                          {hr}
                        </text>
                      </>
                    )}
                  </g>
                ))}
              </>
            )}
          </>
        );
      }}
    </Figure>
  );
}
