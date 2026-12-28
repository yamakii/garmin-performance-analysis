/**
 * Whole kilometres for a figure. The plan sends a run to one decimal and the
 * list of runs sends all of them; rounding from one decimal keeps the same run
 * the same number on every figure.
 */
export function wholeKm(km: number): number {
  return Math.round(Number(km.toFixed(1)));
}
