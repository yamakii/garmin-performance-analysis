import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { row, run, week } from "../../test/planBuilders";
import { fireEvent, render, screen, waitFor, within } from "../../test/utils";
import type { ActivitySummary, MonthPlan, PlanWeek } from "../../types";
import { addDays } from "../dates";
import { capText, changedRuns, fastFinish, longWeeks } from "./longWeeks";
import { monthWeeks } from "./monthDays";
import NextPlan from "./NextPlan";

/** A Wednesday; every number here is made up. */
const TODAY = "2026-04-15";

const BLOCKS = [
  {
    block_id: 1,
    phase: "base",
    title: "見本の土台",
    start_date: "2026-01-05",
    end_date: "2026-04-05",
    weight_mode: null,
    quality_sessions_per_week: 0,
    purpose: "ゆっくり距離に慣れる。",
    long_run_ladder: [
      { week_start: "2026-03-30", target_km: 20, hr_ceiling: 145, kind: "build" },
    ],
  },
  {
    block_id: 2,
    phase: "build",
    title: "見本の積み上げ",
    start_date: "2026-04-06",
    end_date: "2026-04-26",
    weight_mode: "維持",
    quality_sessions_per_week: 2,
    purpose: "後半に落ちない脚を作る。",
    long_run_ladder: [
      { week_start: "2026-04-06", target_km: 24, hr_ceiling: 145, kind: "build" },
      { week_start: "2026-04-13", target_km: 18, hr_ceiling: 155, kind: "cutback" },
      {
        week_start: "2026-04-20",
        target_km: 26,
        hr_ceiling: 155,
        kind: "build",
        note: "4/26 26km、終盤7kmをMP。前半はゆっくり",
      },
    ],
  },
  {
    block_id: 3,
    phase: "taper",
    title: "見本の仕上げ",
    start_date: "2026-04-27",
    end_date: "2026-05-10",
    weight_mode: "維持",
    quality_sessions_per_week: 1,
    purpose: "疲れを抜く。",
    long_run_ladder: [
      { week_start: "2026-04-27", target_km: 14, hr_ceiling: 145, kind: "taper" },
      { week_start: "2026-05-04", target_km: 42.195, hr_ceiling: 160, kind: "race" },
    ],
  },
];

function ran(
  id: number,
  date: string,
  km: number,
  values: Partial<ActivitySummary> = {},
): ActivitySummary {
  return {
    activity_id: id,
    activity_date: date,
    activity_name: null,
    total_distance_km: km,
    total_time_seconds: km * 400,
    avg_pace_seconds_per_km: 400,
    avg_heart_rate: 140,
    plan_label: null,
    flag_labels: [],
    story_lead: null,
    location_name: null,
    session_type: "easy",
    purpose: null,
    race_name: null,
    ...values,
  } as ActivitySummary;
}

const RUNS = [
  ran(1, "2026-04-02", 6),
  ran(2, "2026-04-05", 21.1, { session_type: "race", race_name: "見本ハーフ" }),
  ran(3, "2026-04-07", 7.2),
  ran(4, "2026-04-09", 5),
  ran(5, "2026-04-12", 24.3, { session_type: "long" }),
  ran(6, "2026-04-14", 9),
];

const planRun = (id: number, km: number) =>
  run({ activity_id: id, total_distance_km: km });

const WEEKS: Record<string, PlanWeek> = {
  "2026-04-06": week(
    "2026-04-06",
    {
      "2026-04-07": {
        prescriptions: [row({ prescription_id: 1, status: "done" })],
        activities: [planRun(3, 7.2)],
      },
      "2026-04-09": {
        prescriptions: [
          row({
            prescription_id: 2,
            session_type: "tempo",
            target_km: 9,
            status: "replaced",
          }),
        ],
        activities: [planRun(4, 5)],
      },
      "2026-04-10": {
        prescriptions: [row({ prescription_id: 3, status: "skipped" })],
      },
      "2026-04-11": {
        prescriptions: [
          row({
            prescription_id: 4,
            session_type: "strength",
            target_km: null,
            status: "skipped",
          }),
        ],
      },
      "2026-04-12": {
        prescriptions: [
          row({
            prescription_id: 5,
            session_type: "long",
            target_km: 24,
            status: "done",
          }),
        ],
        activities: [planRun(5, 24.3)],
      },
    },
    { review_exists: true },
  ),
  "2026-04-13": week(
    "2026-04-13",
    {
      "2026-04-14": {
        prescriptions: [row({ prescription_id: 6, status: "done" })],
        activities: [planRun(6, 9)],
      },
      "2026-04-18": {
        prescriptions: [
          row({
            prescription_id: 7,
            session_type: "long",
            target_km: 18,
            hr_high: 155,
          }),
        ],
      },
    },
    { review_exists: true },
  ),
};

function monthPlan(month: string): MonthPlan {
  const weeks = Array.from({ length: 5 }, (_, index) => {
    const start = addDays("2026-03-30", index * 7);
    return (
      WEEKS[start] ??
      week(
        start,
        {},
        start === "2026-04-20"
          ? { ladder_step: BLOCKS[1].long_run_ladder[2] }
          : {},
      )
    );
  });
  return {
    month,
    week_start_day: 0,
    weeks: month === "2026-04" ? weeks : [],
    blocks: BLOCKS,
    adherence: { prescribed: 0, done: 0, replaced: 0, skipped: 0, pending: 0 },
  };
}

function open({
  path = "/plan",
  changes = {},
  today = TODAY,
  heldMonth,
}: {
  path?: string;
  changes?: Record<string, unknown>;
  today?: string;
  /** A month whose plan never comes. */
  heldMonth?: string;
} = {}) {
  const served: Record<string, unknown> = {
    "/api/goal": {
      profile: {},
      goals: [
        {
          goal_id: 1,
          race_name: "見本マラソン",
          race_date: "2026-05-10",
          priority: "A",
          distance_km: 42.195,
          status: "active",
        },
      ],
      retrospectives: [],
    },
    "/api/plan/blocks": BLOCKS,
    "/api/activities": [...RUNS].reverse(),
    "/api/weekly-reviews": [
      {
        review_id: 1,
        week_start_date: "2026-04-13",
        week_end_date: "2026-04-19",
        review_data: { recommendations: ["土曜のロングは前半を抑える。"] },
      },
    ],
    ...changes,
  };
  const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://test");
    if (heldMonth != null && url.searchParams.get("month") === heldMonth) {
      return new Promise(() => {});
    }
    const body =
      url.pathname in served
        ? served[url.pathname]
        : url.pathname === "/api/plan/month"
          ? monthPlan(url.searchParams.get("month") ?? "")
          : undefined;
    return Promise.resolve(
      new Response(JSON.stringify(body ?? {}), {
        status: body == null ? 500 : 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
  });
  vi.stubGlobal("fetch", fetchMock);
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <NextPlan today={today} />
    </MemoryRouter>,
  );
  return { ...view, fetchMock };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const read = (figure: HTMLElement) => figure.getAttribute("aria-valuetext");

describe("NextPlan", () => {
  it("test_plan_opens_with_the_race_and_the_next_long_run", async () => {
    open();
    expect((await screen.findByText("本番まで")).parentElement).toHaveTextContent(
      "25日",
    );
    expect(
      screen.getByRole("heading", { level: 1, name: /見本マラソン.*5月10日/ }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("次のロングは4月18日の18km"),
    ).toBeInTheDocument();
    expect(screen.getByText("後半に落ちない脚を作る。")).toBeInTheDocument();
    expect(
      screen.getByText("ポイント練習は週2回。体重は維持。"),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("土曜のロングは前半を抑える。"),
    ).toBeInTheDocument();
  });

  it("test_plan_keeps_the_place_of_a_long_run_in_the_next_month", async () => {
    open({ today: "2026-04-29", heldMonth: "2026-05" });
    const below = await screen.findByRole("heading", { name: /^長期計画/ });
    const line = await screen.findByRole("status");
    await waitFor(() => expect(screen.getAllByRole("status")).toHaveLength(1));
    expect(
      line.compareDocumentPosition(below) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(line).toBeInTheDocument();
  });

  it("test_long_runs_planned_and_done", async () => {
    open();
    const figure = await screen.findByRole("slider", { name: "週ごとのロング" });
    // This week: still to come, with what has been run so far.
    expect(read(figure)).toContain("4月13日の週");
    expect(read(figure)).toContain("予定18km、心拍155まで、ここまで9.0km");
    // Back a week: what was run, what was asked, and the whole week.
    fireEvent.keyDown(figure, { key: "ArrowLeft" });
    expect(read(figure)).toContain("4/12のロング 24.3km、予定24km、週の合計36.5km");
    fireEvent.keyDown(figure, { key: "ArrowLeft" });
    expect(read(figure)).toContain("4/5の見本ハーフ 21.1km");
    // The last bar is the race.
    fireEvent.keyDown(figure, { key: "End" });
    expect(read(figure)).toContain("5月4日の週");
    expect(read(figure)).toContain("予定のレース42.2km、心拍160まで");
    expect(figure.querySelectorAll(".nx-s-planned")).toHaveLength(2);
    expect(figure.querySelector(".nx-bar-race")).not.toBeNull();
    expect(
      screen.getByText(
        "これからの心拍の上限は、本番ペースの入る週が155、レースが160です。",
      ),
    ).toBeInTheDocument();
  });

  it("test_long_figure_opens_to_the_finished_blocks", async () => {
    open();
    const figure = await screen.findByRole("slider", { name: "週ごとのロング" });
    fireEvent.keyDown(figure, { key: "Home" });
    expect(read(figure)).toContain("2月23日の週");
    fireEvent.click(screen.getByRole("button", { name: "終わった期間も見る" }));
    const longer = screen.getByRole("slider", { name: "週ごとのロング" });
    fireEvent.keyDown(longer, { key: "Home" });
    expect(read(longer)).toContain("1月5日の週");
    expect(read(longer)).toContain("ランなし");
  });

  it("test_month_grid_marks_skipped_and_changed", async () => {
    const { container } = open();
    const figure = await screen.findByRole("slider", {
      name: "2026年4月の計画と実績",
    });
    const looks = new Map(
      monthWeeks(monthPlan("2026-04"), TODAY, RUNS, 400)
        .flatMap(({ days }) => days)
        .map((day) => [day.date, day.look]),
    );
    expect(looks.get("2026-04-07")).toBe("easy");
    expect(looks.get("2026-04-09")).toBe("changed");
    expect(looks.get("2026-04-10")).toBe("missed");
    // A dropped strength session is no missed run.
    expect(looks.get("2026-04-11")).toBe("none");
    expect(looks.get("2026-04-12")).toBe("key");
    expect(looks.get("2026-04-18")).toBe("ahead");
    // The ladder's long run stands in for a week without a menu.
    expect(looks.get("2026-04-26")).toBe("ahead");
    expect(within(figure).getByText("変更")).toBeInTheDocument();
    expect(figure.querySelectorAll(".nx-bar-missed")).toHaveLength(1);
    // From Wednesday 15 up a week and on: what was asked instead.
    expect(read(figure)).toContain("4月15日 水曜");
    fireEvent.keyDown(figure, { key: "ArrowUp" });
    fireEvent.keyDown(figure, { key: "ArrowRight" });
    expect(read(figure)).toContain("別の内容で走った 5.0km");
    expect(read(figure)).toContain("予定はテンポ 9km");
    expect(
      screen.getByRole("link", { name: /別の内容で走った 5\.0km/ }),
    ).toHaveAttribute("href", expect.stringContaining("/activities/4"));
    fireEvent.keyDown(figure, { key: "ArrowRight" });
    expect(read(figure)).toContain("やめました");
    expect(container).toHaveTextContent(
      "予定したラン5本のうち4本を走り、うち1本は中身を変えました。ほかに筋トレなどを1回休みました。",
    );
  });

  it("test_month_keeps_the_kind_of_a_run_on_a_rest_day", () => {
    const plan = monthPlan("2026-04");
    const weeks = plan.weeks.map((entry) => ({
      ...entry,
      days: entry.days.map((day) =>
        day.date === "2026-04-07"
          ? {
              ...day,
              prescriptions: [
                row({ session_type: "rest", target_km: null, status: "replaced" }),
              ],
            }
          : day,
      ),
    }));
    const day = monthWeeks({ ...plan, weeks }, TODAY, RUNS, 400)
      .flatMap(({ days }) => days)
      .find(({ date }) => date === "2026-04-07");
    // Nothing was changed about a session: there was none.
    expect(day?.look).toBe("easy");
    expect(day?.parts).toHaveLength(1);
    expect(day?.parts[0].notes).toContain("予定は休み");
  });

  it("test_blocks_are_shown", async () => {
    open();
    await screen.findByRole("slider", { name: "週ごとのロング" });
    const fold = (name: string) => screen.getByText(name).closest("details")!;
    const now = within(fold("ビルド期"));
    expect(now.getByText(/4月6日–4月26日.*いま2\/3週目/)).toBeInTheDocument();
    expect(now.getByText("見本の積み上げ")).toBeInTheDocument();
    const rows = now.getAllByRole("row", { hidden: true });
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveAttribute("aria-current", "date");
    expect(rows[1]).toHaveTextContent("減らす心拍155まで18km");
    expect(
      within(fold("テーパー期")).getByText("疲れを抜く。"),
    ).toBeInTheDocument();
    expect(
      within(fold("終わった期間1つ")).getByText("ゆっくり距離に慣れる。"),
    ).toBeInTheDocument();
  });

  it("test_month_paging", async () => {
    const { fetchMock } = open();
    expect(
      await screen.findByRole("heading", { name: /^4月.走った距離/ }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("link", { name: "4/6–4/12のレビュー" }),
    ).toHaveAttribute("href", "/weekly-reviews/2026-04-06");
    fireEvent.click(screen.getByRole("button", { name: "前の月" }));
    expect(
      await screen.findByRole("heading", { name: /^3月.走った距離/ }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/plan/month?month=2026-03"),
    );
    expect(
      await screen.findByText("この月は、予定も走った記録もまだありません。"),
    ).toBeInTheDocument();
    // The rest of the page stays on today.
    expect(screen.getByRole("table", { name: "今週" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "今月" }));
    expect(
      await screen.findByRole("heading", { name: /^4月.走った距離/ }),
    ).toBeInTheDocument();
  });

  it("test_plan_opens_on_the_month_of_the_address", async () => {
    open({ path: "/plan?month=2025-12" });
    expect(
      await screen.findByRole("heading", { name: /^2025年12月/ }),
    ).toBeInTheDocument();
  });

  it("test_plan_reads_without_records_and_after_a_failure", async () => {
    const { unmount } = open({
      changes: {
        "/api/goal": { profile: {}, goals: [], retrospectives: [] },
        "/api/plan/blocks": [],
        "/api/activities": [],
        "/api/weekly-reviews": [],
      },
    });
    expect(
      await screen.findByText("これからのレースはまだ登録されていません"),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/長期計画はまだ登録されていません/),
    ).toBeInTheDocument();
    unmount();

    open({
      changes: {
        "/api/goal": undefined,
        "/api/plan/blocks": undefined,
        "/api/activities": undefined,
      },
    });
    // The rest of the page stands.
    expect(await screen.findByRole("table", { name: "今週" })).toBeInTheDocument();
    await waitFor(
      () => expect(screen.getAllByRole("alert").length).toBeGreaterThanOrEqual(3),
      { timeout: 5000 },
    );
    // No bars that would claim nothing was run.
    expect(screen.queryByRole("slider", { name: "週ごとのロング" })).toBeNull();
  });
});

describe("longWeeks", () => {
  const given = {
    blocks: BLOCKS,
    runs: RUNS,
    weekStart: "2026-04-13",
    today: TODAY,
    planWeeks: [] as PlanWeek[],
    pace: 400,
    everything: false,
  };
  const at = (start: string, planWeeks: PlanWeek[], today = TODAY) =>
    longWeeks({ ...given, planWeeks, today }).find(
      (candidate) => candidate.start === start,
    );
  const long = (date: string, values: Parameters<typeof row>[0]) => ({
    [date]: {
      prescriptions: [row({ session_type: "long", target_km: 15, ...values })],
    },
  });

  it("test_prescriptions_overrule_the_ladder", () => {
    // Prescribed without a long run: the ladder's one is off.
    const prescribed = week("2026-04-13", {
      "2026-04-14": { prescriptions: [row()], activities: [planRun(6, 9)] },
    });
    expect(at("2026-04-13", [prescribed])).toMatchObject({
      ahead: false,
      plannedKm: null,
    });
    // Not prescribed yet: the ladder is the plan.
    expect(at("2026-04-13", [week("2026-04-13")])).toMatchObject({
      ahead: true,
      plannedKm: 18,
    });
    // The same goes for a finished week and for the next one.
    for (const [start, day] of [
      ["2026-04-06", "2026-04-12"],
      ["2026-04-20", "2026-04-26"],
    ]) {
      expect(at(start, [week(start, long(day, {}))])).toMatchObject({
        plannedKm: 15,
        fastKm: 0,
      });
    }
  });

  it("test_long_run_not_done_on_its_day_is_no_longer_ahead", () => {
    const planned = [week("2026-04-13", long("2026-04-18", {}))];
    expect(at("2026-04-13", planned, "2026-04-18")?.ahead).toBe(true);
    expect(at("2026-04-13", planned, "2026-04-19")?.ahead).toBe(false);
  });

  it("test_race_pace_is_only_what_the_session_says", () => {
    const structure = [
      { step_type: "run" as const, distance_m: 5000, hr_high: 140 },
      { step_type: "run" as const, distance_m: 10000, hr_high: 150 },
    ];
    const paced = structure.map((step, index) =>
      index === 1
        ? { ...step, pace_low_s_per_km: 330, pace_high_s_per_km: 335 }
        : step,
    );
    const km = (values: Parameters<typeof row>[0]) =>
      at("2026-04-13", [week("2026-04-13", long("2026-04-18", values))])?.fastKm;
    // A higher cap alone is no race pace.
    expect(km({ purpose: "long_easy", structure })).toBe(0);
    expect(km({ purpose: "long_goal_pace", structure: paced })).toBe(10);
  });

  it("test_long_run_that_replaced_its_session_is_marked", () => {
    const changed = changedRuns([monthPlan("2026-04")]);
    expect([...changed]).toEqual([4]);
    const weeks = longWeeks({
      ...given,
      runs: RUNS.filter(({ activity_id: id }) => id !== 5),
      changed: new Set([3]),
    });
    expect(weeks.find(({ start }) => start === "2026-04-06")).toMatchObject({
      changed: true,
    });
  });

  it("test_fast_finish_is_read_only_where_the_note_says_it", () => {
    const km = (note: string, target_km = 20) => fastFinish({ note, target_km });
    expect(km("4/26 20km、終盤5kmを4/19で決めたペース")).toBe(5);
    expect(km("終盤3kmだけMP 5:00")).toBe(3);
    expect(km("イージー20km。次の週は終盤が大事")).toBe(0);
    expect(km("終盤5kmを少し速いペース")).toBe(0);
    expect(km("終盤12km以降は向かい風")).toBe(0);
  });

  it("test_cap_sentence_leaves_out_what_differs", () => {
    const weeks = longWeeks(given);
    expect(capText(weeks)).toContain("レースが160");
    // 145 and 155 on the easy weeks have no single cap to state.
    expect(capText(weeks)).not.toContain("ゆっくり走る週");
  });
});
