import type { VolumeWeek } from "../../pages/trends/performanceSeries";
import { longDate, shortDate } from "../dates";
import Figure from "../figure/Figure";
import { BaseLine } from "../figure/marks";
import { linear, round } from "../figure/scale";
import { wholeKm } from "../km";

const PLOT = { top: 30, height: 92 };
const BASE = PLOT.top + PLOT.height;

/** The distance of the week, the last bar, beside the weeks that led up to it. */
export default function WeeksFigure({ weeks }: { weeks: VolumeWeek[] }) {
  const last = weeks.length - 1;
  const y = linear(
    [0, Math.max(1, ...weeks.map((week) => week.km))],
    PLOT.top,
    PLOT.height,
  );
  const xOf = (index: number, width: number) =>
    ((index + 0.5) * width) / weeks.length;
  const nameOf = (index: number) => `${longDate(weeks[index].start)}からの週`;
  const describe = (index: number) => `${weeks[index].km.toFixed(1)}km`;
  return (
    <Figure
      label="週の距離"
      height={BASE + 22}
      count={weeks.length}
      xOf={xOf}
      nameOf={nameOf}
      describe={describe}
      detail={describe}
      hint="1本が1週間、日付は週の始まり。押すとその週の値が出ます"
      backLabel="この週に戻す"
    >
      {({ width, picked }) => {
        const barWidth = Math.min((width / weeks.length) * 0.72, 56);
        return (
          <>
            {weeks.map(({ start, km }, index) => {
              const x = xOf(index, width);
              return (
                <g key={start}>
                  <rect
                    x={round(x - barWidth / 2)}
                    y={round(y(km))}
                    width={round(barWidth)}
                    height={round(BASE - y(km))}
                    className={index === last ? "nx-f-run" : "nx-f-run-soft"}
                  />
                  <text
                    x={round(x)}
                    y={round(y(km) - 7)}
                    textAnchor="middle"
                    className={
                      index === last ? "nx-t-value nx-t-run" : "nx-t-number"
                    }
                  >
                    {wholeKm(km)}
                  </text>
                  {/* Counted from the week being read, so it is always named. */}
                  {(picked == null
                    ? (last - index) % 2 === 0
                    : Math.abs(index - picked) % 2 === 0) && (
                    <text
                      x={round(x)}
                      y={BASE + 17}
                      textAnchor="middle"
                      className={
                        index === picked
                          ? "nx-t-today nx-t-run"
                          : index === last
                            ? "nx-t-today"
                            : "nx-t-tick"
                      }
                    >
                      {shortDate(start)}
                    </text>
                  )}
                </g>
              );
            })}
            <BaseLine y={BASE} width={width} />
            {picked != null && (
              <path
                d={`M${round(xOf(picked, width) - barWidth / 2)} ${BASE + 2}h${round(barWidth)}`}
                className="nx-s-target"
              />
            )}
          </>
        );
      }}
    </Figure>
  );
}
