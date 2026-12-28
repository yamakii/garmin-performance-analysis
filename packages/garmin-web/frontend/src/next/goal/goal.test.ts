import { describe, expect, it } from "vitest";
import type { GoalRace } from "../../types";
import { chunks, cutText, sentences } from "../text";
import { numberedNote, paceNote, weekNote } from "./notes";
import { lastRise, monthTicks, stretches, timeAxis } from "./predictionSeries";
import { clock, pageRace, predictionSource } from "./race";

const point = (date: string, seconds: number) => ({
  date,
  vdot: 40,
  predicted_time_seconds: seconds,
  gap_seconds: 0,
});

const race = (id: number, changes: Partial<GoalRace>): GoalRace => ({
  goal_id: id,
  race_name: `大会${id}`,
  race_date: null,
  priority: "B",
  goal_type: null,
  distance_km: 10,
  target_time_seconds: null,
  status: "active",
  notes: null,
  ...changes,
});

describe("prediction series", () => {
  it("test_line_breaks_after_90_days_without_a_run", () => {
    expect(
      stretches([point("2026-01-01", 100), point("2026-06-01", 120)], "2026-06-10"),
    ).toEqual([
      { from: "2026-01-01", to: "2026-04-01", seconds: 100 },
      { from: "2026-06-01", to: "2026-06-10", seconds: 120 },
    ]);
  });

  it("test_equal_readings_are_one_stretch", () => {
    expect(
      stretches([point("2026-01-01", 100), point("2026-01-05", 100)], "2026-01-09"),
    ).toEqual([{ from: "2026-01-01", to: "2026-01-09", seconds: 100 }]);
  });

  it("test_level_reached_by_expiry_has_no_run", () => {
    const [a, b] = ["2026-01-01", "2026-01-05"];
    expect(lastRise([point(a, 120), point(b, 100)])).toBe(1);
    expect(lastRise([point(a, 100), point(b, 120)])).toBeNull();
  });

  it("test_axis_holds_every_reading_with_few_lines", () => {
    for (const values of [[14100], [14100, 20700], [1500, 1530], [3000, 3400]]) {
      const { low, high, ticks } = timeAxis(values);
      expect(low).toBeLessThan(Math.min(...values));
      expect(high).toBeGreaterThan(Math.max(...values));
      expect(ticks.length).toBeLessThanOrEqual(6);
    }
  });

  it("test_months_are_thinned_to_the_room", () => {
    const all = monthTicks("2026-01-01", "2026-12-31", 12);
    expect(all).toHaveLength(12);
    expect(monthTicks("2026-01-01", "2026-12-31", 7).map((t) => t.label)).toEqual(
      ["1月", "3月", "5月", "7月", "9月", "11月"],
    );
  });
});

describe("race of the page", () => {
  const today = "2026-04-01";
  it("test_a_race_stays_until_it_is_marked_finished", () => {
    const next = race(2, { race_date: "2026-06-01" });
    const main = race(1, { priority: "A", race_date: "2026-03-29" });
    expect(pageRace([next, main], today)?.goal_id).toBe(1);
    expect(pageRace([next, { ...main, status: "completed" }], today)?.goal_id).toBe(2);
    expect(pageRace([{ ...main, status: "completed" }], today)?.goal_id).toBe(1);
    expect(pageRace([{ ...main, status: "cancelled" }], today)).toBeNull();
  });

  it("test_source_is_named_only_where_the_curve_rose", () => {
    const at = (date: string, vdot: number, km: number) => ({
      date,
      vdot,
      source_distance_km: km,
    });
    expect(
      predictionSource([at("a", 40, 5), at("b", 42, 10), at("c", 42, 10)]),
    ).toEqual({ date: "b", km: 10 });
    expect(predictionSource([at("a", 42, 10), at("b", 40, 5)])).toEqual({
      date: null,
      km: 5,
    });
    expect(predictionSource([])).toBeNull();
  });

  it("test_clock", () => {
    expect([clock(3599), clock(3600), clock(12345)]).toEqual([
      "59:59",
      "1:00:00",
      "3:25:45",
    ]);
  });
});

describe("saved notes", () => {
  it("test_sentences_keep_brackets_together", () => {
    expect(sentences("一つ（注。まだ続く）目。二つ目\n三つ目")).toEqual([
      "一つ（注。まだ続く）目。",
      "二つ目",
      "三つ目",
    ]);
  });

  it("test_numbered_lines_are_a_list", () => {
    expect(numberedNote("前置き\n1. 甲\n続き\n2. 乙")).toEqual({
      intro: "前置き",
      items: ["甲\n続き", "乙"],
    });
    expect(numberedNote("番号の無い文。")).toBeNull();
    expect(numberedNote("1. 甲は\n21.1kmまで\n2. 乙")?.items).toEqual([
      "甲は\n21.1kmまで",
      "乙",
    ]);
  });

  it("test_pace_sentence_with_more_to_say_stays_prose", () => {
    expect(paceNote("T 4:40/kmは月1回だけ。MPは5:00-5:05/km（目安）。")).toEqual({
      rows: [{ label: "本番ペース（MP）", pace: "5:00–5:05", note: "目安" }],
      rest: "T 4:40/kmは月1回だけ。",
    });
    expect(paceNote("ゆっくり走る。")).toBeNull();
    const notes = (text: string) => paceNote(text)?.rows.map(({ note }) => note);
    expect(notes("T 4:40/km（甲）、I 4:20/km（乙）。")).toEqual(["甲", "乙"]);
    expect(notes("T 4:40/km（甲）、I 4:20/km。")).toEqual(["甲", ""]);
    expect(notes("T 4:40/km、I 4:20/km（両方）。")).toEqual(["両方", "両方"]);
  });

  it("test_week_needs_most_days_in_short_words", () => {
    const week = weekNote("目安。月=休み／火=質／水=ジョグ／木=休み／日=ロング。流しは別。");
    expect(week?.days.map(({ text }) => text)).toEqual([
      "休み", "質", "ジョグ", "休み", "", "", "ロング",
    ]);
    expect(week?.rest).toBe("目安。流しは別。");
    expect(weekNote("火=質／日=ロング。")).toBeNull();
    expect(
      weekNote("月=休み／火=質／水=ジョグ／木=休み／日=ロング／金は流し。"),
    ).toBeNull();
  });

  it("test_cut_text_loses_nothing", () => {
    const text = "あいうえお。".repeat(30);
    const [start, rest] = cutText(text, 60);
    expect(start + rest).toBe(text);
    expect(start.endsWith("。")).toBe(true);
    expect(cutText("短い。", 60)).toEqual(["短い。", ""]);
  });

  it("test_chunks_break_between_words", () => {
    expect(chunks("みんなのジョグ10-15km")).toEqual(["みんなの", "ジョグ", "10-15km"]);
  });
});
