import { describe, expect, it } from "vitest";
import { lineCrosses, ruleLabels } from "./scale";

const BOX = { left: 0, right: 30, top: 10, bottom: 20 };

describe("lineCrosses", () => {
  it("test_line_through_the_box_crosses", () => {
    expect(lineCrosses([{ x: 10, y: 0 }, { x: 50, y: 40 }], BOX)).toBe(true);
  });

  it("test_line_above_or_after_the_box_does_not", () => {
    expect(lineCrosses([{ x: 0, y: 2 }, { x: 50, y: 5 }], BOX)).toBe(false);
    expect(lineCrosses([{ x: 31, y: 15 }, { x: 60, y: 15 }], BOX)).toBe(false);
  });

  it("test_upright_line_through_the_box_crosses", () => {
    expect(lineCrosses([{ x: 10, y: 0 }, { x: 10, y: 40 }], BOX)).toBe(true);
  });

  it("test_break_in_the_line_is_not_bridged", () => {
    expect(
      lineCrosses([{ x: -10, y: 15 }, null, { x: 40, y: 15 }], BOX),
    ).toBe(false);
  });
});

describe("ruleLabels", () => {
  const RULES = [
    { y: 100, label: "140" },
    { y: 128, label: "120" },
  ];

  it("test_labels_keep_off_each_other", () => {
    // The line drives 140 under its rule, so 120 stands at the right end.
    const labels = ruleLabels(RULES, 300, [{ x: 0, y: 92 }, { x: 300, y: 92 }]);
    expect(labels[0]).toMatchObject({ x: 0, y: 113 });
    expect(labels[1]).toMatchObject({ x: 300, y: 124 });
  });

  it("test_label_does_not_go_below_the_floor", () => {
    const [, last] = ruleLabels(
      RULES,
      300,
      [{ x: 0, y: 120 }, { x: 40, y: 120 }],
      130,
    );
    expect(last).toMatchObject({ textAnchor: "end", y: 124 });
  });

  it("test_label_without_a_free_place_says_so", () => {
    const line = [0, 300].flatMap((x) => [
      { x, y: 60 },
      { x, y: 160 },
      null,
    ]);
    expect(ruleLabels(RULES, 300, line).every(({ crossed }) => crossed)).toBe(
      true,
    );
  });
});
