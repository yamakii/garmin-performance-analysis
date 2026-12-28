import type { AcwrCurrent, DailyWellness } from "../../types";
import {
  bandText,
  redDays,
  type Band,
  type MetricReading,
} from "../condition/reading";
import { LOAD_BAND } from "../condition/sentences";
import { longDate, shortDate, weekdayName } from "../dates";
import Figure from "../figure/Figure";
import { BaseLine, Dots, Line, UsualBand } from "../figure/marks";
import { linear, round } from "../figure/scale";
import { PAST_DAYS, type HomeDay } from "./days";

const KM = { head: 12, top: 38, height: 72 };
const KM_BASE = KM.top + KM.height;
const FIRST_ROW = 172;
const ROW_STEP = 74;
/** Room for a value and its notes, which stay side by side on a wide screen. */
const NOTES_WIDTH = 200;
const ROW_PLOT = { below: 10, height: 40 };

interface Row {
  key: string;
  title: string;
  unit?: string;
  /** One value per day up to today. */
  values: (number | null)[];
  band: Band | null;
  red: boolean[];
  extent: [number, number];
  format: (value: number) => string;
  /** The two small lines at the right end. */
  notes: (index: number) => string[];
}

function extentOf(values: (number | null)[], band: Band | null): [number, number] {
  const all = [
    ...values.filter((value): value is number => value != null),
    ...(band ?? []),
  ];
  if (all.length === 0) {
    return [0, 1];
  }
  const low = Math.min(...all);
  const high = Math.max(...all);
  const air = (high - low || 1) * 0.08;
  return [low - air, high + air];
}

function metricRow(
  reading: MetricReading,
  wellness: DailyWellness[],
  days: HomeDay[],
): Row {
  // The streaks are counted over every record, not over these nine days.
  const allRed = redDays(reading.out);
  const at = days.map((day) =>
    wellness.findIndex((record) => record.date === day.date),
  );
  const values = at.map((index) => reading.values[index] ?? null);
  return {
    key: reading.key,
    title: reading.key === "hrv" ? "夜間のHRV" : reading.label,
    unit: reading.unit,
    values,
    band: reading.band,
    red: at.map((index) => allRed[index] ?? false),
    extent: extentOf(values, reading.band),
    format: (value) => String(Math.round(value)),
    notes: (index) => [
      reading.out[at[index]]
        ? `いつもより${reading.badSide === "high" ? "高い" : "低い"}`
        : "",
      reading.band != null ? `いつも${bandText(reading.band)}` : "",
    ],
  };
}

/**
 * Two weeks around today on one day axis (#1897): what was run and is still to
 * be run, and under it the readings of each morning up to today. Reading
 * straight down from a run shows what followed it.
 */
export default function HomeFigure({
  days,
  readings,
  wellness,
  load,
}: {
  days: HomeDay[];
  /** Empty while the morning readings are missing. */
  readings: MetricReading[];
  wellness: DailyWellness[];
  load: AcwrCurrent | null;
}) {
  const past = days.slice(0, PAST_DAYS + 1);
  const ratios = past.map((day) => day.load?.acwr ?? null);
  const sleep = past.map((day) =>
    day.wellness?.sleep_seconds == null
      ? null
      : day.wellness.sleep_seconds / 3600,
  );
  const [rhr, hrv, readiness] = (["rhr", "hrv", "readiness"] as const).map(
    (key) => {
      const reading = readings.find((candidate) => candidate.key === key);
      return reading == null ? [] : [metricRow(reading, wellness, past)];
    },
  );
  const rows: Row[] = [
    ...rhr,
    ...readiness,
    ...hrv,
    ...(readings.length > 0
      ? [
          {
            key: "sleep",
            title: "睡眠",
            unit: "時間",
            values: sleep,
            band: null,
            red: sleep.map(() => false),
            extent: extentOf(sleep, null),
            format: (value: number) => value.toFixed(1),
            notes: (index: number) => {
              const score = past[index].wellness?.sleep_score;
              return ["", score != null ? `スコア${score}` : ""];
            },
          },
        ]
      : []),
    ...(load != null && ratios.some((value) => value != null)
      ? [
          {
            key: "load",
            title: "負荷（ACWR）",
            values: ratios,
            band: LOAD_BAND,
            red: ratios.map((value) => value != null && value > LOAD_BAND[1]),
            extent: extentOf(ratios, LOAD_BAND),
            format: (value: number) => value.toFixed(2),
            notes: (index: number) => {
              const km = past[index].load?.acute_load_7d;
              return [
                km != null ? `7日で${Math.round(km)}km` : "",
                `目安${bandText(LOAD_BAND)}`,
              ];
            },
          },
        ]
      : []),
  ];
  const tallest = Math.max(1, ...days.map((day) => day.km + day.plannedKm));
  const xOf = (index: number, width: number) =>
    ((index + 0.5) * width) / days.length;
  const rowTop = (row: number) => FIRST_ROW + row * ROW_STEP + ROW_PLOT.below;
  const bottom =
    rows.length === 0
      ? KM_BASE + 36
      : rowTop(rows.length - 1) + ROW_PLOT.height + 6;

  const describe = (index: number) =>
    [
      days[index].text,
      ...(index > PAST_DAYS
        ? []
        : rows.map(({ title, values, format, unit = "" }) => {
            const value = values[index];
            return `${title} ${value == null ? "記録なし" : `${format(value)}${unit}`}`;
          })),
    ].join("、");

  return (
    <Figure
      label="今日の前後2週間"
      height={bottom}
      count={days.length}
      latest={PAST_DAYS}
      xOf={xOf}
      nameOf={(index) =>
        `${longDate(days[index].date)} ${weekdayName(days[index].date)}曜`
      }
      describe={describe}
      detail={(index) => days[index].text}
      hint={`${rows.length > 0 ? "灰色の帯がいつもの範囲。" : ""}押すとその日の値が出ます`}
    >
      {({ width, picked }) => {
        const at = picked ?? PAST_DAYS;
        const x = (index: number) => xOf(index, width);
        const step = width / days.length;
        const barWidth = Math.min(step * 0.6, 26);
        const kmY = linear([0, tallest], KM.top, KM.height);
        const edge = (PAST_DAYS + 1) * step;
        return (
          <>
            {rows.length > 0 && (
              <path
                d={`M${round(x(PAST_DAYS))} ${KM_BASE + 40}V${bottom}`}
                className="nx-s-guide"
              />
            )}
            {picked != null && picked <= PAST_DAYS && rows.length > 0 && (
              <path
                d={`M${round(x(picked))} ${KM_BASE + 40}V${bottom}`}
                className="nx-s-pick"
              />
            )}
            <text x={0} y={KM.head} className="nx-t-title">
              走る距離 km
            </text>
            <text x={width} y={KM.head} textAnchor="end" className="nx-t-tick">
              白い棒はこれから
            </text>
            {days.map(({ date, km, plannedKm }, index) => {
              const value = km + plannedKm;
              return (
                value > 0 && (
                  <g key={date}>
                    <rect
                      x={round(x(index) - barWidth / 2)}
                      y={round(kmY(value))}
                      width={round(barWidth)}
                      height={round(KM_BASE - kmY(value))}
                      className={km > 0 ? "nx-f-run" : "nx-bar-ahead"}
                    />
                    <text
                      x={round(x(index))}
                      y={round(kmY(value) - 6)}
                      textAnchor="middle"
                      className="nx-t-number nx-t-run nx-halo"
                    >
                      {value < 1 ? value.toFixed(1) : Math.round(value)}
                    </text>
                  </g>
                )
              );
            })}
            <BaseLine y={KM_BASE} width={width} />
            {days.map(({ date }, index) => {
              const name =
                index === picked
                  ? "nx-t-today nx-t-run"
                  : index === PAST_DAYS
                    ? "nx-t-today"
                    : "nx-t-tick";
              const newMonth =
                index > 0 && days[index - 1].date.slice(5, 7) !== date.slice(5, 7);
              return (
                <g key={date}>
                  <text
                    x={round(x(index))}
                    y={KM_BASE + 17}
                    textAnchor="middle"
                    className={name}
                  >
                    {newMonth ? shortDate(date) : Number(date.slice(8, 10))}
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

            {rows.map((row, position) => {
              const top = rowTop(position);
              const scale = linear(row.extent, top, ROW_PLOT.height);
              const value = at <= PAST_DAYS ? row.values[at] : null;
              const notes = at <= PAST_DAYS ? row.notes(at) : [];
              return (
                <g key={row.key}>
                  <text x={0} y={top - ROW_PLOT.below + 1} className="nx-t-title nx-halo">
                    {row.title}
                  </text>
                  <UsualBand width={edge} scale={scale} band={row.band} />
                  <Line values={row.values} x={x} scale={scale} />
                  <Dots
                    values={row.values}
                    x={x}
                    scale={scale}
                    out={row.red}
                    strong={at}
                  />
                  {at <= PAST_DAYS && (
                    <text
                      x={round(edge + 8)}
                      y={top + 29}
                      className={`nx-t-lead ${row.red[at] ? "nx-t-out" : ""}`}
                    >
                      {value == null ? "–" : row.format(value)}
                      {value != null && row.unit != null && (
                        <tspan className="nx-t-unit">{row.unit}</tspan>
                      )}
                    </text>
                  )}
                  {notes.map(
                    (note, line) =>
                      note !== "" && (
                        <text
                          key={note}
                          x={round(Math.min(width, edge + NOTES_WIDTH))}
                          y={top + 13 + line * 16}
                          textAnchor="end"
                          className="nx-t-label"
                        >
                          {note}
                        </text>
                      ),
                  )}
                </g>
              );
            })}
          </>
        );
      }}
    </Figure>
  );
}
