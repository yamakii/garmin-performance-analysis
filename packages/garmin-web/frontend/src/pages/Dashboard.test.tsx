import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "../test/utils";
import { toIsoDate, weekEndIso } from "../utils/format";
import Dashboard from "./Dashboard";

// echarts requires a real canvas; mock the modular wrapper out for jsdom.
vi.mock("../lib/echarts", () => ({
  echarts: {
    init: () => ({
      setOption: vi.fn(),
      resize: vi.fn(),
      dispose: vi.fn(),
    }),
  },
}));

vi.mock("../api/client", () => ({
  fetchActivities: vi.fn(),
  fetchGoal: vi.fn(),
  fetchMonthPlan: vi.fn(),
  fetchRaceReadiness: vi.fn(),
  fetchWeeklyReviews: vi.fn(),
}));

vi.mock("../api/recovery", () => ({
  fetchFormAnomalyFlags: vi.fn(),
  fetchRecoveryStatus: vi.fn(),
  fetchRecoveryTrend: vi.fn(),
  fetchWellnessBaselineDeviation: vi.fn(),
}));

vi.mock("../api/training_load", () => ({
  fetchTrainingLoad: vi.fn(),
}));

vi.mock("../api/trends", () => ({
  fetchNarrationNotice: vi.fn(),
}));

import {
  fetchActivities,
  fetchGoal,
  fetchMonthPlan,
  fetchRaceReadiness,
  fetchWeeklyReviews,
} from "../api/client";
import {
  fetchRecoveryStatus,
  fetchRecoveryTrend,
  fetchWellnessBaselineDeviation,
} from "../api/recovery";
import { fetchTrainingLoad } from "../api/training_load";
import { fetchNarrationNotice } from "../api/trends";

const RECOVERY_STATUS = {
  date: "2026-07-02",
  recommendation: "easy",
  score: 59,
  reasons: ["HRVが2夜連続でベースラインを下回っています"],
  training_readiness: 59,
  body_battery_high: 80,
  sleep_score: 61,
  sleep_seconds: 25920,
};

const BASELINE = {
  date: "2026-07-02",
  hrv: { metric: "hrv", mean: 60, std: 5, today: 51, z: -1.69, flag: "low", adverse: true, n: 30 },
  readiness: { metric: "readiness", mean: 70, std: 8, today: 59, z: -1.3, flag: "within", adverse: false, n: 30 },
  rhr: { metric: "rhr", mean: 45, std: 2, today: 48, z: 1.24, flag: "high", adverse: true, n: 30 },
  overall_flag: true,
};

const LOAD = {
  current: {
    end_date: "2026-07-01",
    acute_load_7d: 26.4,
    chronic_load_28d_weekly: 25.9,
    acwr: 1.02,
    status: "optimal",
    load_metric: "distance_km",
  },
  trend: {
    weeks: [
      { week_start: "2026-06-22", load_km: 26.4, acwr: 0.99, status: "optimal" },
      { week_start: "2026-06-29", load_km: 6.5, acwr: 1.02, status: "optimal" },
    ],
    load_metric: "distance_km",
  },
};

const RECOVERY_TREND = {
  weeks: 8,
  rhr: { median_7d: 45, median_30d: 45, rhr_trend: "stable" },
  hrv: { latest_ms: 51, status: "low", hrv_below_baseline_days: 2, under_recovery: true },
  series: [
    { date: "2026-06-30", resting_hr: 45, hrv_overnight_ms: 47 },
    { date: "2026-07-01", resting_hr: 48, hrv_overnight_ms: 51 },
  ],
};

const READINESS = {
  current_vdot: 44.0,
  vdot_source: "objective",
  predicted_times: { full: 12734 },
  goal: {
    race_name: "さいたまマラソン",
    race_date: null,
    distance_km: 42.195,
    target_time_seconds: 16200,
  },
  progress: {
    predicted_time_seconds: 12734,
    gap_seconds: -3466,
    pace_gap_sec_per_km: -82.1,
    weeks_remaining: null,
    status: "ahead",
  },
};

const GOAL = {
  profile: { current_focus: null, focus_notes: null, updated_at: null },
  goals: [
    {
      goal_id: 25,
      race_name: "さいたまマラソン",
      race_date: null,
      priority: "A",
      goal_type: "marathon",
      distance_km: 42.195,
      target_time_seconds: 16200,
      status: "active",
      notes: null,
    },
  ],
  retrospectives: [],
};

const ACTIVITIES = [
  {
    activity_id: 2001,
    activity_date: "2026-06-30",
    activity_name: "イージーラン",
    session_type: "easy",
    total_distance_km: 6.47,
    total_time_seconds: 2940,
    avg_pace_seconds_per_km: 454,
    avg_heart_rate: 145,
    plan_label: "処方どおり",
    flag_labels: [],
    story_lead: "有酸素ベースとして安定しました。",
  },
];

/**
 * A plan week built around the real "today", so the verdict, the TODAY cell
 * and the week caption are all exercised without pinning the clock.
 */
function makeCurrentWeek() {
  const today = new Date();
  const weekStart = new Date(today);
  weekStart.setDate(weekStart.getDate() - 3);
  const weekStartIso = toIsoDate(weekStart);
  const todayIso = toIsoDate(today);
  const days = Array.from({ length: 7 }, (_, offset) => {
    const day = new Date(weekStart);
    day.setDate(day.getDate() + offset);
    const date = toIsoDate(day);
    return {
      date,
      in_month: true,
      prescriptions:
        date === todayIso
          ? [
              {
                prescription_id: 1,
                session_type: "easy",
                title: "イージー 10km",
                target_km: 10,
                target_minutes: null,
                hr_high: 145,
                status: "prescribed",
              },
            ]
          : [],
      activities: [],
    };
  });
  return {
    week_start: weekStartIso,
    week_end: weekEndIso(weekStartIso) ?? todayIso,
    in_month: true,
    ladder_step: null,
    review_exists: true,
    adherence: { prescribed: 1, done: 0, replaced: 0, skipped: 0, pending: 1 },
    days,
  };
}

const CURRENT_WEEK = makeCurrentWeek();

const MONTH_PLAN = {
  month: CURRENT_WEEK.week_start.slice(0, 7),
  week_start_day: 0,
  weeks: [CURRENT_WEEK],
  blocks: [],
  adherence: { prescribed: 1, done: 0, replaced: 0, skipped: 0, pending: 1 },
};

const REVIEW = {
  review_id: 24,
  user_id: "default",
  week_start_date: CURRENT_WEEK.week_start,
  week_end_date: CURRENT_WEEK.week_end,
  review_date: CURRENT_WEEK.week_start,
  review_data: {
    recommendations: ["ロング走は時間×HRで管理"],
  },
  created_at: CURRENT_WEEK.week_start,
  agent_name: "weekly-review",
  agent_version: "1.3",
};

function mockAll() {
  vi.mocked(fetchMonthPlan).mockResolvedValue(MONTH_PLAN as never);
  vi.mocked(fetchRecoveryStatus).mockResolvedValue(RECOVERY_STATUS as never);
  vi.mocked(fetchWellnessBaselineDeviation).mockResolvedValue(
    BASELINE as never,
  );
  vi.mocked(fetchWeeklyReviews).mockResolvedValue([REVIEW] as never);
  vi.mocked(fetchTrainingLoad).mockResolvedValue(LOAD as never);
  vi.mocked(fetchRecoveryTrend).mockResolvedValue(RECOVERY_TREND as never);
  vi.mocked(fetchRaceReadiness).mockResolvedValue(READINESS as never);
  vi.mocked(fetchGoal).mockResolvedValue(GOAL as never);
  vi.mocked(fetchActivities).mockResolvedValue(ACTIVITIES as never);
  vi.mocked(fetchNarrationNotice).mockResolvedValue(null);
}

function renderDashboard() {
  return render(
    <MemoryRouter>
      <Dashboard />
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("Dashboard", () => {
  it("test_dashboard_renders_all_blocks_on_success", async () => {
    mockAll();
    renderDashboard();

    // ① 今日やること: the heading is the session; the body is the reason.
    expect(await screen.findByText("イージー 10km。")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      /^イージー 10km。心拍 145 以下。$/,
    );
    expect(
      screen.getByText(/HRV・安静時心拍がいつもの範囲の外。/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "体調 →" })).toHaveAttribute(
      "href",
      "/condition",
    );

    // ② 今朝の数値: four readings, each linked into /condition.
    expect(await screen.findByText("HRV 夜間")).toBeInTheDocument();
    expect(screen.getByText("安静時心拍")).toBeInTheDocument();
    expect(screen.getByText("睡眠 / 準備度")).toBeInTheDocument();
    expect(screen.getByText("負荷 ACWR")).toBeInTheDocument();
    expect(screen.getByText("1.02")).toBeInTheDocument();
    expect(screen.getByText(/Garmin基準割れ 2日連続/)).toHaveClass(
      "text-status-warn",
    );

    // ③ 今週: seven days with today marked, plus the coach note.
    expect(
      await screen.findByRole("heading", { level: 2, name: "今週" }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(7);
    expect(screen.getByText("今日")).toBeInTheDocument();
    expect(screen.getByText("ロング走は時間×HRで管理")).toBeInTheDocument();

    // ④ 進捗: the featured race and the last run.
    expect(
      await screen.findByText("さいたまマラソン · A"),
    ).toBeInTheDocument();
    expect(screen.getByText(/前回 · 06\/30 TUE · イージー/)).toBeInTheDocument();
    // The last run's headline and coach sentence, joined in by the list query
    // (#1254) — a single run carries no grade any more (#1247).
    expect(screen.getByText("処方どおり")).toBeInTheDocument();
    expect(
      screen.getByText(/有酸素ベースとして安定しました。/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "すべてのラン →" }),
    ).toBeInTheDocument();
  });

  it("test_home_acwr_note_names_the_last_seven_days", async () => {
    mockAll();
    renderDashboard();

    // The same words as 体調: the km are the seven days the ratio is made of,
    // not a calendar week (#1835).
    expect(
      await screen.findByText("最適 · 直近7日 26.4km"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/ 週 6\.5km/)).not.toBeInTheDocument();
  });

  it("test_dashboard_week_caption_states_the_distance_run", async () => {
    mockAll();
    const days = CURRENT_WEEK.days.map((day, index) =>
      index < 2
        ? {
            ...day,
            activities: [
              {
                activity_id: 9000000200 + index,
                activity_name: "ジョグ",
                total_distance_km: 8.2,
                avg_pace_seconds_per_km: 380,
                avg_heart_rate: 140,
              },
            ],
          }
        : day,
    );
    vi.mocked(fetchMonthPlan).mockResolvedValue({
      ...MONTH_PLAN,
      weeks: [{ ...CURRENT_WEEK, days }],
    } as never);
    renderDashboard();

    // Not the planned distance: a session prescribed by time has none.
    expect(await screen.findByText(/走った 16\.4km/)).toBeInTheDocument();
    expect(screen.queryByText(/計画 10km/)).not.toBeInTheDocument();
  });

  it("test_dashboard_says_when_the_narration_is_missing", async () => {
    mockAll();
    vi.mocked(fetchNarrationNotice).mockResolvedValue({
      period_start: "2026-12-21",
      period_end: "2026-12-27",
      reason: "sign_in",
    });
    renderDashboard();

    expect(
      await screen.findByText(/12\/21〜12\/27 の解説を作れていません/),
    ).toBeInTheDocument();
  });

  it("test_dashboard_coach_note_markdown", async () => {
    mockAll();
    vi.mocked(fetchWeeklyReviews).mockResolvedValue([
      {
        ...REVIEW,
        review_data: {
          recommendations: ["装備は **長丈のインナー** で走る"],
        },
      },
    ] as never);
    renderDashboard();

    // The weekly review's sentence is markdown (#1150), so the emphasis is
    // rendered rather than printed as asterisks.
    const strong = await screen.findByText("長丈のインナー");
    expect(strong.tagName).toBe("STRONG");
    expect(document.body.textContent).not.toContain("**");
  });

  it("test_home_sleep_note_shows_duration", async () => {
    mockAll();
    renderDashboard();

    // The sleep cell's supporting line is how long the night was — the number
    // a low score is read against. Body Battery lives on Condition and no
    // longer spends this line (#1153).
    const sleep = await screen.findByText("睡眠 / 準備度");
    const cell = sleep.parentElement;
    expect(cell?.textContent).toContain("睡眠 7時間12分");
    expect(cell?.textContent).not.toContain("Body Battery");
    expect(document.body.textContent).not.toContain("Body Battery");
  });

  it("names a readiness outside its usual range in its own cell", async () => {
    mockAll();
    vi.mocked(fetchWellnessBaselineDeviation).mockResolvedValue({
      ...BASELINE,
      readiness: { ...BASELINE.readiness, adverse: true },
    } as never);
    renderDashboard();

    expect(
      await screen.findByText(/準備度はいつもの 62–78 より低い/),
    ).toHaveClass("text-status-warn");
  });

  it("test_dashboard_no_duplicate_vitals", async () => {
    mockAll();
    renderDashboard();

    // The HRV reading is stated once: the hero chips and the tile row that
    // used to repeat it are gone (#1117).
    expect(await screen.findByText("51")).toBeInTheDocument();
    expect(screen.getAllByText("51")).toHaveLength(1);
  });

  it("test_home_shows_what_tomorrow_asks_for", async () => {
    mockAll();
    const next = new Date();
    next.setDate(next.getDate() + 1);
    const days = CURRENT_WEEK.days.map((day) =>
      day.date === toIsoDate(next)
        ? {
            ...day,
            prescriptions: [
              {
                prescription_id: 2,
                session_type: "threshold",
                title: "4分×3",
                target_km: null,
                target_minutes: 12,
                hr_high: 165,
                rationale: "脚が重ければ2本で終える",
                status: "prescribed",
                structure: [
                  { step_type: "warmup", duration_minutes: 10 },
                  {
                    repeat_count: 3,
                    steps: [
                      { step_type: "run", duration_minutes: 4 },
                      { step_type: "recovery", duration_seconds: 60 },
                    ],
                  },
                  { step_type: "cooldown", duration_minutes: 5 },
                ],
              },
            ],
          }
        : day,
    );
    vi.mocked(fetchMonthPlan).mockResolvedValue({
      ...MONTH_PLAN,
      weeks: [{ ...CURRENT_WEEK, days }],
    } as never);
    renderDashboard();

    const tomorrow = await screen.findByRole("region", { name: "明日" });
    expect(tomorrow).toHaveTextContent("4分×3本");
    expect(tomorrow).toHaveTextContent(/ 30分/);
    expect(tomorrow).toHaveTextContent("脚が重ければ2本で終える");
  });

  it("finds tomorrow in the next month's plan, and says when it is off", async () => {
    mockAll();
    const next = new Date();
    next.setDate(next.getDate() + 1);
    const tomorrowIso = toIsoDate(next);
    const long = {
      prescription_id: 3,
      session_type: "long",
      title: "ロング",
      target_km: 20,
      target_minutes: null,
      hr_high: 150,
      status: "skipped",
    };
    const thisMonth = {
      ...MONTH_PLAN,
      weeks: [
        {
          ...CURRENT_WEEK,
          days: CURRENT_WEEK.days.filter((day) => day.date < tomorrowIso),
        },
      ],
    };
    const nextMonth = {
      ...MONTH_PLAN,
      weeks: [
        {
          ...CURRENT_WEEK,
          days: [
            {
              date: tomorrowIso,
              in_month: true,
              prescriptions: [long],
              activities: [],
            },
          ],
        },
      ],
    };
    vi.mocked(fetchMonthPlan).mockImplementation((month) =>
      Promise.resolve((month == null ? thisMonth : nextMonth) as never),
    );
    renderDashboard();

    const tomorrow = await screen.findByRole("region", { name: "明日" });
    expect(tomorrow).toHaveTextContent("ロング 20kmはやめました");
    expect(tomorrow).not.toHaveTextContent("150 以下");
  });

  it("keeps the older session in view while it asks for a review", async () => {
    mockAll();
    const todayIso = toIsoDate(new Date());
    vi.mocked(fetchRecoveryStatus).mockResolvedValue({
      ...RECOVERY_STATUS,
      date: todayIso,
      recommendation: "rest",
    } as never);
    const days = CURRENT_WEEK.days.map((day) => ({
      ...day,
      prescriptions: day.prescriptions.map((row) => ({
        ...row,
        revised_on: "2020-01-01",
      })),
    }));
    vi.mocked(fetchMonthPlan).mockResolvedValue({
      ...MONTH_PLAN,
      weeks: [{ ...CURRENT_WEEK, days }],
    } as never);
    renderDashboard();

    expect(await screen.findByText("走る前に見直し。")).toBeInTheDocument();
    expect(screen.getByText("元のメニュー")).toBeInTheDocument();
    expect(screen.getByText("イージー 10km")).toBeInTheDocument();
  });

  it("keeps the page alive when supplementary endpoints fail", async () => {
    mockAll();
    vi.mocked(fetchRaceReadiness).mockRejectedValue(new Error("boom"));
    vi.mocked(fetchGoal).mockRejectedValue(new Error("boom"));
    vi.mocked(fetchWellnessBaselineDeviation).mockRejectedValue(
      new Error("boom"),
    );
    renderDashboard();

    expect(await screen.findByText("イージー 10km。")).toBeInTheDocument();
    expect(await screen.findByText("HRV 夜間")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    // The race column degrades away; the last run still renders.
    expect(screen.queryByText("さいたまマラソン · A")).not.toBeInTheDocument();
    expect(
      await screen.findByText(/前回 · 06\/30 TUE · イージー/),
    ).toBeInTheDocument();
  });

  it("test_dashboard_card_error_isolated", async () => {
    mockAll();
    vi.mocked(fetchTrainingLoad).mockRejectedValue(new Error("db down"));
    renderDashboard();

    // The failing endpoint degrades into a retryable alert in place of the
    // vitals row…
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "今朝の数値の読み込みに失敗しました: db down",
    );
    expect(alert).toHaveClass("bg-bad-tint");
    expect(screen.getByRole("button", { name: "再試行" })).toBeInTheDocument();

    // …while every other block still renders (no page-level banner).
    expect(await screen.findByText("イージー 10km。")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "今週" })).toBeInTheDocument();
    expect(
      await screen.findByText(/前回 · 06\/30 TUE · イージー/),
    ).toBeInTheDocument();
    expect(screen.queryByText("HRV 夜間")).not.toBeInTheDocument();
  });
});
