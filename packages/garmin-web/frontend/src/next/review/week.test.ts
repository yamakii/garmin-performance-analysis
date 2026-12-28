import { describe, expect, it } from "vitest";
import { row, run, week } from "../../test/planBuilders";
import {
  figureDays,
  isDate,
  runDays,
  weekName,
  weekResult,
  writtenRows,
} from "./week";

/** A Monday. Every number here is made up. */
const MONDAY = "2026-04-13";
const NO_LADDER = () => null;

function days(filled: Parameters<typeof week>[1]) {
  return week(MONDAY, filled).days;
}

describe("weekName", () => {
  it("names the month once, and the year when it is another", () => {
    expect(weekName(MONDAY, "2026-04-20")).toBe("4月13日〜19日");
    expect(weekName("2026-04-27", "2026-05-01")).toBe("4月27日〜5月3日");
    expect(weekName("2025-12-29", "2026-01-02")).toBe("2025年12月29日〜1月4日");
  });

  it("knows a date from anything else in the address", () => {
    expect(isDate(MONDAY)).toBe(true);
    expect(isDate("2026-13-45")).toBe(false);
    expect(isDate("latest")).toBe(false);
    expect(isDate(undefined)).toBe(false);
  });
});

describe("weekResult", () => {
  const filled = {
    "2026-04-13": {
      prescriptions: [row({ prescription_id: 1, status: "done" })],
      activities: [run({ activity_id: 11, avg_heart_rate: 149 })],
    },
    "2026-04-14": {
      prescriptions: [
        row({ prescription_id: 2, status: "skipped" }),
        row({ prescription_id: 3, session_type: "strength", status: "done" }),
      ],
    },
    "2026-04-15": {
      prescriptions: [row({ prescription_id: 4, status: "replaced" })],
      activities: [run({ activity_id: 12 }), run({ activity_id: 13 })],
    },
    "2026-04-16": { prescriptions: [row({ prescription_id: 5 })] },
  };

  it("counts what became of the plan", () => {
    const result = weekResult(days(filled), "2026-04-20");
    expect(result?.statement).toBe("予定した4本のランのうち、2本を走りました。");
    expect(result?.detail).toBe(
      "走ったうち1本は、内容を変えています。" +
        "やめたのが1本、記録がないのが1本です。" +
        "平均心拍が上限を超えたのは、4月13日のランです。" +
        "予定になかったランが1本あります。" +
        "筋トレは1回、予定どおり行いました。",
    );
  });

  it("says so far while the week goes on", () => {
    expect(weekResult(days(filled), "2026-04-16")?.statement).toBe(
      "予定した4本のランのうち、ここまで2本を走りました。",
    );
  });

  it("states a week ahead, a week without a plan and an empty one", () => {
    const ahead = days({ "2026-04-18": { prescriptions: [row()] } });
    expect(weekResult(ahead, "2026-04-10")).toEqual({
      statement: "ランは1本の予定です。",
      detail: "",
    });
    const unplanned = days({ "2026-04-18": { activities: [run()] } });
    expect(weekResult(unplanned, "2026-04-20")?.statement).toBe(
      "ランは1本でした。",
    );
    expect(weekResult(days({}), "2026-04-20")).toBeNull();
  });
});

describe("figureDays", () => {
  it("tells a run, a session ahead and one that never happened apart", () => {
    const [ran, dropped, ahead, empty] = figureDays(
      days({
        "2026-04-13": {
          prescriptions: [
            row({ target_km: null, target_minutes: 40, status: "done" }),
          ],
          activities: [
            run({ total_distance_km: 7, avg_pace_seconds_per_km: 400 }),
          ],
        },
        "2026-04-14": { prescriptions: [row({ status: "skipped" })] },
        "2026-04-15": { prescriptions: [row()] },
      }),
      [],
      "2026-04-15",
      NO_LADDER,
    );
    // Forty minutes at the pace it was run.
    expect(ran).toMatchObject({ km: 7, plannedKm: 6, cap: 145, hrOut: false });
    expect(dropped).toMatchObject({ km: 0, plannedKm: 8, ahead: false });
    expect(ahead).toMatchObject({ km: 0, plannedKm: 8, ahead: true, hr: null });
    expect(empty).toMatchObject({ km: 0, plannedKm: 0, parts: ["予定なし"] });
  });
});

describe("figureDays, in part", () => {
  it("counts only what is still to come of a day half run", () => {
    const [today] = figureDays(
      days({
        [MONDAY]: {
          prescriptions: [
            row({ prescription_id: 1, target_km: 8 }),
            row({ prescription_id: 2, target_km: 5 }),
          ],
          activities: [run({ total_distance_km: 8 })],
        },
      }),
      [],
      MONDAY,
      NO_LADDER,
    );
    expect(today).toMatchObject({ plannedKm: 13, openKm: 5 });
  });

  it("draws the block's long run of a week not prescribed yet", () => {
    const step = { kind: "long", target_km: 16 } as never;
    const sunday = figureDays(days({}), [], "2026-04-10", (date) =>
      date === "2026-04-19" ? step : null,
    ).at(-1);
    expect(sunday).toMatchObject({ plannedKm: 16, openKm: 16, ahead: true });
  });

  it("leaves the plan out of a week read as runs only", () => {
    const [ran, off] = runDays(
      days({
        [MONDAY]: { prescriptions: [row()], activities: [run()] },
        "2026-04-14": { prescriptions: [row({ status: "skipped" })] },
      }),
      [],
      "2026-04-20",
    );
    expect(ran).toMatchObject({ plannedKm: 0, cap: null, hrOut: false });
    expect(ran.parts.join()).not.toMatch(/予定/);
    expect(off.parts).toEqual(["ランなし"]);
  });
});

describe("writtenRows", () => {
  it("sets the runs beside the plan and does not hold them against it", () => {
    const rows = writtenRows(
      days({ "2026-04-13": { activities: [run({ avg_heart_rate: 160 })] } }),
      [
        { ...row(), rating: "", date: MONDAY, comment: "軽く" },
        { date: "2026-04-14", session: "休養（移動日）", comment: "" },
      ],
      "2026-04-20",
    );
    expect(rows.slice(0, 3)).toMatchObject([
      { name: "イージー", hr: "145まで", amount: "8km", comment: "軽く" },
      { name: "走ったラン", hr: "平均160", hrOut: false, day: "" },
      { name: "休養（移動日）", hr: "", amount: "", day: "14 火" },
    ]);
    expect(rows).toHaveLength(8);
  });
});
