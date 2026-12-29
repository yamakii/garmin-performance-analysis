import type { DailyWellness } from "../../types";
import { longDate, shortDate, weekdayName } from "../dates";
import Figure from "../figure/Figure";
import { BaseLine, Dots, Line, RowHead, UsualBand } from "../figure/marks";
import { linear, round, textWidth, weekMeans } from "../figure/scale";
import { wholeKm } from "../km";
import { bandText, redDays, type MetricReading } from "./reading";
import { LOAD_BAND } from "./sentences";
import type { FigureEvent, WeekSpan } from "./weeks";

interface ConditionFigureProps {
  days: DailyWellness[];
  readings: MetricReading[];
  weeks: WeekSpan[];
  events: FigureEvent[];
}

/** Baselines of the row titles, and the plots under them, from the top. */
const KM = { head: 12, top: 34, height: 66 };
const LOAD = { head: 148, top: 168, height: 40 };
const SLEEP = { head: 238, top: 252, height: 42 };
const FIRST_METRIC = 326;
const METRIC_STEP = 104;
const METRIC_HEIGHT = 60;

/** First line of the event names, under the dates. */
const EVENTS_BELOW = 36;

const OUT_WORDS = { high: "より高い", low: "より低い" };

/** The month is written on the first label and where it changes. */
function dayLabel(iso: string, previous: string | null): string {
  return previous?.slice(5, 7) === iso.slice(5, 7)
    ? String(Number(iso.slice(8, 10)))
    : shortDate(iso);
}

/** The first day of each week and, at its right end, the latest day. */
function DayTicks({
  days,
  y,
  width,
}: {
  days: DailyWellness[];
  y: number;
  width: number;
}) {
  const latest = days[days.length - 1].date;
  const weekStarts = days.flatMap(({ date }, index) =>
    index % 7 === 0 ? [{ date, x: (index * width) / days.length }] : [],
  );
  return (
    <>
      {weekStarts.map(({ date, x }, index) =>
        // The latest day needs the room at the right end.
        x > width - 40 ? null : (
          <text key={date} x={round(x)} y={y} className="nx-t-tick">
            {dayLabel(date, weekStarts[index - 1]?.date ?? null)}
          </text>
        ),
      )}
      <text x={width} y={y} textAnchor="end" className="nx-t-today">
        {dayLabel(latest, weekStarts[weekStarts.length - 1].date)}
      </text>
    </>
  );
}

function hours(seconds: number | null): number | null {
  return seconds == null ? null : seconds / 3600;
}

/** Value range of a metric's plot: its readings and its band, with some air. */
function extent({ key, values, band }: MetricReading): [number, number] {
  if (key === "readiness") {
    return [0, 100];
  }
  const all = [
    ...values.filter((value): value is number => value != null),
    ...(band ?? []),
  ];
  return all.length === 0 ? [0, 1] : [Math.min(...all) - 1, Math.max(...all) + 1];
}

/** Position of the largest (or smallest) value; -1 when nothing was recorded. */
function extremeAt(values: (number | null)[], side: "max" | "min"): number {
  return values.reduce<number>((best, value, index) => {
    const other = values[best] ?? null;
    if (value == null) {
      return best;
    }
    const wins =
      other == null || (side === "max" ? value > other : value < other);
    return wins ? index : best;
  }, -1);
}

/** Tallest of the bars a label over `index` would stand on. */
function tallestNear(values: (number | null)[], index: number): number {
  return Math.max(
    ...values.slice(Math.max(0, index - 3), index + 4).map((v) => v ?? 0),
  );
}

/** A vertical at `x` through the plots only, so it never crosses their titles. */
function through(x: number, plots: { top: number; height: number }[]): string {
  return plots
    .map(({ top, height }) => `M${round(x)} ${top - 2}v${height + 4}`)
    .join("");
}

/** Guide labels, pushed to the next line where two would touch. */
function placedEvents(
  events: FigureEvent[],
  x: (index: number) => number,
  width: number,
) {
  /** Right end of the last label on each line. */
  const ends: number[] = [];
  return events.map((event) => {
    const size = textWidth(event.label, 12);
    const left = Math.min(Math.max(x(event.index) - size / 2, 0), width - size);
    const free = ends.findIndex((end) => left > end + 8);
    const row = free === -1 ? ends.length : free;
    ends[row] = left + size;
    return { ...event, left, row };
  });
}

/**
 * Eight weeks of the body on one day axis: what was run, what it did to the
 * load, and the four readings of each morning. Reading straight down from a
 * long run or a race shows what followed it.
 */
export default function ConditionFigure({
  days,
  readings,
  weeks,
  events,
}: ConditionFigureProps) {
  const latest = days.length - 1;
  const sleep = days.map((day) => hours(day.sleep_seconds));
  const shortest = extremeAt(sleep, "min");
  const metricHead = (row: number) => FIRST_METRIC + row * METRIC_STEP;
  const bottom = metricHead(readings.length - 1) + 10 + METRIC_HEIGHT;

  const weekAt = (index: number) =>
    weeks.find((week) => week.first <= index && index <= week.last) ?? null;
  const xOf = (index: number, width: number) =>
    ((index + 0.5) * width) / days.length;

  const plots = [
    KM,
    ...(weeks.length > 0 ? [LOAD] : []),
    SLEEP,
    ...readings.map((_, row) => ({
      top: metricHead(row) + 10,
      height: METRIC_HEIGHT,
    })),
  ];

  const describe = (index: number) => {
    const week = weekAt(index);
    const parts = [
      ...(week == null
        ? []
        : [
            `週の距離 ${week.km.toFixed(1)}km`,
            `ACWR ${week.acwr?.toFixed(2) ?? "記録なし"}`,
          ]),
      `睡眠 ${sleep[index] == null ? "記録なし" : `${sleep[index].toFixed(1)}時間`}`,
      ...readings.map(
        ({ label, values, unit = "" }) =>
          `${label} ${values[index] == null ? "記録なし" : `${Math.round(values[index])}${unit}`}`,
      ),
    ];
    return parts.join("、");
  };

  return (
    <Figure
      label="体調の8週間"
      height={(width) =>
        placedEvents(events, (index) => xOf(index, width), width).reduce(
          (tallest, { row }) => Math.max(tallest, bottom + EVENTS_BELOW + 5 + row * 16),
          bottom + 22,
        )
      }
      count={days.length}
      xOf={xOf}
      nameOf={(index) =>
        `${longDate(days[index].date)} ${weekdayName(days[index].date)}曜`
      }
      describe={describe}
      hint="灰色の帯がいつもの範囲。押すとその日の値が出ます"
    >
      {({ width, picked }) => {
        const at = picked ?? latest;
        const x = (index: number) => xOf(index, width);
        const step = width / days.length;
        const week = weekAt(at);
        const kmY = linear(
          [0, Math.max(1, ...weeks.map((w) => w.km))],
          KM.top,
          KM.height,
        );
        const ratios = weeks.map((w) => w.acwr);
        const highest = extremeAt(ratios, "max");
        const highestText = ratios[highest]?.toFixed(2) ?? "";
        const highestX = highest < 0 ? 0 : x(weeks[highest].last);
        // Early in a week the highest can sit against the right edge.
        const highestLeft = highestX + 6 + textWidth(highestText, 11) > width;
        const loadY = linear(
          [0.3, Math.max(1.85, ...ratios.map((value) => value ?? 0))],
          LOAD.top,
          LOAD.height,
        );
        const sleepY = linear(
          [0, Math.max(10, ...sleep.map((value) => value ?? 0))],
          SLEEP.top,
          SLEEP.height,
        );
        const loadOut = (value: number | null) =>
          value != null && value > LOAD_BAND[1];
        const kmBase = KM.top + KM.height;
        const sleepBase = SLEEP.top + SLEEP.height;
        return (
          <>
            {events.map(({ index, label }) => (
              <path
                key={`${index}-${label}`}
                d={through(x(index), plots.slice(1))}
                className="nx-s-guide"
              />
            ))}
            {picked != null && (
              <path
                d={through(x(picked), plots)}
                className="nx-s-pick"
              />
            )}

            <RowHead
              y={KM.head}
              width={width}
              title="1週間に走った距離 km"
              // The week in progress is stated here: its bar is too narrow
              // to carry a number.
              note={
                week == null
                  ? null
                  : week.ongoing
                    ? "今週ここまで"
                    : picked != null
                      ? `${shortDate(week.start)}の週`
                      : null
              }
              value={
                week != null && (week.ongoing || picked != null)
                  ? week.km.toFixed(1)
                  : null
              }
            />
            {weeks.map((w) => {
              const left = w.first * step;
              const barWidth = Math.max(1, (w.last - w.first + 1) * step - 3);
              return (
                w.km > 0 && (
                  <g key={w.start}>
                    <rect
                      x={round(left)}
                      y={round(kmY(w.km))}
                      width={round(barWidth)}
                      height={round(kmBase - kmY(w.km))}
                      className={w.ongoing ? "nx-f-run-soft" : "nx-f-run"}
                    />
                    {!w.ongoing && (
                      <text
                        x={round(left + barWidth / 2)}
                        y={round(kmY(w.km) - 6)}
                        textAnchor="middle"
                        className="nx-t-number nx-t-run nx-halo"
                      >
                        {wholeKm(w.km)}
                      </text>
                    )}
                  </g>
                )
              );
            })}
            <BaseLine y={kmBase} width={width} />
            {[kmBase + 17, bottom + 17].map((y) => (
              <DayTicks key={y} days={days} y={y} width={width} />
            ))}

            {weeks.length > 0 && (
              <>
                <RowHead
                  y={LOAD.head}
                  width={width}
                  title="負荷（ACWR）"
                  note={`目安${bandText(LOAD_BAND)}`}
                  value={week?.acwr?.toFixed(2) ?? "–"}
                  out={loadOut(week?.acwr ?? null)}
                />
                <UsualBand width={width} scale={loadY} band={LOAD_BAND} />
                <Line
                  values={ratios}
                  x={(index) => x(weeks[index].last)}
                  scale={loadY}
                />
                {weeks.map(
                  (w) =>
                    w.acwr != null && (
                      <circle
                        key={w.start}
                        cx={round(x(w.last))}
                        cy={round(loadY(w.acwr))}
                        r={w === week ? 4 : 2.6}
                        className={loadOut(w.acwr) ? "nx-f-out" : "nx-f-ink"}
                      />
                    ),
                )}
                {highest >= 0 &&
                  highest < weeks.length - 1 &&
                  loadOut(ratios[highest]) && (
                    <text
                      x={round(highestX + (highestLeft ? -6 : 6))}
                      y={round(loadY(ratios[highest] ?? 0) - 3)}
                      textAnchor={highestLeft ? "end" : "start"}
                      className="nx-t-tick nx-halo"
                    >
                      {highestText}
                    </text>
                  )}
              </>
            )}

            <RowHead
              y={SLEEP.head}
              width={width}
              title="睡眠"
              note={
                days[at].sleep_score == null
                  ? null
                  : `スコア${days[at].sleep_score}`
              }
              value={sleep[at]?.toFixed(1) ?? "–"}
              unit="時間"
            />
            {sleep.map(
              (value, index) =>
                value != null && (
                  <rect
                    key={days[index].date}
                    x={round(x(index) - step / 3)}
                    y={round(sleepY(value))}
                    width={round((step * 2) / 3)}
                    height={round(sleepBase - sleepY(value))}
                    className={index === at ? "nx-f-ink" : "nx-f-past"}
                  />
                ),
            )}
            {shortest >= 0 && shortest !== at && (
              <text
                x={round(Math.min(Math.max(x(shortest), 22), width - 22))}
                y={round(sleepY(tallestNear(sleep, shortest)) - 3)}
                textAnchor="middle"
                className="nx-t-tick"
              >
                最短{sleep[shortest]?.toFixed(1)}
              </text>
            )}
            <BaseLine y={sleepBase} width={width} />

            {readings.map((reading, row) => {
              const head = metricHead(row);
              const scale = linear(extent(reading), head + 10, METRIC_HEIGHT);
              const red = redDays(reading.out);
              const value = reading.values[at];
              return (
                <g key={reading.key}>
                  <RowHead
                    y={head}
                    width={width}
                    title={reading.key === "hrv" ? "夜間のHRV" : reading.label}
                    note={
                      reading.band == null
                        ? null
                        : `いつも${bandText(reading.band)}${
                            // Said in words too: one or two days out stay
                            // grey, and must not read as usual.
                            reading.out[at] ? OUT_WORDS[reading.badSide] : ""
                          }`
                    }
                    value={value == null ? "–" : String(Math.round(value))}
                    unit={reading.unit}
                    out={red[at]}
                  />
                  <UsualBand width={width} scale={scale} band={reading.band} />
                  {reading.key !== "readiness" && (
                    <Line values={weekMeans(reading.values)} x={x} scale={scale} />
                  )}
                  <Dots
                    values={reading.values}
                    x={x}
                    scale={scale}
                    out={red}
                    strong={at}
                  />
                </g>
              );
            })}

            {placedEvents(events, x, width).map(({ index, label, left, row }) => (
              <text
                key={`${index}-${label}`}
                x={round(left)}
                y={bottom + EVENTS_BELOW + row * 16}
                className="nx-t-label"
              >
                {label}
              </text>
            ))}
          </>
        );
      }}
    </Figure>
  );
}
