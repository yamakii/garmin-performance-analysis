import { describe, expect, it } from "vitest";
import {
  dateAxis,
  dayTime,
  mondaysBetween,
  monthStartsBetween,
  shortDay,
} from "./timeAxis";

describe("timeAxis", () => {
  it("test_time_axis_ticks_mondays_and_months", () => {
    // 2026-03-01 is a Sunday.
    expect(mondaysBetween("2026-03-01", "2026-03-17").map(shortDay)).toEqual([
      "3/2",
      "3/9",
      "3/16",
    ]);
    // Both ends count when they are ticks themselves.
    expect(mondaysBetween("2026-03-02", "2026-03-09").map(shortDay)).toEqual([
      "3/2",
      "3/9",
    ]);
    expect(
      monthStartsBetween("2026-01-20", "2026-03-05").map(shortDay),
    ).toEqual(["2/1", "3/1"]);
    expect(
      monthStartsBetween("2026-01-01", "2026-02-01").map(shortDay),
    ).toEqual(["1/1", "2/1"]);
  });

  it("test_week_labels_keep_an_even_step", () => {
    // Nine Mondays do not fit a phone: every second one, ending on the latest.
    const axis = dateAxis("2026-01-05", "2026-03-04", "week");
    expect(axis.axisLabel.customValues.map(shortDay)).toEqual([
      "1/5",
      "1/19",
      "2/2",
      "2/16",
      "3/2",
    ]);
  });

  it("test_month_axis_inside_one_month_is_labelled", () => {
    const labels = (from: string, to: string) => {
      const { axisLabel } = dateAxis(from, to, "month");
      return axisLabel.customValues.map(axisLabel.formatter);
    };
    expect(labels("2026-03-05", "2026-03-20")).toEqual(["3/9", "3/16"]);
    expect(labels("2026-03-05", "2026-03-05")).toEqual(["3/5"]);
  });

  it("test_date_axis_leaves_room_for_the_end_marks", () => {
    const axis = dateAxis("2026-01-20", "2026-03-05", "month");
    expect(axis.type).toBe("time");
    expect(axis.min).toBe(dayTime("2026-01-19"));
    expect(axis.max).toBe(dayTime("2026-03-06"));
    expect(axis.axisLabel.formatter(dayTime("2026-02-01"))).toBe("2月");
  });
});
