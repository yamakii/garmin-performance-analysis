import type { ReactNode } from "react";
import { longDate, weekdayName } from "../dates";
import Figure from "../figure/Figure";
import { linear, round, type Scale } from "../figure/scale";
import { middle, roundTicks, type MonthAxis } from "./axis";
import { ColumnTicks, Pick, Ruled } from "./marks";

const PLOT = { top: 14, height: 120 };
const AXIS_Y = PLOT.top + PLOT.height;

export interface DetailItem {
  /** First and last day; the same day for a run. */
  from: string;
  to: string;
  /** Left out where the day itself is the name. */
  name?: string;
  /** Its values in words, beside the name. */
  words: string;
}

function dayName(item: DetailItem, today: string): string {
  const year =
    item.from.slice(0, 4) === today.slice(0, 4)
      ? ""
      : `${item.from.slice(0, 4)}年`;
  return `${year}${longDate(item.from)} ${weekdayName(item.from)}曜`;
}

/** One plot on the month axis, for the figures under さらに詳しく. */
export default function DetailFigure({
  label,
  axis,
  items,
  range,
  format = String,
  children,
}: {
  label: string;
  axis: MonthAxis;
  items: DetailItem[];
  range: [number, number];
  /** Of a tick on the value axis. */
  format?: (value: number) => string;
  children: (frame: {
    width: number;
    y: Scale;
    base: number;
    x: (item: DetailItem) => number;
    picked: number | null;
  }) => ReactNode;
}) {
  const y = linear(range, PLOT.top, PLOT.height);
  const nameOf = (index: number) =>
    items[index].name ?? dayName(items[index], axis.today);
  const xOf = (index: number, width: number) =>
    middle(axis, items[index].from, items[index].to, width);
  return (
    <Figure
      label={label}
      height={AXIS_Y + 22}
      count={items.length}
      xOf={xOf}
      nameOf={nameOf}
      describe={(index) => items[index].words}
      detail={(index) => items[index].words}
      hint={`${nameOf(items.length - 1)} ${items[items.length - 1].words}`}
    >
      {({ width, picked }) => (
        <>
          <Ruled
            width={width}
            // The base line is the zero of a plot that starts there.
            rules={roundTicks(range)
              .filter((value) => value !== 0 || range[0] < 0)
              .map((value) => ({ y: y(value), label: format(value) }))}
          >
            {picked != null && <Pick x={xOf(picked, width)} plots={[PLOT]} />}
          {children({
            width,
            y,
            base: round(y(Math.max(0, range[0]))),
            x: (item) => middle(axis, item.from, item.to, width),
            picked,
          })}
          </Ruled>
          <ColumnTicks axis={axis} y={AXIS_Y} width={width} />
        </>
      )}
    </Figure>
  );
}
