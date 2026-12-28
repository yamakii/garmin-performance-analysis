import { brokenPath, round, type Scale } from "./scale";

/** Title at the left, and at the right what is usual and the value itself. */
export function RowHead({
  y,
  width,
  title,
  note,
  value,
  unit,
  out = false,
}: {
  y: number;
  width: number;
  title: string;
  note?: string | null;
  value?: string | null;
  unit?: string;
  out?: boolean;
}) {
  return (
    <>
      <text x={0} y={y} className="nx-t-title">
        {title}
      </text>
      <text x={width} y={y} textAnchor="end" className="nx-t-label nx-halo">
        {note}
        {value != null && (
          <tspan dx={note ? 10 : 0} className={`nx-t-value ${out ? "nx-t-out" : ""}`}>
            {value}
          </tspan>
        )}
        {value != null && unit != null && <tspan dx={2}>{unit}</tspan>}
      </text>
    </>
  );
}

/** The usual range, behind the readings. */
export function UsualBand({
  width,
  scale,
  band,
}: {
  width: number;
  scale: Scale;
  band: [number, number] | null;
}) {
  if (band == null) {
    return null;
  }
  const top = scale(band[1]);
  return (
    <rect
      x={0}
      y={round(top)}
      width={width}
      height={round(scale(band[0]) - top)}
      className="nx-f-usual"
    />
  );
}

export function BaseLine({ y, width }: { y: number; width: number }) {
  return <path d={`M0 ${y}H${width}`} className="nx-s-base" />;
}

/** One dot per recorded reading: red where `out`, large where `strong`. */
export function Dots({
  values,
  x,
  scale,
  out,
  strong,
}: {
  values: (number | null)[];
  x: (index: number) => number;
  scale: Scale;
  out: boolean[];
  /** The reading the header states: the latest, or the picked one. */
  strong: number;
}) {
  return (
    <>
      {values.map((value, index) => {
        if (value == null) {
          return null;
        }
        const tone = out[index]
          ? "nx-f-out"
          : index === strong
            ? "nx-f-ink"
            : "nx-f-dot";
        return (
          <circle
            // eslint-disable-next-line react-x/no-array-index-key -- a position is its identity
            key={index}
            cx={round(x(index))}
            cy={round(scale(value))}
            r={index === strong ? 4 : out[index] ? 2.6 : 2}
            className={tone}
          />
        );
      })}
    </>
  );
}

/** A line through `values`, broken where one is missing. */
export function Line({
  values,
  x,
  scale,
}: {
  values: (number | null)[];
  x: (index: number) => number;
  scale: Scale;
}) {
  return (
    <path
      d={brokenPath(
        values.map((value, index) =>
          value == null ? null : { x: x(index), y: scale(value) },
        ),
      )}
      className="nx-s-line"
    />
  );
}
