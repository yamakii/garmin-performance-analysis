import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Ruled } from "./marks";

function label(line: { x: number; y: number }[]): HTMLElement {
  render(
    <svg>
      <Ruled width={300} rules={[{ y: 100, label: "8:00" }]} line={line} />
    </svg>,
  );
  return screen.getByText("8:00");
}

describe("Ruled", () => {
  it("test_label_stands_on_its_rule_at_the_left", () => {
    const text = label([{ x: 14, y: 40 }, { x: 290, y: 20 }]);
    expect(text).toHaveAttribute("x", "0");
    expect(text).toHaveAttribute("y", "96");
  });

  it("test_label_goes_under_its_rule_when_both_ends_are_taken", () => {
    const text = label([{ x: 14, y: 92 }, { x: 290, y: 92 }]);
    expect(text).toHaveAttribute("x", "0");
    expect(text).toHaveAttribute("y", "113");
  });

  it("test_label_leaves_a_line_at_the_left_for_the_right_end", () => {
    const text = label([{ x: 14, y: 115 }, { x: 30, y: 80 }, { x: 290, y: 20 }]);
    expect(text).toHaveAttribute("x", "300");
    expect(text).toHaveAttribute("text-anchor", "end");
  });
});
