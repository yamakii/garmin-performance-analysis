import type { ReactNode } from "react";
import { lineCrosses, round, textWidth, type Scale } from "../figure/scale";
import { columnName, dayLeft, middle, type MonthAxis } from "./axis";
import type { Stretch } from "./series";

/** Marks of the figures that stand on the month axis. */

/**
 * Horizontal rules with the marks on them, and each value above the left end
 * of its rule. The values are written over the dots, so none is hidden, and
 * under what is `over`: a line cut by a label reads as a missing record. A
 * value that `line` would cross goes under its rule, or to the right end.
 */
export function Ruled({
  rules,
  width,
  children,
  over,
  line = [],
}: {
  rules: { y: number; label: string }[];
  width: number;
  children?: ReactNode;
  over?: ReactNode;
  line?: ({ x: number; y: number } | null)[];
}) {
  const labelAt = (y: number, label: string) => {
    const room = textWidth(label, 11) + 3;
    const places = [false, true].flatMap((atEnd) =>
      [y - 4, y + 13].map((baseline) => ({ atEnd, baseline })),
    );
    return (
      places.find(
        ({ atEnd, baseline }) =>
          !lineCrosses(line, {
            left: atEnd ? width - room : 0,
            right: atEnd ? width : room,
            top: baseline - 11,
            bottom: baseline + 2,
          }),
      ) ?? places[0]
    );
  };
  return (
    <>
      {rules.map(({ y, label }) => (
        <path
          key={label}
          d={`M0 ${round(y)}H${width}`}
          className="nx-s-rule"
        />
      ))}
      {children}
      {rules.map(({ y, label }) => {
        const { atEnd, baseline } = labelAt(y, label);
        return (
          <text
            key={label}
            x={atEnd ? width : 0}
            y={round(baseline)}
            textAnchor={atEnd ? "end" : "start"}
            className="nx-t-tick nx-halo"
          >
            {label}
          </text>
        );
      })}
      {over}
    </>
  );
}

/** The base line, a tick where each column begins, and the columns' names. */
export function ColumnTicks({
  axis,
  y,
  width,
}: {
  axis: MonthAxis;
  y: number;
  width: number;
}) {
  const { columns } = axis;
  const last = columns.length - 1;
  const names = columns.map(({ key }, index) =>
    axis.byYear
      ? key
      : columns.length <= 6 || index === 0 || index === last
        ? columnName(key)
        : String(Number(key.slice(5, 7))),
  );
  const widest = Math.max(...names.map((name) => textWidth(name, 12)));
  const every = Math.ceil((widest + 2) / (width / columns.length));
  return (
    <>
      <path d={`M0 ${y}H${width}`} className="nx-s-base" />
      {columns.map(({ key, from, to }, index) => (
        <g key={key}>
          <path
            d={`M${round(dayLeft(axis, from, width))} ${y}v4`}
            className="nx-s-base"
          />
          {(last - index) % every === 0 && (
            <text
              x={round(middle(axis, from, to, width))}
              y={y + 17}
              textAnchor="middle"
              className="nx-t-label"
            >
              {names[index]}
            </text>
          )}
        </g>
      ))}
    </>
  );
}

/** Steps as one line, lifted where nothing counted. */
export function StepLine({
  steps,
  axis,
  width,
  scale,
  className,
}: {
  steps: Stretch[];
  axis: MonthAxis;
  width: number;
  scale: Scale;
  className: string;
}) {
  const d = steps
    .map(({ from, to, value, joined }) => {
      const y = round(scale(value));
      return `${joined ? "V" : `M${round(dayLeft(axis, from, width))} `}${y}H${round(dayLeft(axis, to, width))}`;
    })
    .join("");
  return <path d={d} className={className} />;
}

/** The day being read, through the plots only. */
export function Pick({
  x,
  plots,
}: {
  x: number;
  plots: { top: number; height: number }[];
}) {
  return (
    <path
      d={plots
        .map(({ top, height }) => `M${round(x)} ${top - 2}v${height + 4}`)
        .join("")}
      className="nx-s-pick"
    />
  );
}

/** What stands in a plot that has nothing to draw. */
export function PlotNote({
  plot,
  width,
  children,
}: {
  plot: { top: number; height: number };
  width: number;
  children: ReactNode;
}) {
  return (
    <text
      x={width / 2}
      y={plot.top + plot.height / 2 + 4}
      textAnchor="middle"
      className="nx-t-label"
    >
      {children}
    </text>
  );
}
