import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  expectNoPictographs,
  fireEvent,
  render,
  screen,
  within,
} from "../../test/utils";
import { addDays } from "../dates";
import NextHome from "./NextHome";

/** A Wednesday; the week starts on Monday. Every number here is made up. */
const TODAY = "2026-04-15";
const MONDAY = "2026-04-13";

const RUN = {
  session_type: "easy",
  title: "",
  target_km: null,
  target_minutes: 40,
  hr_high: 145,
  status: "prescribed",
  rationale: "脚が重ければ30分で終わり",
  revised_on: TODAY,
};

type Day = { prescriptions: object[]; activities: object[] };

function week(start: string, days: Record<string, Partial<Day>>) {
  return {
    week_start: start,
    week_end: addDays(start, 6),
    in_month: true,
    ladder_step: null,
    review_exists: true,
    adherence: {},
    days: Array.from({ length: 7 }, (_, index) => {
      const date = addDays(start, index);
      return {
        date,
        in_month: true,
        prescriptions: [],
        activities: [],
        ...days[date],
      };
    }),
  };
}

function plan(days: Record<string, Partial<Day>>) {
  return {
    month: "2026-04",
    week_start_day: 0,
    weeks: [week(MONDAY, days), week(addDays(MONDAY, 7), days)],
    blocks: [
      { phase: "build", start_date: "2026-04-06", end_date: "2026-05-03" },
    ],
    adherence: {},
  };
}

const baseline = (metric: string, mean: number, std: number) => ({
  metric,
  mean,
  std,
  today: mean,
  z: 0,
  flag: "within",
  adverse: false,
  n: 30,
});

const LAST_RUN = {
  activity_id: 71,
  activity_date: "2026-04-14",
  activity_name: null,
  total_distance_km: 12.3,
  total_time_seconds: 4920,
  avg_pace_seconds_per_km: 400,
  avg_heart_rate: 138,
  session_type: "easy",
  purpose: null,
  race_name: null,
  location_name: null,
  plan_label: "処方どおり",
  flag_labels: ["接地時間が長め"],
  story_lead: "最後まで落ち着いて走れました。",
};

let answers: Record<string, unknown>;

beforeEach(() => {
  answers = {
    "/api/plan/month": plan({
      [TODAY]: { prescriptions: [{ ...RUN, prescription_id: 1 }] },
      [addDays(TODAY, 1)]: {
        prescriptions: [
          {
            ...RUN,
            prescription_id: 2,
            session_type: "rest",
            target_minutes: null,
            hr_high: null,
            rationale: "用事のため",
          },
        ],
      },
    }),
    "/api/activities": [LAST_RUN],
    "/api/recovery-status": {
      date: TODAY,
      recommendation: "moderate",
      reasons: [],
    },
    "/api/daily-wellness": Array.from({ length: 14 }, (_, index) => ({
      date: addDays(TODAY, index - 13),
      resting_hr: index === 13 ? 58 : 51,
      hrv_overnight_ms: 60,
      sleep_seconds: 25200,
      sleep_score: 80,
      training_readiness: 70,
      body_battery_high: 90,
    })),
    "/api/wellness-baseline-deviation": {
      date: TODAY,
      rhr: baseline("rhr", 51, 2),
      hrv: baseline("hrv", 60, 5),
      readiness: baseline("readiness", 65, 15),
      overall_flag: true,
    },
    "/api/training-load": {
      current: { acwr: 1.1, acute_load_7d: 30, status: "optimal" },
      trend: { weeks: [] },
    },
    "/api/training-load/daily": Array.from({ length: 9 }, (_, index) => ({
      date: addDays(TODAY, index - 8),
      acwr: 1.1,
      acute_load_7d: 30,
    })),
    "/api/weekly-reviews": [
      {
        week_start_date: MONDAY,
        review_data: { recommendations: ["ロングは時間で終える。"] },
      },
    ],
    "/api/race-readiness": {
      current_vdot: 40,
      vdot_source: "objective",
      goal: { race_name: "春のフル", target_time_seconds: 14400 },
      progress: { predicted_time_seconds: 14520 },
    },
    "/api/goal": {
      goals: [
        {
          goal_id: 1,
          race_name: "春のフル",
          race_date: addDays(TODAY, 30),
          priority: "A",
          target_time_seconds: 14400,
        },
      ],
    },
    "/api/trends/narration/notice": null,
    "/api/activities/71/report": { plan: null, moments: [] },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation((url: string) => {
      const answer = answers[new URL(url, "http://x").pathname];
      return Promise.resolve(
        answer === undefined
          ? new Response("{}", { status: 500 })
          : new Response(JSON.stringify(answer)),
      );
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function open() {
  return render(
    <MemoryRouter>
      <NextHome todayIso={TODAY} />
    </MemoryRouter>,
  );
}

/** "40分" under 「イージー」. */
function lead(label: string): HTMLElement {
  return screen.getAllByText(label, { selector: "dt" })[0].parentElement!;
}

function setToday(day: Partial<Day>) {
  answers["/api/plan/month"] = plan({ [TODAY]: day });
}

describe("NextHome", () => {
  it("test_home_opens_with_amount_and_heart_rate_cap", async () => {
    const { container } = open();
    await screen.findByText("心拍の上限", { selector: "dt" });
    expect(lead("イージー")).toHaveTextContent("40分");
    expect(lead("心拍の上限")).toHaveTextContent("145");
    expect(screen.getByText("脚が重ければ30分で終わり。")).toBeInTheDocument();
    expect(screen.getByText("明日は休みです。")).toBeInTheDocument();

    // The body: only the resting heart rate is out, and says so in words.
    expect(
      await screen.findByText(/安静時心拍が、いつもの範囲を外れています。/),
    ).toBeInTheDocument();
    expect(screen.getByText("58")).toHaveClass("nx-t-out");
    expect(screen.getByText("1.10")).not.toHaveClass("nx-t-out");

    // Last run, coach and race.
    expect(
      screen.getByText("計画どおりに走れました。接地時間が長めです。"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("最後まで落ち着いて走れました。"),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("ロングは時間で終える。"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /今週.*ビルド期の2週目/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "春のフルまで30日" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/予測は目標より2分遅いタイムです。/),
    ).toBeInTheDocument();
    expectNoPictographs(container);
  });

  it("test_home_rest_day_and_finished_day", async () => {
    setToday({
      prescriptions: [
        { ...RUN, prescription_id: 1, session_type: "rest", rationale: "脚を休める" },
      ],
    });
    const rest = open();
    expect(await screen.findByText("今日は休み")).toBeInTheDocument();
    expect(screen.getAllByText("脚を休める。").length).toBeGreaterThan(0);
    rest.unmount();

    setToday({
      prescriptions: [{ ...RUN, prescription_id: 1 }],
      activities: [{ ...LAST_RUN, activity_id: 72, avg_heart_rate: 149 }],
    });
    answers["/api/activities"] = [
      { ...LAST_RUN, activity_id: 72, activity_date: TODAY },
      LAST_RUN,
    ];
    open();
    // Asked for in minutes, so answered in minutes: 12.3 km at 6:40.
    await screen.findByText("今日走った時間");
    expect(lead("今日走った時間")).toHaveTextContent("82分予定は40分12.3km");
    // Over the cap it was given: red.
    expect(screen.getByText("149", { selector: "dd" })).toHaveClass("nx-out");
    expect(
      screen.getByRole("link", { name: "このランを見る" }),
    ).toHaveAttribute("href", "/activities/72");
    expect(screen.queryByText("前回のラン")).not.toBeInTheDocument();
  });

  it("test_home_without_a_menu_and_with_a_dropped_one", async () => {
    setToday({});
    const none = open();
    expect(await screen.findByText("メニューなし")).toBeInTheDocument();
    none.unmount();

    setToday({
      prescriptions: [{ ...RUN, prescription_id: 1, status: "skipped" }],
    });
    open();
    expect(
      await screen.findByText(/今日のイージー 40分、心拍145まで\s*はやめました。/),
    ).toBeInTheDocument();
  });

  it("test_home_asks_to_review_before_running", async () => {
    answers["/api/recovery-status"] = {
      date: TODAY,
      recommendation: "rest",
      reasons: ["準備度が低い"],
    };
    setToday({
      prescriptions: [
        { ...RUN, prescription_id: 1, revised_on: addDays(TODAY, -1) },
      ],
    });
    open();
    expect(await screen.findByText("走る前に見直し")).toBeInTheDocument();
    const original = screen.getByRole("table", { name: "元のメニュー" });
    expect(within(original).getByText("40分")).toBeInTheDocument();
    expect(within(original).getByText("145まで")).toBeInTheDocument();
    // The week does not offer it as if nothing had been asked.
    const thisWeek = screen.getByRole("table", { name: "今週" });
    expect(within(thisWeek).getByText("走る前に見直し。")).toBeInTheDocument();
    expect(
      screen.queryByText("心拍の上限", { selector: "dt" }),
    ).not.toBeInTheDocument();
  });

  it("test_home_opens_with_the_reps_when_there_is_no_cap", async () => {
    setToday({
      prescriptions: [
        {
          ...RUN,
          prescription_id: 1,
          session_type: "threshold",
          purpose: "intervals",
          target_minutes: 12,
          hr_high: null,
          structure: [
            { step_type: "warmup", duration_minutes: 10, hr_high: 145 },
            {
              repeat_count: 3,
              steps: [
                {
                  step_type: "run",
                  duration_minutes: 4,
                  pace_low_s_per_km: 320,
                  pace_high_s_per_km: 326,
                },
                { step_type: "recovery", duration_seconds: 60 },
              ],
            },
          ],
        },
      ],
    });
    open();
    await screen.findByText("インターバル", { selector: "dt" });
    expect(lead("インターバル")).toHaveTextContent("25分");
    expect(lead("本編")).toHaveTextContent("4分×3本5:20〜5:26/km");
  });

  it("test_home_says_what_was_off_the_plan", async () => {
    const check = (axis: string, target: string, actual: string, status: string) => ({
      axis,
      target,
      actual,
      status,
      on_plan: status === "on_plan",
    });
    answers["/api/activities"] = [
      {
        ...LAST_RUN,
        plan_label: "ずれあり",
        flag_labels: ["接地時間が長め", "本編 1–2 km"],
      },
    ];
    answers["/api/activities/71/report"] = {
      plan: {
        checks: [
          check("intensity", "イージー", "イージー", "on_plan"),
          check("volume", "10.0km", "12.3km（123%）", "off_plan"),
          check("hr_ceiling", "140 bpm 以下", "超過 3:20（5%）", "off_plan"),
          check("strides", "4本", "-", "insufficient"),
        ],
      },
      moments: [{ label_ja: "本編 1–2 km" }],
    };
    open();
    const facts = await screen.findByText(/^計画と違ったのは/);
    expect(facts).toHaveTextContent(
      /^計画と違ったのは、量（10\.0kmの予定で12\.3km）と心拍上限（3分20秒超えた）です。接地時間が長めです。$/,
    );
  });

  it("test_home_keeps_the_place_of_what_was_off_the_plan", async () => {
    answers["/api/activities"] = [{ ...LAST_RUN, plan_label: "ずれあり" }];
    const served = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL) =>
      String(input).includes("/report")
        ? new Promise(() => {})
        : served(input),
    );
    open();
    // The sentence is there for a report that never comes, below the line.
    const facts = await screen.findByText("計画とはずれがありました。");
    expect(facts.previousElementSibling).toHaveTextContent("読み込んでいます");
  });

  it("test_home_says_the_time_over_the_cap_of_an_older_plan", async () => {
    answers["/api/activities"] = [
      { ...LAST_RUN, plan_label: "ずれあり", flag_labels: [] },
    ];
    // Its check holds the average heart rate, under the cap here.
    answers["/api/activities/71/report"] = {
      plan: {
        checks: [
          {
            axis: "hr_ceiling",
            target: "140 bpm 以下",
            actual: "138 bpm",
            status: "off_plan",
          },
        ],
        hr_ceiling: { bpm: 140, seconds_over: 600, pct_over: 20 },
      },
      moments: [],
    };
    open();
    expect(
      await screen.findByText("計画と違ったのは、心拍上限（10分超えた）です。"),
    ).toBeInTheDocument();
  });

  it("test_home_keeps_the_plan_sentence_without_a_report", async () => {
    delete answers["/api/activities/71/report"];
    answers["/api/activities"] = [
      { ...LAST_RUN, plan_label: "ずれあり", flag_labels: ["本編 1–2 km"] },
    ];
    open();
    expect(
      await screen.findByText("計画とはずれがありました。"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/本編/)).toBeNull();
  });

  it("test_home_figure_reads_a_pressed_day", async () => {
    open();
    const figure = await screen.findByRole("slider", {
      name: "今日の前後2週間",
    });
    expect(figure).toHaveAttribute(
      "aria-valuetext",
      expect.stringContaining("4月15日 水曜 予定 イージー 40分、心拍145まで"),
    );
    fireEvent.keyDown(figure, { key: "ArrowLeft" });
    expect(
      screen.getByText(/イージー 12\.3km 6:40\/km 平均心拍138/),
    ).toBeInTheDocument();
    expect(screen.getByText("51")).toBeInTheDocument();
    // A day still ahead has a plan and no readings.
    fireEvent.keyDown(figure, { key: "End" });
    expect(figure.getAttribute("aria-valuetext")).toBe("4月21日 火曜 予定なし");
  });

  it("test_home_compares_minutes_when_strides_are_added", async () => {
    setToday({
      prescriptions: [
        {
          ...RUN,
          prescription_id: 1,
          strides: { reps: 3, run_seconds: 20 },
        },
      ],
      activities: [{ ...LAST_RUN, activity_id: 72 }],
    });
    open();
    await screen.findByText("今日走った時間");
    expect(lead("今日走った時間")).toHaveTextContent(/^今日走った時間82分予定は40分 .*流し/);
    const thisWeek = await screen.findByRole("table", { name: "今週" });
    expect(within(thisWeek).getByText(/82分/)).toBeInTheDocument();
  });

  it("test_home_keeps_the_note_of_a_second_session", async () => {
    setToday({
      prescriptions: [
        { ...RUN, prescription_id: 1 },
        {
          ...RUN,
          prescription_id: 2,
          session_type: "strength",
          target_minutes: null,
          hr_high: null,
          rationale: "軽い負荷で",
        },
      ],
    });
    open();
    const thisWeek = await screen.findByRole("table", { name: "今週" });
    expect(within(thisWeek).getByText("軽い負荷で。")).toBeInTheDocument();
    expect(
      within(thisWeek).queryByText("脚が重ければ30分で終わり。"),
    ).not.toBeInTheDocument();
  });

  it("test_home_figure_and_week_agree_on_the_ladder_long_run", async () => {
    const answer = plan({});
    const sunday = addDays(MONDAY, 6);
    answers["/api/plan/month"] = {
      ...answer,
      weeks: answer.weeks.map((item, index) =>
        index === 0
          ? { ...item, ladder_step: { target_km: 21, target_minutes: null } }
          : item,
      ),
    };
    open();
    const thisWeek = await screen.findByRole("table", { name: "今週" });
    expect(within(thisWeek).getByText(/21km/)).toBeInTheDocument();
    const figure = await screen.findByRole("slider", {
      name: "今日の前後2週間",
    });
    for (let day = TODAY; day < sunday; day = addDays(day, 1)) {
      fireEvent.keyDown(figure, { key: "ArrowRight" });
    }
    expect(figure.getAttribute("aria-valuetext")).toMatch(
      /^4月19日 日曜 予定 .*21km/,
    );
  });

  it("test_home_says_when_the_prediction_fails", async () => {
    delete answers["/api/race-readiness"];
    answers["/api/goal"] = {
      goals: [{ goal_id: 1, race_name: "春のフル", race_date: addDays(TODAY, 30) }],
    };
    open();
    expect(
      await screen.findByText(/レースの予測を読み込めませんでした/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/まだ決めていません/)).not.toBeInTheDocument();
  });

  it("test_home_says_when_last_weeks_note_is_missing", async () => {
    answers["/api/trends/narration/notice"] = {
      period_start: "2026-04-06",
      period_end: "2026-04-12",
      reason: "sync",
    };
    open();
    expect(
      await screen.findByText(
        /4月6日から4月12日の週の解説を作れていません。データの同期ができていません。/,
      ),
    ).toBeInTheDocument();
  });

  it("test_home_keeps_the_rest_when_one_reading_fails", async () => {
    delete answers["/api/daily-wellness"];
    delete answers["/api/training-load/daily"];
    open();
    expect(
      await screen.findByText(/朝の記録を読み込めませんでした/),
    ).toBeInTheDocument();
    expect(screen.getByText(/負荷を読み込めませんでした/)).toBeInTheDocument();
    expect(lead("イージー")).toHaveTextContent("40分");
    expect(screen.getByRole("table", { name: "今週" })).toBeInTheDocument();
  });

  it("test_home_without_any_record", async () => {
    Object.assign(answers, {
      "/api/plan/month": { ...plan({}), weeks: [], blocks: [] },
      "/api/activities": [],
      "/api/daily-wellness": [],
      "/api/recovery-status": { date: null, recommendation: "unknown", reasons: [] },
      "/api/weekly-reviews": [],
      "/api/goal": { goals: [] },
    });
    open();
    expect(await screen.findByText("メニューなし")).toBeInTheDocument();
    expect(screen.getByText("今週の計画はまだありません。")).toBeInTheDocument();
    expect(
      await screen.findByText(/目標のレースはまだありません。/),
    ).toBeInTheDocument();
    expect(screen.getByText("ランの記録がまだありません。")).toBeInTheDocument();
  });
});
