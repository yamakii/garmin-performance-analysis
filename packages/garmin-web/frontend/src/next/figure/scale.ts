/** Geometry shared by the figures. Pure functions, no drawing. */

export type Scale = (value: number) => number;

/** Maps [min, max] onto [bottom, top] of a plot (SVG y grows downwards). */
export function linear(
  [min, max]: [number, number],
  top: number,
  height: number,
): Scale {
  const span = max - min || 1;
  return (value) => top + height - ((value - min) / span) * height;
}

/** Fewest readings in seven days for their mean to stand for the week. */
const MIN_MEAN_READINGS = 4;

/**
 * Mean of the seven days ending on each day; null on a day without a record,
 * and where too few of the seven have one.
 */
export function weekMeans(values: (number | null)[]): (number | null)[] {
  return values.map((today, index) => {
    if (today == null || index < 6) {
      return null;
    }
    const week = values
      .slice(index - 6, index + 1)
      .filter((value): value is number => value != null);
    return week.length < MIN_MEAN_READINGS
      ? null
      : week.reduce((sum, value) => sum + value, 0) / week.length;
  });
}

/**
 * SVG path through the points, lifted at every null: a line across a gap would
 * claim a value nobody measured.
 */
export function brokenPath(
  points: ({ x: number; y: number } | null)[],
): string {
  let pen = false;
  return points
    .map((point) => {
      if (point == null) {
        pen = false;
        return "";
      }
      const command = `${pen ? "L" : "M"}${round(point.x)} ${round(point.y)}`;
      pen = true;
      return command;
    })
    .join("");
}

/** Whether a line passes through a box; a null point breaks the line. */
export function lineCrosses(
  points: ({ x: number; y: number } | null)[],
  box: { left: number; right: number; top: number; bottom: number },
): boolean {
  return points.some((to, index) => {
    if (to == null) {
      return false;
    }
    const from = points[index - 1] ?? to;
    const left = Math.max(box.left, from.x);
    const right = Math.min(box.right, to.x);
    if (left > right) {
      return false;
    }
    const yAt = (x: number) =>
      to.x === from.x
        ? to.y
        : from.y + ((x - from.x) / (to.x - from.x)) * (to.y - from.y);
    const ends = [yAt(left), yAt(right)];
    return Math.min(...ends) <= box.bottom && Math.max(...ends) >= box.top;
  });
}

export function round(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Width of a label in px, near enough to keep two of them apart: a Japanese
 * character is as wide as the type size, a digit or letter a little over half.
 */
export function textWidth(text: string, size: number): number {
  return [...text].reduce(
    (sum, char) => sum + (char.charCodeAt(0) > 0xff ? size : size * 0.58),
    0,
  );
}
