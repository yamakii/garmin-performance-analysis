import { Fragment } from "react";
import type { ActivitySummary } from "../../types";
import {
  formatBpmValue,
  formatDuration,
  formatPaceValue,
} from "../../utils/format";
import { raceTime } from "../../utils/raceTime";
import { runLabel } from "../../utils/runKind";
import { addDays, weekdayName } from "../dates";
import Figure from "../figure/Figure";
import { BaseLine, RowHead } from "../figure/marks";
import { linear, round } from "../figure/scale";
import { Caption, NextLink } from "../parts";
import {
  barsOf,
  labelsOf,
  shortName,
  slotOf,
  stackOf,
  ticksOf,
  toneOf,
  worthLabel,
  type Bar,
} from "./bars";
import { dayText, kmText, monthText } from "./runs";

const PLOT = { top: 40, height: 100 };
const BASE = PLOT.top + PLOT.height;

const FILLS = {
  race: "nx-f-ink",
  hard: "nx-f-run",
  soft: "nx-f-run-soft",
} as const;

function nameOfRun(run: ActivitySummary): string {
  return run.race_name == null ? runLabel(run) : shortName(run.race_name);
}

/** What was run on a day, or how many times in a month. */
function detailOf(bar: Bar, byMonth: boolean): string {
  return byMonth
    ? `${bar.runs.length}本`
    : bar.runs.map(nameOfRun).join("と");
}

/** The runs of the picked day, each the way to its page. */
function RunLinks({ bar }: { bar: Bar }) {
  return bar.runs.map((run, index) => (
    <Fragment key={run.activity_id}>
      {index > 0 && "と"}
      <NextLink to={`/activities/${run.activity_id}`}>{nameOfRun(run)}</NextLink>
    </Fragment>
  ));
}

/** Pace and heart rate of a day with one run; two runs have no common one. */
function readingOf(bar: Bar, byMonth: boolean): string | null {
  const [run] = bar.runs;
  if (byMonth || bar.runs.length > 1) {
    return null;
  }
  const time =
    toneOf(run) === "race" ? raceTime(run, run.total_time_seconds) : null;
  return [
    time != null && formatDuration(time.seconds),
    run.avg_pace_seconds_per_km != null &&
      `${formatPaceValue(run.avg_pace_seconds_per_km)}/km`,
    // A race is read by its time; there is no room for all three.
    time == null &&
      run.avg_heart_rate != null && `心拍${formatBpmValue(run.avg_heart_rate)}`,
  ]
    .filter(Boolean)
    .join("　");
}

/** Which mark is which, naming only the ones that are drawn. */
function keyText(runs: ActivitySummary[]): string {
  const tones = new Set(runs.map(toneOf));
  if (tones.size < 2) {
    return "";
  }
  const names = [
    ...(tones.has("hard") ? ["濃い青はロングとポイント練"] : []),
    ...(tones.has("race") ? ["黒はレース"] : []),
    ...(tones.has("soft") ? ["薄い青はそのほかのラン"] : []),
  ];
  return `${names.join("、")}です。`;
}

/** How far was run, day by day; month by month over a year or more. */
export default function DistanceFigure({
  runs,
  from,
  today,
  byMonth,
}: {
  runs: ActivitySummary[];
  from: string;
  today: string;
  byMonth: boolean;
}) {
  const bars = barsOf(runs, from, byMonth);
  const slots = slotOf(byMonth ? today.slice(0, 7) : today, from, byMonth) + 1;
  const scale = linear(
    [0, Math.max(...bars.map(({ km }) => km), 1)],
    PLOT.top,
    PLOT.height,
  );
  const monthEnds = addDays(today, 1).endsWith("-01");
  const caption = [
    keyText(runs),
    byMonth && !monthEnds && bars.some(({ key }) => key === today.slice(0, 7))
      ? `${monthText(today.slice(0, 7), today)}は${Number(today.slice(8, 10))}日までです。`
      : "",
  ].join("");
  const xOf = (slot: number, width: number) => ((slot + 0.5) * width) / slots;
  const nameOf = (index: number) => {
    const { key: at } = bars[index];
    return byMonth
      ? monthText(at, today)
      : `${dayText(at, today)} ${weekdayName(at)}曜`;
  };
  return (
    <>
      <Figure
        label="走った距離"
        pressHolds={!byMonth}
        height={BASE + 22}
        count={bars.length}
        xOf={(index, width) => xOf(bars[index].slot, width)}
        nameOf={nameOf}
        detail={(index) =>
          byMonth ? detailOf(bars[index], byMonth) : <RunLinks bar={bars[index]} />
        }
        describe={(index) =>
          [
            detailOf(bars[index], byMonth),
            `${kmText(bars[index].km)}km`,
            readingOf(bars[index], byMonth),
          ]
            .filter(Boolean)
            .join(" ")
        }
        hint={byMonth ? "押すとその月の合計が出ます" : "押すとその日のランが出ます"}
      >
        {({ width, picked }) => {
          const slotWidth = width / slots;
          const barWidth = Math.max(1.5, Math.min(24, slotWidth * 0.78));
          const x = (slot: number) => xOf(slot, width);
          const shown = picked == null ? null : bars[picked];
          return (
            <>
              <RowHead
                y={12}
                width={width}
                title={byMonth ? "1ヶ月の距離 km" : "1日の距離 km"}
                note={shown == null ? null : readingOf(shown, byMonth)}
                value={shown == null ? null : kmText(shown.km)}
                unit="km"
              />
              {bars.map((bar) => (
                <g key={bar.key}>
                  {stackOf(bar).map(({ tone, from: low, to: high }) => (
                    <rect
                      key={tone}
                      x={round(x(bar.slot) - barWidth / 2)}
                      y={round(scale(high))}
                      width={round(barWidth)}
                      height={round(Math.max(1, scale(low) - scale(high)))}
                      className={FILLS[tone]}
                    />
                  ))}
                </g>
              ))}
              {shown != null && (
                <path
                  d={`M${round(x(shown.slot))} ${PLOT.top - 18}V${round(scale(shown.km) - 2)}`}
                  className="nx-s-pick"
                />
              )}
              {shown == null &&
                labelsOf(bars, {
                  x,
                  y: scale,
                  barWidth,
                  width,
                  wants: worthLabel(bars, byMonth, slots),
                }).map((label) => (
                  <text
                    key={label.key}
                    x={label.x}
                    y={label.y}
                    textAnchor="middle"
                    className="nx-t-number"
                  >
                    {label.text}
                  </text>
                ))}
              <BaseLine y={BASE} width={width} />
              {ticksOf(from, slots, byMonth, slotWidth).map(
                ({ slot, label }) => {
                  // A month of its own sits under its bar; a stretch of days
                  // or months is named where it starts.
                  const centred = byMonth && slots <= 12;
                  const at = centred ? x(slot) : slot * slotWidth;
                  return (
                    <g key={slot}>
                      {!centred && (
                        <path
                          d={`M${round(at)} ${BASE}v5`}
                          className="nx-s-base"
                        />
                      )}
                      <text
                        x={round(at) + (centred || slot === 0 ? 0 : 3)}
                        y={BASE + 17}
                        textAnchor={centred ? "middle" : "start"}
                        className="nx-t-label"
                      >
                        {label}
                      </text>
                    </g>
                  );
                },
              )}
            </>
          );
        }}
      </Figure>
      {caption !== "" && <Caption>{caption}</Caption>}
    </>
  );
}
