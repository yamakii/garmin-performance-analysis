import { describe, expect, it } from "vitest";
import { weightChange } from "./weightChange";

const point = (
  date: string,
  weight_kg: number,
  fat_mass: number | null = null,
) => ({
  date,
  weight_kg,
  fat_mass,
  lean_mass: fat_mass == null ? null : weight_kg - fat_mass,
});

describe("weightChange", () => {
  it("test_one_odd_day_at_the_end_does_not_decide_the_change", () => {
    const change = weightChange([
      point("2026-01-01", 60, 12),
      point("2026-01-05", 61, 12),
      point("2026-01-14", 62, 12),
      point("2026-02-20", 61, 12),
      point("2026-02-25", 62, 12),
      point("2026-03-01", 57, 12),
    ]);
    expect(change).toMatchObject({
      from: "2026-01-01",
      fromEnd: "2026-01-14",
      toStart: "2026-02-16",
      to: "2026-03-01",
      weight: { before: 61, after: 60 },
    });
    expect(change?.parts.map(({ label }) => label)).toEqual([
      "体脂肪",
      "除脂肪",
    ]);
  });

  it("test_a_day_outside_the_two_weeks_is_left_out", () => {
    const change = weightChange([
      point("2026-01-01", 60),
      point("2026-01-05", 60),
      point("2026-01-14", 60),
      point("2026-01-15", 90),
      point("2026-02-15", 90),
      point("2026-02-16", 60),
      point("2026-02-25", 60),
      point("2026-03-01", 60),
    ]);
    expect(change?.weight).toMatchObject({ before: 60, after: 60 });
    expect(change?.parts).toEqual([]);
  });

  it("test_two_weigh_ins_at_one_end_are_not_enough", () => {
    expect(
      weightChange([
        point("2026-01-01", 60),
        point("2026-01-05", 60),
        point("2026-02-20", 60),
        point("2026-02-25", 60),
        point("2026-03-01", 60),
      ]),
    ).toBeNull();
  });

  it("test_overlapping_weeks_are_not_compared", () => {
    const days = ["01", "05", "10", "14", "18", "22", "27"];
    expect(
      weightChange(days.map((day) => point(`2026-01-${day}`, 60))),
    ).toBeNull();
    expect(weightChange([])).toBeNull();
  });

  it("test_lean_loss_is_flagged_only_when_the_means_lose_lean_mass", () => {
    const ends = (after: number, fat: number) =>
      weightChange([
        ...["01", "05", "10"].map((d) => point(`2026-01-${d}`, 60, 12)),
        ...["01", "05", "10"].map((d) => point(`2026-03-${d}`, after, fat)),
      ])?.leanLoss;
    expect(ends(58, 12)).toBe(true);
    expect(ends(58, 10)).toBe(false);
    expect(ends(61, 14)).toBe(false);
    // 0.4 of 0.9 kg is over the share, but lean mass itself is about the same.
    expect(ends(59.1, 11.5)).toBe(false);
  });

  it("test_lean_share_ignores_days_without_body_fat", () => {
    const change = weightChange([
      ...["01", "05", "10"].map((d) => point(`2026-01-${d}`, 60, 12)),
      ...["02", "06", "11"].map((d) => point(`2026-01-${d}`, 50)),
      ...["01", "05", "10"].map((d) => point(`2026-03-${d}`, 58, 12)),
    ].sort((a, b) => a.date.localeCompare(b.date)));
    expect(change?.weight).toMatchObject({ before: 55, after: 58 });
    expect(change?.leanLoss).toBe(true);
  });
});
