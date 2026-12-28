import { expect, it } from "vitest";
import { wholeKm } from "./km";

it("test_whole_km_is_the_same_from_a_rounded_and_a_full_distance", () => {
  expect(wholeKm(17.496)).toBe(wholeKm(17.5));
  expect(wholeKm(17.45)).toBe(wholeKm(Math.round(17.45 * 10) / 10));
  expect(wholeKm(17.44)).toBe(17);
});
