import type { JSX } from "react";
import type { SplitRow } from "../../types";
import { formatBpmValue, formatDistanceKmValue, MISSING } from "../../utils/format";
import { formatPaceLabel } from "../../utils/runFlowSeries";
import { BAR_MIN_SPLIT_KM, barWidthPct, splitBarScale } from "../../utils/splits";
import { METRIC_COLORS } from "../chartTheme";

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
  const scale = splitBarScale(splits, "pace_seconds_per_km");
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
              <col className="w-[48px]" />
              <col className="w-[56px]" />
            </colgroup>
            {/* Stacked, the second half carries on under the first: its own
                header there would read as a second table. */}
            <thead className={index > 0 ? "max-md:sr-only" : ""}>
              <tr className="border-b border-ink text-xs text-ink-muted">
                <th scope="col" className="py-1.5 text-left font-medium">
                  {/* A lap number is not a kilometre (#1268). */}
                  {steps != null ? "ラップ" : "km"}
                </th>
                <th scope="col" className="py-1.5 text-left font-medium">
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
                // A lap-press fragment keeps its numbers but never draws a
                // bar: its pace is an artifact of the press.
                const isFragment =
                  typeof split.distance !== "number" ||
                  split.distance < BAR_MIN_SPLIT_KM;
                const metrics = flagged.get(split.split_index);
                const width = isFragment
                  ? null
                  : barWidthPct(split.pace_seconds_per_km, scale, true);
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
                    <td className="py-1.5 pr-2">
                      <span className="flex items-center gap-2">
                        <span
                          className={`w-11 shrink-0 ${
                            metrics != null
                              ? "font-bold text-status-warn"
                              : "font-medium text-ink"
                          }`}
                        >
                          {split.pace_seconds_per_km != null
                            ? formatPaceLabel(split.pace_seconds_per_km)
                            : MISSING}
                        </span>
                        {width != null && (
                          <span
                            aria-hidden="true"
                            data-part="pace-bar"
                            className="min-w-0 flex-1"
                          >
                            <span
                              className="block h-2"
                              style={{
                                width: `${width.toFixed(1)}%`,
                                backgroundColor: `${METRIC_COLORS.speed}73`,
                              }}
                            />
                          </span>
                        )}
                      </span>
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
