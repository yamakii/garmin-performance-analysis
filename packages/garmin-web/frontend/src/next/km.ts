/**
 * Whole kilometres for a figure. Some distances reach a figure already rounded
 * to one decimal (`distanceRun`), others in full; rounding every one from the
 * same decimal keeps one run the same number on every figure.
 */
export function wholeKm(km: number): number {
  return Math.round(Math.round(km * 10) / 10);
}
