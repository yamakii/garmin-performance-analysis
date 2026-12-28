import { useId } from "react";
import type { FlowPoint } from "../../utils/runFlowSeries";
import Figure from "../figure/Figure";
import { BaseLine, RowHead } from "../figure/marks";
import {
  brokenPath,
  linear,
  round,
  ruleLabels,
  textWidth,
  type RuleLabel,
  type Scale,
} from "../figure/scale";
import { domain, marks, type OverStretch, type Stretch } from "./flowPoints";
import type { Leg } from "./laps";
import type { PaceBand } from "./sets";
import { durationWords, paceText, wholeText } from "./words";

const PACE = { top: 30, height: 112 };
const HEART = { head: 172, top: 192, height: 86 };
const HILL_HEIGHT = 34;
/** Smallest span drawn, so that a flat course and an even run look it. */
const LEAST = { pace: 40, hr: 20, elevation: 25 };
const PACE_STEPS = [5, 10, 15, 30, 60, 120, 300];
const HR_STEPS = [10, 20, 40];

/** A dated line behind the run's own: an earlier run, step by step. */
export interface Earlier {
  label: string;
  pace: number | null;
  steps: { from: number; to: number; pace: number | null }[];
}

export interface RunFigureProps {
  axis: "distance" | "time";
  /** Length of the axis: kilometres, or minutes. */
  total: number;
  stretches: Stretch[];
  average: { pace: number | null; hr: number | null; maxHr: number | null };
  earlier: Earlier | null;
  /** The readings behind the pace steps, where no earlier run is drawn. */
  paceReadings: FlowPoint[];
  heartReadings: FlowPoint[];
  elevation: FlowPoint[];
  climb: number | null;
  cap: number | null;
  over: OverStretch[];
  /** The pace asked of each rep, in the order of the reps. */
  bands: (PaceBand | null)[];
  /** The even pace that makes the race's target time. */
  goalPace: number | null;
  legs: Leg[];
}

/** A point of a line in the figure; null breaks the line. */
type Spot = { x: number; y: number } | null;

function stepSpots(
  steps: { from: number; to: number; pace: number | null }[],
  x: Scale,
  y: Scale,
): Spot[] {
  return steps.flatMap(({ from, to, pace }, at) => {
    const apart = at > 0 && from - steps[at - 1].to > 0.05;
    const ends =
      pace == null
        ? [null]
        : [
            { x: x(from), y: y(pace) },
            { x: x(to), y: y(pace) },
          ];
    return apart ? [null, ...ends] : ends;
  });
}

function stepPath(
  steps: { from: number; to: number; pace: number | null }[],
  x: Scale,
  y: Scale,
): string {
  return brokenPath(stepSpots(steps, x, y));
}

/** A level line across the panel, and its words over the right end. */
function levelSpots(y: number, words: string, size: number, width: number): Spot[] {
  const left = width - textWidth(words, size);
  return [
    { x: 0, y },
    { x: width, y },
    null,
    { x: left, y: y - 6 - size / 2 },
    { x: width, y: y - 6 - size / 2 },
  ];
}

function within(
  points: FlowPoint[],
  [min, max]: [number, number],
): FlowPoint[] {
  return points.map(([at, value]) => [
    at,
    value != null && value >= min && value <= max ? value : null,
  ]);
}

function curveSpots(points: FlowPoint[], x: Scale, y: Scale): Spot[] {
  return points.map(([at, value]) =>
    value == null ? null : { x: x(at), y: y(value) },
  );
}

function curve(points: FlowPoint[], x: Scale, y: Scale): string {
  return brokenPath(curveSpots(points, x, y));
}

function goalText(pace: number): string {
  return `目標タイムの平均 ${paceText(pace)}`;
}

/** Round values across a panel, as hairlines behind the readings. */
function Rules({
  values,
  y,
  width,
}: {
  values: number[];
  y: Scale;
  width: number;
}) {
  return values.map((value) => (
    <path
      key={value}
      d={`M0 ${round(y(value))}H${width}`}
      className="nx-s-rule"
    />
  ));
}

/**
 * What the hairlines stand for. Drawn under the run's own line, except where
 * the line leaves no place free: a value nobody can read helps less than a
 * short stretch of the line hidden behind it.
 */
function RuleNames({ labels }: { labels: RuleLabel[] }) {
  return labels.map(({ label, x, y, textAnchor }) => (
    <text
      key={label}
      x={x}
      y={y}
      textAnchor={textAnchor}
      className="nx-t-tick nx-halo"
    >
      {label}
    </text>
  ));
}

/**
 * The lowest heart rate the panel makes room for. The climb out of rest at the
 * start and a strap that lost contact would flatten everything else.
 */
function lowestHeart(
  readings: FlowPoint[],
  total: number,
  peak: number,
): number | null {
  const settled = readings.flatMap(([at, value]) =>
    value != null && at > total * 0.05 ? [value] : [],
  );
  return settled.length === 0
    ? null
    : Math.max(Math.min(...settled), peak - 70);
}

function axisTicks(axis: "distance" | "time", total: number): number[] {
  const step =
    axis === "time"
      ? total > 60
        ? 20
        : 10
      : total > 32
        ? 10
        : total > 12
          ? 5
          : total > 6
            ? 2
            : 1;
  return Array.from(
    { length: Math.floor(total / step + 0.01) + 1 },
    (_, i) => i * step,
  );
}

/** Two lines of what a stretch has besides pace and heart rate. */
function Extras({
  words,
  y,
  width,
}: {
  words: string[];
  y: number;
  width: number;
}) {
  const lines: string[] = [];
  for (const word of words) {
    const last = lines.at(-1);
    const joined = last == null ? word : `${last}\u3000${word}`;
    if (last != null && textWidth(joined, 13) <= width) {
      lines[lines.length - 1] = joined;
    } else {
      lines.push(word);
    }
  }
  return lines.map((line, at) => (
    <text key={line} x={0} y={y + at * 19} className="nx-t-title">
      {line}
    </text>
  ));
}

interface Column {
  key: string;
  middle: number;
  name: string | null;
  pace: number | null;
  hr: number | null;
}

/** Those with room beside the one before them; all or none of a set of reps. */
function fitting(columns: Column[], x: Scale, reps: boolean): Column[] {
  const roomy = columns.filter(
    ({ middle }, at) => at === 0 || x(middle) - x(columns[at - 1].middle) >= 38,
  );
  return reps && roomy.length < columns.length ? [] : roomy;
}

/** The means under the axis: of each leg of a run, or of each rep of a set. */
function Means({
  columns,
  x,
  y,
  width,
}: {
  columns: Column[];
  x: Scale;
  y: number;
  width: number;
}) {
  return columns.map(({ key, middle, name, pace, hr }) => {
    const at = round(Math.min(width - 17, Math.max(17, x(middle))));
    return (
      <g key={key}>
        {name != null && (
          <text x={at} y={y} textAnchor="middle" className="nx-t-label">
            {name}
          </text>
        )}
        <text
          x={at}
          y={name == null ? y + 4 : y + 20}
          textAnchor="middle"
          className="nx-t-value nx-t-run"
        >
          {paceText(pace)}
        </text>
        {hr != null && (
          <text
            x={at}
            y={name == null ? y + 24 : y + 40}
            textAnchor="middle"
            className="nx-t-title"
          >
            {wholeText(hr)}
          </text>
        )}
      </g>
    );
  });
}

/**
 * How the run went: pace, heart rate and the hills on one axis, and what each
 * kilometre or rep came to.
 *
 * On a set of reps the pace panel is scaled to the reps, where a few seconds
 * decide; the jogs between them are far slower and read from the heart rate.
 */
export default function RunFigure({
  axis,
  total,
  stretches,
  average,
  earlier,
  paceReadings,
  heartReadings,
  elevation,
  climb,
  cap,
  over,
  bands,
  goalPace,
  legs,
}: RunFigureProps) {
  const clip = useId();
  const reps = stretches.filter(({ rep }) => rep);
  const isSet = reps.length > 0;
  const paced = isSet ? reps : stretches;
  const paceDomain = domain(
    [
      ...paced.map(({ pace }) => pace),
      ...(earlier?.steps.map(({ pace }) => pace) ?? []),
      ...bands.flatMap((band) => (band == null ? [] : [band.fast, band.slow])),
      goalPace,
    ],
    LEAST.pace,
  );
  const heartSteps = stretches.map(({ from, to, hr }) => ({
    from,
    to,
    pace: hr,
  }));
  const heartValues = heartReadings.map(([, value]) => value);
  const peak = Math.max(...heartValues.map((value) => value ?? 0), 0);
  const heartDomain = domain(
    heartReadings.length > 0
      ? [lowestHeart(heartReadings, total, peak), peak || null, cap]
      : [...stretches.map(({ hr }) => hr), cap],
    LEAST.hr,
  );
  const hasHeart =
    heartReadings.length > 0 || stretches.some(({ hr }) => hr != null);
  const heights = elevation.flatMap(([, value]) =>
    value == null ? [] : [value],
  );
  const hillHead = hasHeart ? HEART.top + HEART.height + 24 : HEART.head;
  const base =
    heights.length > 0
      ? hillHead + 10 + HILL_HEIGHT
      : hasHeart
        ? HEART.top + HEART.height + 6
        : PACE.top + PACE.height + 6;
  const columns: Column[] = isSet
    ? reps.map(({ name, from, to, pace, hr }) => ({
        key: name,
        middle: (from + to) / 2,
        name,
        pace,
        hr,
      }))
    : legs.map((leg) => ({
        key: String(leg.fromKm),
        middle: (leg.fromKm + leg.toKm) / 2,
        name: null,
        pace: leg.pace,
        hr: leg.hr,
      }));
  const height = base + (columns.length > 0 ? 82 : 62);
  const middleOf = (at: number) => (stretches[at].from + stretches[at].to) / 2;

  return (
    <Figure
      label="ペースと心拍の流れ"
      height={height}
      count={stretches.length}
      xOf={(at, width) => (middleOf(at) / total) * width}
      nameOf={(at) => stretches[at].name}
      describe={(at) => {
        const { pace, hr, extras } = stretches[at];
        return [
          `ペース${paceText(pace)}`,
          `心拍${wholeText(hr)}`,
          ...extras,
        ].join("、");
      }}
      hint={`図を押すと、その${isSet ? "区間" : "1km"}の値が出ます`}
      backLabel="全体に戻す"
    >
      {({ width, picked }) => {
        const x: Scale = (at) => (at / total) * width;
        const shown = picked == null ? null : stretches[picked];
        const shownEarlier =
          shown == null || earlier == null
            ? null
            : (earlier.steps.find(
                ({ from, to }) =>
                  from <= (shown.from + shown.to) / 2 &&
                  (shown.from + shown.to) / 2 < to,
              )?.pace ?? null);
        const paceNote =
          earlier != null
            ? shown == null || shownEarlier != null
              ? `${earlier.label}は${paceText(shown == null ? earlier.pace : shownEarlier)}`
              : null
            : null;
        const setPace =
          isSet && shown == null
            ? null
            : shown == null
              ? average.pace
              : shown.pace;
        // Faster at the top: the run reads as it felt.
        const paceY: Scale | null =
          paceDomain == null
            ? null
            : (() => {
                const up = linear(
                  [-paceDomain[1], -paceDomain[0]],
                  PACE.top,
                  PACE.height,
                );
                return (value: number) => up(-value);
              })();
        const heartY =
          heartDomain == null
            ? null
            : linear(heartDomain, HEART.top, HEART.height);
        const paceMarks =
          paceDomain == null
            ? []
            : marks(paceDomain[0], paceDomain[1], PACE_STEPS);
        const heartMarks =
          heartDomain == null
            ? []
            : marks(heartDomain[0], heartDomain[1], HR_STEPS).filter(
                (value) =>
                  cap == null ||
                  heartY == null ||
                  // Two values this close would be written on each other.
                  Math.abs(heartY(value) - heartY(cap)) > 16,
              );
        const paceNames =
          paceY == null
            ? []
            : ruleLabels(
                paceMarks.map((value) => ({
                  y: paceY(value),
                  label: paceText(value),
                })),
                width,
                [
                  ...stepSpots(isSet ? reps : stretches, x, paceY),
                  ...(goalPace == null
                    ? []
                    : [
                        null,
                        ...levelSpots(
                          paceY(goalPace),
                          goalText(goalPace),
                          12,
                          width,
                        ),
                      ]),
                ],
                PACE.top + PACE.height,
              );
        const heartNames =
          heartY == null
            ? []
            : ruleLabels(
                heartMarks.map((value) => ({
                  y: heartY(value),
                  label: String(value),
                })),
                width,
                [
                  ...(heartReadings.length > 0
                    ? curveSpots(heartReadings, x, heartY)
                    : stepSpots(heartSteps, x, heartY)),
                  ...(cap == null
                    ? []
                    : [
                        null,
                        ...levelSpots(heartY(cap), `上限${cap}`, 13, width),
                      ]),
                ],
                HEART.top + HEART.height,
              );
        const room = columns.length > 0 ? fitting(columns, x, isSet) : [];
        const ticks = axisTicks(axis, total);
        return (
          <>
            <RowHead
              y={12}
              width={width}
              title={isSet ? "1本ごとのペース" : "ペース"}
              note={paceNote ?? (shown == null && !isSet ? "平均" : null)}
              value={setPace == null ? null : paceText(setPace)}
            />
            {paceDomain != null && paceY != null && (
              <>
                {isSet &&
                  reps.map((rep, at) => {
                    const band = bands[at];
                    return band == null ? null : (
                      <rect
                        key={rep.name}
                        x={round(x(rep.from))}
                        y={round(paceY(band.fast))}
                        width={round(x(rep.to) - x(rep.from))}
                        height={round(paceY(band.slow) - paceY(band.fast))}
                        className="nx-f-usual"
                      />
                    );
                  })}
                <Rules values={paceMarks} y={paceY} width={width} />
                <path
                  d={
                    earlier != null
                      ? stepPath(earlier.steps, x, paceY)
                      : curve(within(paceReadings, paceDomain), x, paceY)
                  }
                  className="nx-s-before"
                />
                {goalPace != null && (
                  <path
                    d={`M0 ${round(paceY(goalPace))}H${width}`}
                    className="nx-s-goal"
                  />
                )}
                <RuleNames labels={paceNames.filter(({ crossed }) => !crossed)} />
                {goalPace != null && (
                  <text
                    x={width}
                    y={round(paceY(goalPace) - 6)}
                    textAnchor="end"
                    className="nx-t-label nx-halo"
                  >
                    {goalText(goalPace)}
                  </text>
                )}
                {isSet ? (
                  reps.map(
                    ({ name, from, to, pace }) =>
                      pace != null && (
                        <path
                          key={name}
                          d={`M${round(x(from))} ${round(paceY(pace))}H${round(x(to))}`}
                          className="nx-s-rep"
                        />
                      ),
                  )
                ) : (
                  <path
                    d={stepPath(stretches, x, paceY)}
                    className="nx-s-lap"
                  />
                )}
                <RuleNames labels={paceNames.filter(({ crossed }) => crossed)} />
              </>
            )}

            {hasHeart && heartY != null && heartDomain != null && (
              <>
                <RowHead
                  y={HEART.head}
                  width={width}
                  title="心拍"
                  note={
                    shown != null
                      ? null
                      : average.maxHr != null
                        ? `最高${wholeText(average.maxHr)}\u3000平均`
                        : "平均"
                  }
                  value={wholeText(shown == null ? average.hr : shown.hr)}
                />
                <Rules values={heartMarks} y={heartY} width={width} />
                <RuleNames labels={heartNames.filter(({ crossed }) => !crossed)} />
                <clipPath id={clip}>
                  <rect
                    x={0}
                    y={HEART.top}
                    width={width}
                    height={HEART.height}
                  />
                </clipPath>
                {heartReadings.length > 0 ? (
                  <path
                    clipPath={`url(#${clip})`}
                    d={curve(heartReadings, x, heartY)}
                    className="nx-s-line"
                  />
                ) : (
                  <path
                    d={stepPath(heartSteps, x, heartY)}
                    className="nx-s-line"
                  />
                )}
                <RuleNames labels={heartNames.filter(({ crossed }) => crossed)} />
                {over.map(({ from, to }) => (
                  <path
                    key={from}
                    data-part="long-over"
                    d={curve(
                      heartReadings.filter(([at]) => at >= from && at <= to),
                      x,
                      heartY,
                    )}
                    className="nx-s-over"
                  />
                ))}
                {cap != null && (
                  <>
                    <path
                      d={`M0 ${round(heartY(cap))}H${width}`}
                      className="nx-s-goal"
                    />
                    <text
                      x={width}
                      y={round(heartY(cap) - 6)}
                      textAnchor="end"
                      className="nx-t-title nx-halo"
                    >
                      上限{cap}
                    </text>
                  </>
                )}
                {over.slice(0, 1).map(({ from, to, seconds }) => {
                  const words = `${durationWords(seconds)}続いた`;
                  const right = x(to) + 6;
                  // Beside the cap's own label there is no room for it.
                  const fits = right + textWidth(words, 12) < width - 58;
                  return (
                    <text
                      key={from}
                      x={round(fits ? right : x(from) - 6)}
                      y={round(heartY(cap ?? 0) - 7)}
                      textAnchor={fits ? "start" : "end"}
                      className="nx-t-label nx-t-out nx-halo"
                    >
                      {words}
                    </text>
                  );
                })}
              </>
            )}

            {heights.length > 0 && (
              <>
                <RowHead
                  y={hillHead}
                  width={width}
                  title="高低"
                  note={
                    climb == null ? null : `上りは合わせて${Math.round(climb)}m`
                  }
                />
                <Hill points={elevation} heights={heights} x={x} base={base} />
              </>
            )}

            <BaseLine y={base} width={width} />
            {ticks.map((tick, at) => (
              <g key={tick}>
                <path
                  d={`M${round(x(tick))} ${base}v5`}
                  className="nx-s-base"
                />
                <text
                  x={round(x(tick))}
                  y={base + 19}
                  textAnchor={
                    at === 0 ? "start" : x(tick) > width - 14 ? "end" : "middle"
                  }
                  className="nx-t-label"
                >
                  {tick}
                  {at === ticks.length - 1 && (axis === "time" ? "分" : "km")}
                </text>
              </g>
            ))}
            {shown != null ? (
              <>
                <path
                  d={`M${round(x((shown.from + shown.to) / 2))} ${PACE.top - 8}V${base}`}
                  className="nx-s-pick"
                />
                <Extras words={shown.extras} y={base + 42} width={width} />
              </>
            ) : (
              <Means columns={room} x={x} y={base + 42} width={width} />
            )}
          </>
        );
      }}
    </Figure>
  );
}

function Hill({
  points,
  heights,
  x,
  base,
}: {
  points: FlowPoint[];
  heights: number[];
  x: Scale;
  base: number;
}) {
  const low = Math.min(...heights);
  const high = Math.max(Math.max(...heights), low + LEAST.elevation);
  const y = linear([low, high], base - HILL_HEIGHT, HILL_HEIGHT - 5);
  const read = points.flatMap(([at, value]) =>
    value == null ? [] : [`${round(x(at))} ${round(y(value))}`],
  );
  const first = points.find(([, value]) => value != null);
  const last = points.filter(([, value]) => value != null).at(-1);
  if (first == null || last == null) {
    return null;
  }
  return (
    <path
      d={`M${round(x(first[0]))} ${base}L${read.join("L")}L${round(x(last[0]))} ${base}Z`}
      className="nx-f-usual"
    />
  );
}
