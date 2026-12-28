import { useState } from "react";
import {
  FORM_COLUMNS,
  lapNames,
  meanPace,
  overInLap,
  type FormKey,
  type Lap,
  type Span,
} from "./laps";
import { clock, paceText, wholeText } from "./words";

const ROW = 22;

function climbText(metres: number | null, sign: string): string {
  const whole = Math.round(metres ?? 0);
  return whole === 0 ? "" : `${sign}${whole}`;
}

/** The laps' paces as one line down the table, slower to the right. */
function PaceLine({ laps }: { laps: Lap[] }) {
  const paces = laps.flatMap(({ pace }) => (pace == null ? [] : [pace]));
  const mean = meanPace(laps);
  if (mean == null) {
    return null;
  }
  const min = Math.min(...paces);
  // An even run is drawn as one: under half a minute the line does not fill.
  const spread = Math.max(Math.max(...paces) - min, 30);
  const x = (pace: number) => ((pace - min) / spread) * 100;
  const line = laps
    .map(({ pace }, at) =>
      pace == null
        ? ""
        : `${laps[at - 1]?.pace == null ? "M" : "L"}${x(pace)} ${at * ROW}V${(at + 1) * ROW}`,
    )
    .join("");
  const height = laps.length * ROW;
  return (
    <svg
      height={height}
      viewBox={`0 0 100 ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={`M${x(mean)} 0V${height}`} className="nx-s-mean" />
      <path d={line} className="nx-s-run" />
    </svg>
  );
}

/**
 * Every lap of the run in one row: pace, heart rate, time over the cap, the
 * hills and one figure of how it was run, which the reader can change.
 */
export default function LapTable({
  laps,
  cap,
  spans,
  caption,
}: {
  laps: Lap[];
  cap: number | null;
  spans: Span[];
  caption: string;
}) {
  const recorded = FORM_COLUMNS.filter(({ key }) =>
    laps.some((lap) => lap.form[key] != null),
  );
  const [chosen, setChosen] = useState<FormKey>("gct");
  const form = recorded.find(({ key }) => key === chosen) ?? recorded.at(0);
  const names = lapNames(laps);
  const hasHeart = laps.some(({ hr }) => hr != null);
  return (
    <table className="nx-laps" aria-label={caption}>
      <thead>
        <tr>
          <th scope="col">km</th>
          <th scope="col">ペース</th>
          <th aria-hidden="true" />
          {hasHeart && <th scope="col">心拍</th>}
          {hasHeart && <th scope="col">最高</th>}
          {cap != null && <th scope="col">{cap}超え</th>}
          <th scope="col">上り</th>
          <th scope="col">下り</th>
          {form != null && (
            <th scope="col">
              <select
                className="nx-select"
                aria-label="最後の列に出す数値"
                value={form.key}
                onChange={(event) => setChosen(event.target.value as FormKey)}
              >
                {recorded.map(({ key, label }) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {laps.map((lap, at) => {
          const over = overInLap(spans, lap);
          const value = form == null ? null : lap.form[form.key];
          return (
            <tr
              key={lap.index}
              className={
                at % 5 === 4 && at < laps.length - 1
                  ? "nx-laps-rule"
                  : undefined
              }
            >
              <td className="nx-laps-name">{names[at]}</td>
              <td className="nx-laps-pace">{paceText(lap.pace)}</td>
              {at === 0 && (
                <td
                  rowSpan={laps.length}
                  className="nx-laps-line"
                  aria-hidden="true"
                >
                  <PaceLine laps={laps} />
                </td>
              )}
              {hasHeart && <td>{wholeText(lap.hr)}</td>}
              {hasHeart && (
                <td className="nx-laps-soft">{wholeText(lap.maxHr)}</td>
              )}
              {cap != null && (
                <td className={over.long ? "nx-laps-over" : "nx-laps-soft"}>
                  {over.seconds > 0 ? clock(over.seconds) : ""}
                </td>
              )}
              <td className="nx-laps-soft">{climbText(lap.up, "+")}</td>
              <td className="nx-laps-soft">{climbText(lap.down, "−")}</td>
              {form != null && (
                <td>{value == null ? "–" : value.toFixed(form.digits)}</td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
