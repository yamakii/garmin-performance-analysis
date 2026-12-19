import type { BodyCompositionSeriesPoint } from "../../types";

/** The kg fields of a series point. */
export type KgField = "weight_kg" | "lean_mass" | "fat_mass";

export interface KgReading {
  date: string;
  kg: number;
}

/** The days one component was measured, oldest first. */
export function kgReadings(
  series: BodyCompositionSeriesPoint[],
  field: KgField,
): KgReading[] {
  return series.flatMap((point) => {
    const kg = point[field];
    return kg != null ? [{ date: point.date, kg }] : [];
  });
}

/** Smallest span of the value axes, in kg: day-to-day water stays small. */
const MIN_SPAN = 4;

/**
 * One [min, max] per component, all with the same span on whole kilograms.
 *
 * The three components sit at different altitudes (about 80, 60 and 20 kg), so
 * each needs its own axis. With the same span on every axis, a kilogram is the
 * same height in all three panels and their slopes can be compared.
 */
export function sharedSpanScales(
  components: KgReading[][],
): ([number, number] | null)[] {
  const extents = components.map((readings) =>
    readings.length === 0
      ? null
      : ([
          Math.min(...readings.map((r) => r.kg)),
          Math.max(...readings.map((r) => r.kg)),
        ] as const),
  );
  for (let span = MIN_SPAN; ; span += 2) {
    const scales = extents.map((extent): [number, number] | null => {
      if (extent == null) {
        return null;
      }
      const from = Math.round((extent[0] + extent[1]) / 2 - span / 2);
      return [from, from + span];
    });
    const fits = scales.every((scale, index) => {
      const extent = extents[index];
      return (
        scale == null ||
        extent == null ||
        (scale[0] <= extent[0] && extent[1] <= scale[1])
      );
    });
    if (fits) {
      return scales;
    }
  }
}
