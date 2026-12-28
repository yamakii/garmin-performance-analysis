import type { FormTrendPoint } from "../../api/trends";
import { daysBetween, weekdayName } from "../dates";
import Figure from "../figure/Figure";
import { linear, round, textWidth } from "../figure/scale";
import { signed } from "../signed";
import { addMonths, datedDay } from "./axis";
import {
  FORM_METRICS,
  formRange,
  SENSOR_NAMES,
  usualBand,
  type Sensor,
} from "./form";
import { Pick } from "./marks";

const FIRST_TOP = 68;
const STEP = 92;
const HEIGHT = 48;
const AXIS_Y = FIRST_TOP + (FORM_METRICS.length - 1) * STEP + HEIGHT + 14;
const GAP = 26;
/** Neither panel gets less than this share of the width. */
const MIN_SHARE = 0.32;

interface Panel {
  sensor: Sensor;
  runs: FormTrendPoint[];
  /** Position of its first run among all of them. */
  first: number;
  from: string;
  span: number;
}

function panelsOf(runs: FormTrendPoint[]): Panel[] {
  const wrist = runs.filter((run) => run.dynamics_source === "wrist");
  const pod = runs.filter((run) => run.dynamics_source === "pod");
  return [
    { sensor: "wrist" as const, runs: wrist, first: 0 },
    { sensor: "pod" as const, runs: pod, first: wrist.length },
  ].flatMap((panel) => {
    if (panel.runs.length === 0) {
      return [];
    }
    const from = panel.runs[0].date;
    const to = panel.runs[panel.runs.length - 1].date;
    return [{ ...panel, from, span: Math.max(1, daysBetween(from, to)) }];
  });
}

/** Left edge and width of each panel. */
function layout(panels: Panel[], width: number): { left: number; width: number }[] {
  if (panels.length < 2) {
    return [{ left: 0, width }];
  }
  const share = panels[0].runs.length / (panels[0].runs.length + panels[1].runs.length);
  const room = width - GAP;
  const first = room * Math.min(1 - MIN_SHARE, Math.max(MIN_SHARE, share));
  return [
    { left: 0, width: first },
    { left: first + GAP, width: room - first },
  ];
}

/** A panel longer than this many days names its years, not its months. */
const MONTHS_UP_TO = 366;

/** Year starts of a panel; a first year too short for its name goes without. */
function yearTicks(
  { from, span }: Panel,
  width: number,
): { x: number; label: string }[] {
  const first = Number(from.slice(0, 4));
  const ticks: { x: number; label: string }[] = [];
  for (let year = first; ; year++) {
    const day = Math.max(0, daysBetween(from, `${year}-01-01`));
    const x = (day / span) * width;
    const label = String(year);
    if (day > span || x + textWidth(label, 12) > width + 4) {
      return ticks;
    }
    const last = ticks.at(-1);
    if (last != null && x < last.x + textWidth(last.label, 12) + 4) {
      ticks.pop();
    }
    ticks.push({ x, label });
  }
}

/** Month starts of a panel that have room for their name. */
function monthTicks(
  { from, span }: Panel,
  width: number,
): { x: number; label: string }[] {
  const ticks: { x: number; label: string }[] = [];
  let end = -Infinity;
  for (let month = from.slice(0, 7); ; month = addMonths(month, 1)) {
    const day = Math.max(0, daysBetween(from, `${month}-01`));
    if (day > span) {
      return ticks;
    }
    const x = (day / span) * width;
    const label = `${Number(month.slice(5, 7))}月`;
    if (x > end + 4 && x + textWidth(label, 12) <= width + 4) {
      ticks.push({ x, label });
      end = x + textWidth(label, 12);
    }
  }
}

/**
 * How far each run was from what its pace usually gives, in three measures.
 *
 * The wrist and the running pod read differently, so each has its own panel
 * with its own scale and its own days; one line through both would turn a
 * change of sensor into a change of form.
 */
export default function FormFigure({
  runs: all,
  today,
}: {
  runs: FormTrendPoint[];
  today: string;
}) {
  const panels = panelsOf(all);
  const runs = panels.flatMap((panel) => panel.runs);
  const panelAt = (index: number) =>
    panels.filter((panel) => panel.first <= index).at(-1) ?? panels[0];
  const xIn = (panel: Panel, date: string, box: { left: number; width: number }) =>
    box.left + 4 + (daysBetween(panel.from, date) / panel.span) * (box.width - 8);
  const xOf = (index: number, width: number) => {
    const panel = panelAt(index);
    return xIn(
      panel,
      runs[index].date,
      layout(panels, width)[panels.indexOf(panel)],
    );
  };
  return (
    <Figure
      label="走り方の推移"
      height={AXIS_Y + 24}
      count={runs.length}
      xOf={xOf}
      nameOf={(index) =>
        `${datedDay(runs[index].date, today)} ${weekdayName(runs[index].date)}曜`
      }
      detail={(index) => SENSOR_NAMES[panelAt(index).sensor]}
      describe={(index) =>
        [
          SENSOR_NAMES[panelAt(index).sensor],
          ...FORM_METRICS.map(({ field, name, unit, digits }) => {
            const value = runs[index][field];
            return `${name} ${value == null ? "記録なし" : `${signed(value, digits)}${unit}`}`;
          }),
        ].join("、")
      }
      hint="数字はそれぞれ直近の1本。押すとその日の値が出ます"
    >
      {({ width, picked }) => {
        const boxes = layout(panels, width);
        return panels.map((panel, side) => {
          const box = boxes[side];
          const right = box.left + box.width;
          const pickedHere = picked != null && panelAt(picked) === panel;
          const at = pickedHere
            ? runs[picked]
            : picked == null
              ? panel.runs[panel.runs.length - 1]
              : null;
          const pod = panel.sensor === "pod";
          return (
            <g key={panel.sensor}>
              <text x={round(box.left)} y={12} className="nx-t-label">
                {pod ? SENSOR_NAMES.pod : "手首で測ったラン"}
              </text>
              {at != null && (
                <text x={round(right)} y={28} textAnchor="end" className="nx-t-label">
                  {datedDay(at.date, today)}
                </text>
              )}
              {pickedHere && (
                <Pick
                  x={xOf(picked, width)}
                  plots={FORM_METRICS.map((_, row) => ({
                    top: FIRST_TOP + row * STEP,
                    height: HEIGHT,
                  }))}
                />
              )}
              {FORM_METRICS.map((metric, row) => {
                const top = FIRST_TOP + row * STEP;
                const [low, high] = formRange(panel.runs, metric);
                const up = linear([low, high], top, HEIGHT);
                const y = (value: number) =>
                  up(Math.min(high, Math.max(low, value)));
                const band = usualBand(panel.runs, metric, panel.sensor);
                const value = at?.[metric.field];
                return (
                  <g key={metric.field}>
                    {side === 0 && (
                      <text x={0} y={top - 12} className="nx-t-title">
                        {metric.name}
                      </text>
                    )}
                    {at != null && (
                      <text
                        x={round(right)}
                        y={top - 12}
                        textAnchor="end"
                        className="nx-t-label"
                      >
                        <tspan className={pod ? "nx-t-value nx-t-run" : "nx-t-value"}>
                          {value == null ? "–" : signed(value, metric.digits)}
                        </tspan>
                        {value != null && <tspan dx={2}>{metric.unit}</tspan>}
                      </text>
                    )}
                    {band != null && (
                      <rect
                        x={round(box.left)}
                        y={round(y(band[1]))}
                        width={round(box.width)}
                        height={round(y(band[0]) - y(band[1]))}
                        className="nx-f-usual"
                      />
                    )}
                    <path
                      d={`M${round(box.left)} ${round(y(0))}H${round(right)}`}
                      className="nx-s-zero"
                    />
                    {panel.runs.map((run, index) => {
                      const reading = run[metric.field];
                      const strong = run === at;
                      return (
                        reading != null && (
                          <circle
                            // eslint-disable-next-line react-x/no-array-index-key -- two runs can share a day
                            key={index}
                            cx={round(xIn(panel, run.date, box))}
                            cy={round(y(reading))}
                            r={strong ? 4 : 2}
                            className={
                              pod ? "nx-f-run" : strong ? "nx-f-ink" : "nx-f-dot"
                            }
                          />
                        )
                      );
                    })}
                  </g>
                );
              })}
              <path
                d={`M${round(box.left)} ${AXIS_Y}H${round(right)}`}
                className="nx-s-base"
              />
              {(panel.span > MONTHS_UP_TO ? yearTicks : monthTicks)(
                panel,
                box.width,
              ).map(({ x, label }) => (
                <g key={x}>
                  <path
                    d={`M${round(box.left + x)} ${AXIS_Y}v4`}
                    className="nx-s-base"
                  />
                  <text
                    x={round(box.left + x)}
                    y={AXIS_Y + 17}
                    className="nx-t-label"
                  >
                    {label}
                  </text>
                </g>
              ))}
            </g>
          );
        });
      }}
    </Figure>
  );
}
