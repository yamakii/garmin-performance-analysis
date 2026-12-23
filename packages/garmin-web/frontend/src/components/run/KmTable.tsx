import type { JSX } from "react";
import type { SplitRow } from "../../types";
import { formatBpmValue, formatDistanceKmValue, MISSING } from "../../utils/format";
import { formatPaceLabel } from "../../utils/runFlowSeries";

/** A list longer than this reads as two columns where there is room. */
const TWO_COLUMN_ROWS = 8;

/** A split this far from a kilometre says how long it was. */
const FULL_KM_TOLERANCE = 0.05;

function climb(split: SplitRow): string {
  const gain = split.elevation_gain;
  if (typeof gain !== "number" || !Number.isFinite(gain)) {
    return MISSING;
  }
  const metres = Math.round(gain);
  return metres > 0 ? `+${metres}m` : "0";
}

/**
 * The splits, every one of them, in the four figures a kilometre is read by
 * (#1766): how fast, how hard, and how much it climbed.
 *
 * The table it replaces had six columns and scrolled sideways on a phone, so
 * heart rate was off screen exactly where the page is read most, and it folded
 * after ten rows. Cadence and power went to the chart, where a trend shows.
 *
 * Figures only (#1835): bars stretched from the slowest to the fastest split
 * made a few seconds look like several times the pace, and the chart above
 * already draws the same splits on an axis.
 *
 * `flagged` maps a split to the form metrics the detector flagged there
 * (#1132); the row is tinted, and the legend under the table says what for.
 */
export default function KmTable({
  splits,
  flagged,
  steps,
  positions = null,
  caption,
}: {
  splits: SplitRow[];
  flagged: Map<number, string[]>;
  /** Step name per lap, on a session whose record is its steps (#1269). */
  steps?: Map<number, string>;
  /** Where each lap was run, when its number is not its kilometre. */
  positions?: Map<number, string> | null;
  caption: string;
}): JSX.Element {
  const half = Math.ceil(splits.length / 2);
  const columns =
    splits.length > TWO_COLUMN_ROWS
      ? [splits.slice(0, half), splits.slice(half)]
      : [splits];
  const anyFlagged = splits.some((split) => flagged.has(split.split_index));

  return (
    <div>
      <div
        className={columns.length > 1 ? "md:grid md:grid-cols-2 md:gap-x-8" : ""}
      >
        {columns.map((rows, index) => (
          <table
            key={rows[0]?.split_index ?? index}
            className="w-full table-fixed self-start font-mono text-sm"
          >
            <caption className="sr-only">
              {columns.length > 1 ? `${caption}（${index + 1}/2）` : caption}
            </caption>
            <colgroup>
              <col
                className={
                  steps != null
                    ? "w-[112px]"
                    : positions != null
                      ? "w-[88px]"
                      : "w-[68px]"
                }
              />
              <col />
              <col />
              <col />
            </colgroup>
            {/* Stacked, the second half carries on under the first: its own
                header there would read as a second table. */}
            <thead className={index > 0 ? "max-md:sr-only" : ""}>
              <tr className="border-b border-ink text-xs text-ink-muted">
                <th scope="col" className="py-1.5 text-left font-medium">
                  {/* A lap number is not a kilometre (#1268). */}
                  {steps != null ? "ラップ" : "km"}
                </th>
                <th scope="col" className="py-1.5 text-right font-medium">
                  ペース
                </th>
                <th scope="col" className="py-1.5 text-right font-medium">
                  心拍
                </th>
                <th scope="col" className="py-1.5 text-right font-medium">
                  上り
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((split) => {
                const metrics = flagged.get(split.split_index);
                const offKm =
                  typeof split.distance === "number" &&
                  Math.abs(split.distance - 1) > FULL_KM_TOLERANCE;
                return (
                  <tr
                    key={split.split_index}
                    className={`border-b border-hairline ${
                      metrics != null ? "bg-warn-tint" : ""
                    }`}
                    title={
                      metrics != null
                        ? `フォーム異常: ${metrics.join(", ")}`
                        : undefined
                    }
                  >
                    <td className="truncate py-1.5 text-ink-muted">
                      {positions?.get(split.split_index) ?? split.split_index}
                      {steps != null && (
                        <span className="ml-1.5">
                          {steps.get(split.split_index) ?? ""}
                        </span>
                      )}
                      {offKm && positions == null && (
                        <span className="ml-1 text-[11px]">
                          {formatDistanceKmValue(split.distance)}
                        </span>
                      )}
                    </td>
                    <td
                      className={`py-1.5 text-right ${
                        metrics != null
                          ? "font-bold text-status-warn"
                          : "font-medium text-ink"
                      }`}
                    >
                      {split.pace_seconds_per_km != null
                        ? formatPaceLabel(split.pace_seconds_per_km)
                        : MISSING}
                    </td>
                    <td className="py-1.5 text-right">
                      {formatBpmValue(split.heart_rate)}
                    </td>
                    <td className="py-1.5 text-right text-ink-muted">
                      {climb(split)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ))}
      </div>
      {anyFlagged && (
        <p className="mt-2 text-xs text-ink-muted">
          色のついた行は、フォームの数値が大きく動いた区間です。
        </p>
      )}
    </div>
  );
}
