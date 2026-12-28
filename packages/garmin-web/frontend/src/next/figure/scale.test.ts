import { describe, expect, it } from "vitest";
import { lineCrosses } from "./scale";

const BOX = { left: 0, right: 30, top: 10, bottom: 20 };

describe("lineCrosses", () => {
  it("test_line_through_the_box_crosses", () => {
    expect(lineCrosses([{ x: 10, y: 0 }, { x: 50, y: 40 }], BOX)).toBe(true);
  });

  it("test_line_above_or_after_the_box_does_not", () => {
    expect(lineCrosses([{ x: 0, y: 2 }, { x: 50, y: 5 }], BOX)).toBe(false);
    expect(lineCrosses([{ x: 31, y: 15 }, { x: 60, y: 15 }], BOX)).toBe(false);
  });

  it("test_break_in_the_line_is_not_bridged", () => {
    expect(
      lineCrosses([{ x: -10, y: 15 }, null, { x: 40, y: 15 }], BOX),
    ).toBe(false);
  });
});
