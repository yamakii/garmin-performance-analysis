import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "../test/utils";
import ActivityDetail from "./ActivityDetail";
import type {
  ActivityDetailResponse,
  GoalRace,
  RunFlowData,
  RunFlowSegment,
  RunFlowStep,
  RunMoment,
  RunReport,
  SectionsResponse,
  SimilarRun,
  SplitAnomaliesResponse,
  SplitRow,
  TrackPoint,
} from "../types";

/** Splits shorter than this are lap-press fragments (the report's rule). */
const FRAGMENT_KM = 0.4;

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * The `flow` block the report ships for a plain run: one segment per real
 * split, the lap presses counted as fragments, all of it one step.
 */
function flowFor(
  splits: SplitRow[],
  overrides: Partial<RunFlowData> = {},
): RunFlowData {
  const segments: RunFlowSegment[] = [];
  let km = 0;
  let seconds = 0;
  let fragmentCount = 0;
  let fragmentKm = 0;
  for (const split of splits) {
    const distance = split.distance ?? 0;
    const duration = split.duration_seconds ?? 0;
    const startKm = round3(km);
    const startS = seconds;
    km += distance;
    seconds += duration;
    if (distance >= FRAGMENT_KM) {
      segments.push({
        split_from: split.split_index,
        split_to: split.split_index,
        step_id: "s1",
        start_km: startKm,
        end_km: round3(km),
        start_s: startS,
        end_s: seconds,
        pace_s_per_km: split.pace_seconds_per_km,
        avg_hr: split.heart_rate,
        max_hr: split.heart_rate,
      });
    } else {
      fragmentCount += 1;
      fragmentKm += distance;
    }
  }
  return {
    axis: "distance",
    total_km: round3(km),
    total_s: seconds,
    segments,
    steps: [
      flowStep("s1", ["本編", "本編"], [1, splits.length], {
        distance_km: round3(km),
        duration_s: seconds,
      }),
    ],
    fragments: { count: fragmentCount, distance_km: round3(fragmentKm) },
    ...overrides,
  };
}

function flowStep(
  id: string,
  labels: [string, string],
  laps: [number, number],
  overrides: Partial<RunFlowStep> = {},
): RunFlowStep {
  return {
    id,
    role: "run",
    label_ja: labels[0],
    short_ja: labels[1],
    rep_no: null,
    split_from: laps[0],
    split_to: laps[1],
    start_km: 0,
    end_km: 0,
    start_s: 0,
    end_s: 0,
    distance_km: 0,
    duration_s: 0,
    pace_s_per_km: null,
    avg_hr: null,
    max_hr: null,
    is_long: true,
    ...overrides,
  };
}

// echarts requires a real canvas; mock the modular wrapper out for jsdom.
vi.mock("../lib/echarts", () => ({
  echarts: {
    init: () => ({
      setOption: vi.fn(),
      resize: vi.fn(),
      dispose: vi.fn(),
      dispatchAction: vi.fn(),
      on: vi.fn(),
      getZr: () => ({ on: vi.fn() }),
    }),
  },
}));

const BASE_DETAIL: ActivityDetailResponse = {
  activity: {
    activity_id: 123,
    activity_date: "2025-10-09",
    activity_name: "Morning Run",
    total_distance_km: 5.66,
    total_time_seconds: 2186,
    avg_pace_seconds_per_km: 386,
    avg_heart_rate: 144,
  },
  splits: [
    {
      activity_id: 123,
      split_index: 1,
      distance: 1.0,
      duration_seconds: 386,
      pace_seconds_per_km: 386,
      heart_rate: 144,
      cadence: 168,
      power: 250,
    },
  ],
  hr_zones: [],
  performance_trends: null,
  form_evaluations: null,
  vo2_max: null,
  lactate_threshold: null,
};

/** A run with no prescription, no flagged signal and no scenes. */
const BASE_REPORT: RunReport = {
  activity_id: 123,
  activity_date: "2025-10-09",
  intensity_category: "easy",
  headline: { plan_label: "処方なし", flag_count: 0, flag_labels: [] },
  plan: null,
  signals: [],
  zones: [],
  moments: [],
  flow: flowFor(BASE_DETAIL.splits),
  recurrence: [],
  phases: [],
  conditions: {
    temp_c: null,
    humidity_pct: null,
    wind_mps: null,
    terrain: null,
    elevation_gain_m: null,
  },
  vs_previous: null,
  next_run_target: null,
  next_session: null,
};

const NO_SPLIT_ANOMALIES: SplitAnomaliesResponse = {
  activity_id: 123,
  total: 0,
  material: 0,
  splits: [],
};

function stubFetch(opts: {
  detail: ActivityDetailResponse;
  sections: SectionsResponse;
  track: TrackPoint[];
  report?: RunReport;
  timeSeries?: unknown;
  splitAnomalies?: SplitAnomaliesResponse;
  splitAnomaliesStatus?: number;
  similarRun?: SimilarRun | null;
  goals?: GoalRace[];
  activities?: unknown[];
}) {
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      let body: unknown;
      let status = 200;
      if (url.endsWith("/api/goal")) {
        body = { profile: null, goals: opts.goals ?? [], retrospectives: [] };
      } else if (url.endsWith("/api/activities")) {
        body = opts.activities ?? [];
      } else if (url.includes("/sections/versions")) {
        body = [];
      } else if (url.includes("/sections")) {
        body = opts.sections;
      } else if (url.includes("/report")) {
        body = opts.report ?? BASE_REPORT;
      } else if (url.includes("/split-anomalies")) {
        body = opts.splitAnomalies ?? NO_SPLIT_ANOMALIES;
        status = opts.splitAnomaliesStatus ?? 200;
      } else if (url.includes("/time-series")) {
        body = opts.timeSeries ?? { timestamps: [], metrics: {} };
      } else if (url.includes("/track")) {
        body = { points: opts.track };
      } else if (url.includes("/similar-run")) {
        body = { similar_run: opts.similarRun ?? null };
      } else {
        body = opts.detail;
      }
      return Promise.resolve(
        new Response(JSON.stringify(body), {
          status,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }),
  );
}

function renderDetail() {
  return render(
    <MemoryRouter initialEntries={["/activities/123"]}>
      <Routes>
        <Route path="/activities/:id" element={<ActivityDetail />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The page is up once its first section is. */
async function pageLoaded() {
  await screen.findByRole("region", { name: "このランの数値" });
}

describe("ActivityDetail order", () => {
  it("test_blocks_follow_the_order_of_the_questions", async () => {
    stubFetch({
      detail: LONG_RUN_DETAIL,
      sections: noteSections(),
      track: [],
      report: {
        ...LONG_RUN_REPORT,
        signals: [
          {
            family: "form",
            metric: "gct",
            label_ja: "接地時間",
            unit: "ms",
            today: 260,
            expected: 256,
            normal_low: 248,
            normal_high: 262,
            z: 0.4,
            status: "within",
            adverse: false,
            streak: 0,
            reason: null,
          },
        ],
        conditions: { ...LONG_RUN_REPORT.conditions, temp_c: 12 },
      },
    });
    renderDetail();
    await pageLoaded();

    // The coach's reading first, then how it unfolded, then the checks: the
    // page answers in the order a runner asks (#1766).
    expect(
      screen
        .getAllByRole("heading", { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual([
      "コーチの総評",
      "ランの流れ",
      "計画との照合",
      "いつもと比べて",
      "コースと条件",
    ]);
    expect(
      within(
        document.getElementById("section-flow") as HTMLElement,
      ).getByRole("heading", { name: "1kmごとの記録" }),
    ).toBeInTheDocument();
  });

  it("test_next_session_only_when_the_plan_names_it", async () => {
    const planned: NonNullable<RunReport["next_session"]> = {
      source: "prescription",
      date: "2025-10-11",
      days_ahead: 2,
      session_type: "easy",
      session_label_ja: "イージー",
      title: null,
      target_km: 8,
      target_minutes: null,
      hr_low: null,
      hr_high: 150,
    };
    stubFetch({
      detail: BASE_DETAIL,
      sections: {},
      track: [],
      report: { ...BASE_REPORT, next_session: planned },
    });
    const { unmount } = renderDetail();
    expect(await screen.findByText("10/11（2日後）")).toBeInTheDocument();
    unmount();

    // A projection of today's run is not a plan (#1358).
    stubFetch({
      detail: BASE_DETAIL,
      sections: {},
      track: [],
      report: {
        ...BASE_REPORT,
        next_session: { ...planned, source: "same_type" },
      },
    });
    renderDetail();
    await pageLoaded();
    expect(screen.queryByText("次のセッション")).toBeNull();
  });
});

describe("ActivityDetail race day", () => {
  it("test_race_page_opens_with_the_result", async () => {
    const splits = Array.from({ length: 21 }, (_, i) => ({
      ...BASE_DETAIL.splits[0],
      split_index: i + 1,
      duration_seconds: i < 10 ? 330 : 340,
    }));
    stubFetch({
      detail: {
        ...BASE_DETAIL,
        activity: {
          ...BASE_DETAIL.activity,
          total_distance_km: 21.1,
          total_time_seconds: 7000,
        },
        splits,
      },
      sections: {},
      track: [],
      report: {
        ...BASE_REPORT,
        headline: { plan_label: "処方どおり", flag_count: 0, flag_labels: [] },
      },
      goals: [
        {
          goal_id: 1,
          race_name: "川沿いハーフ",
          race_date: "2025-10-09",
          priority: "B",
          goal_type: "half",
          distance_km: 21.0975,
          target_time_seconds: 7200,
          status: "completed",
          notes: null,
          official_net_seconds: 6990,
          official_gross_seconds: 7020,
          official_status: "provisional",
        },
      ],
      activities: [
        {
          activity_id: 78,
          activity_date: "2025-03-02",
          activity_name: "ラン",
          total_distance_km: 21.1,
          total_time_seconds: 7400,
          race_name: "前のハーフ",
          official_net_seconds: 7360,
          official_status: "final",
        },
        {
          activity_id: 77,
          activity_date: "2024-10-13",
          activity_name: "ラン",
          total_distance_km: 21.2,
          total_time_seconds: 7300,
        },
      ],
    });
    renderDetail();
    await pageLoaded();

    expect(
      screen.getByRole("heading", { level: 1, name: "川沿いハーフ" }),
    ).toBeInTheDocument();
    // The net time leads; the other two are for this page only (#1852).
    expect(screen.getByRole("region", { name: "ゴールタイム" })).toHaveTextContent(
      "1:56:30 速報目標 2:00:00 より 3分30秒 速いグロス 1:57:00 · 時計 1:56:40",
    );
    expect(document.body.textContent).not.toContain("処方どおり");
    expect(
      screen.getByRole("region", { name: "ペースの運び" }),
    ).toHaveTextContent("はじめの10km5:30/km");
    const earlier = await screen.findByRole("region", {
      name: "同じ距離のこれまで",
    });
    // Net with net; a run without a net time is compared by the watch.
    expect(earlier).toHaveTextContent(
      "2025/03/02前のハーフ2:02:40今回が6分10秒 速い" +
        "2024/10/132:01:40 時計今回が5分00秒 速い（時計どうし）",
    );
    expect(
      screen.getByRole("link", { name: "2024/10/13" }),
    ).toHaveAttribute("href", "/activities/77");
    // The two comparisons made for training runs are folded away.
    expect(
      screen.getByText("計画との照合・いつもと比べて").closest("details"),
    ).not.toHaveAttribute("open");
  });
});

describe("ActivityDetail plan card", () => {
  const PLANNED_REPORT: RunReport = {
    ...BASE_REPORT,
    plan: {
      verdict: "✅",
      title: "ロング 24km MP",
      checks: [
        {
          axis: "volume",
          target: "24.0 km",
          actual: "24.1 km",
          status: "on_plan",
          on_plan: true,
        },
      ],
      hr_ceiling: null,
    },
  };

  it("shows purpose in plan card", async () => {
    // What the run was for, which every scene was judged against (#1315), and
    // how much of the run the ceiling / form verdicts were read off.
    stubFetch({
      detail: BASE_DETAIL,
      sections: {},
      track: [],
      report: {
        ...PLANNED_REPORT,
        purpose: {
          id: "long_goal_pace",
          label_ja: "ロング（目標ペース）",
          source: "prescription",
        },
        judged_share: { hr: 0.724, form: 0.8 },
      },
    });
    renderDetail();

    const purpose = await screen.findByTestId("plan-purpose");
    expect(purpose).toHaveTextContent("目的ロング（目標ペース）");
    expect(document.getElementById("section-plan")).toContainElement(purpose);
    expect(screen.getByTestId("plan-judged-share")).toHaveTextContent(
      "心拍 72% · フォーム 80%",
    );
  });

  it("marks an inferred purpose and omits an unknown one", async () => {
    stubFetch({
      detail: BASE_DETAIL,
      sections: {},
      track: [],
      report: {
        ...PLANNED_REPORT,
        purpose: { id: "easy", label_ja: "イージー", source: "inferred" },
        judged_share: null,
      },
    });
    const { unmount } = renderDetail();
    expect(await screen.findByTestId("plan-purpose")).toHaveTextContent(
      "イージー（推定）",
    );
    expect(screen.queryByTestId("plan-judged-share")).toBeNull();
    unmount();

    stubFetch({
      detail: BASE_DETAIL,
      sections: {},
      track: [],
      report: {
        ...PLANNED_REPORT,
        purpose: { id: "unknown", label_ja: "不明", source: "default" },
      },
    });
    renderDetail();
    await screen.findByRole("heading", { name: "計画との照合" });
    expect(screen.queryByTestId("plan-purpose")).toBeNull();
  });
});

/**
 * Fetch stub with per-endpoint failure injection. `failTimeSeries` /
 * `failTrack` give the number of leading requests to that endpoint that
 * respond with HTTP 500 (subsequent requests succeed).
 */
function stubFetchWithErrors(opts: {
  timeSeries?: unknown;
  track?: TrackPoint[];
  failTimeSeries?: number;
  failTrack?: number;
}) {
  let timeSeriesFailures = opts.failTimeSeries ?? 0;
  let trackFailures = opts.failTrack ?? 0;
  const fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input.toString();
    let body: unknown;
    let status = 200;
    if (url.includes("/sections/versions")) {
      body = [];
    } else if (url.includes("/sections")) {
      body = {};
    } else if (url.includes("/report")) {
      body = BASE_REPORT;
    } else if (url.includes("/time-series")) {
      if (timeSeriesFailures > 0) {
        timeSeriesFailures -= 1;
        status = 500;
        body = { detail: "boom" };
      } else {
        body = opts.timeSeries ?? { timestamps: [], metrics: {} };
      }
    } else if (url.includes("/track")) {
      if (trackFailures > 0) {
        trackFailures -= 1;
        status = 500;
        body = { detail: "boom" };
      } else {
        body = { points: opts.track ?? [] };
      }
    } else if (url.includes("/similar-run")) {
      body = { similar_run: null };
    } else {
      body = BASE_DETAIL;
    }
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
    );
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function timeSeriesCalls(
  fetchMock: ReturnType<typeof stubFetchWithErrors>,
): number {
  return fetchMock.mock.calls.filter(([input]) =>
    String(input).includes("/time-series"),
  ).length;
}

describe("ActivityDetail back link", () => {
  it("test_activity_detail_back_link_targets_activities", async () => {
    stubFetch({ detail: BASE_DETAIL, sections: {}, track: [] });
    renderDetail();

    // The report is reached from the activity list, so the back link must
    // return there rather than to the home dashboard.
    const back = await screen.findByRole("link", {
      name: "← 一覧へ",
    });
    expect(back).toHaveAttribute("href", "/activities");
  });
});

describe("ActivityDetail panel errors", () => {
  it('time-series fetch 失敗で role="alert" を表示する', async () => {
    stubFetchWithErrors({ failTimeSeries: 1 });
    renderDetail();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Failed to fetch time series: 500");
    // Only the thin lines are missing: the steps come from the report.
    expect(screen.getByRole("img", { name: /ペース・心拍/ })).toBeInTheDocument();
  });

  it("track fetch 失敗でマップ領域にエラーを表示する", async () => {
    stubFetchWithErrors({ failTrack: 1 });
    renderDetail();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Failed to fetch track: 500");
    // The alert renders inside the course block, replacing the map.
    const course = document.getElementById("section-course");
    expect(course).not.toBeNull();
    expect(within(course as HTMLElement).getByRole("alert")).toBe(alert);
  });

  it("再試行ボタンで再フェッチする", async () => {
    const fetchMock = stubFetchWithErrors({
      failTimeSeries: 1,
      timeSeries: { timestamps: [0, 1], metrics: { heart_rate: [140, 141] } },
    });
    renderDetail();

    const alert = await screen.findByRole("alert");
    fireEvent.click(within(alert).getByRole("button", { name: "再試行" }));

    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
    expect(timeSeriesCalls(fetchMock)).toBe(2);
    expect(screen.getByText("太線は1kmごと、細線は実測")).toBeInTheDocument();
  });

  it("空データはエラー扱いしない", async () => {
    stubFetchWithErrors({ track: [] });
    renderDetail();

    await pageLoaded();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    // Empty track (successful fetch) keeps the course block omitted.
    expect(document.getElementById("section-course")).toBeNull();
  });
});

// --- Header (#1252) ---

const LONG_RUN_DETAIL: ActivityDetailResponse = {
  ...BASE_DETAIL,
  activity: {
    activity_id: 123,
    activity_date: "2025-10-09",
    activity_name: "Morning Run",
    total_distance_km: 22.14,
    total_time_seconds: 7705,
    avg_pace_seconds_per_km: 348,
    avg_heart_rate: 148,
  },
};

const LONG_RUN_REPORT: RunReport = {
  ...BASE_REPORT,
  purpose: {
    id: "long_easy",
    label_ja: "ロング（有酸素）",
    source: "prescription",
  },
  headline: { plan_label: "処方どおり", flag_count: 0, flag_labels: [] },
  plan: {
    verdict: "✅",
    title: "ロング 22km",
    checks: [
      {
        axis: "intensity",
        target: "long_run",
        actual: "long_run",
        status: "on_plan",
        on_plan: true,
      },
      {
        axis: "hr_ceiling",
        target: "≦150bpm",
        actual: "148bpm",
        status: "on_plan",
        on_plan: true,
      },
    ],
    hr_ceiling: { bpm: 150, seconds_over: 321, pct_over: 12.4 },
  },
};

/** A legacy summary section whose prose never states the ceiling. */
const SUMMARY_SECTIONS: SectionsResponse = {
  summary: {
    data: {
      star_rating: "★★★★☆ 4.3/5.0",
      summary:
        "処方どおりの22kmを走り切れた一本でした。後半も心拍は上限内に収まっています。",
      next_action: "次回は最初の3kmを7:00/kmより遅く入りましょう。",
    },
    parse_error: false,
    raw: null,
  },
};

describe("ActivityDetail header", () => {
  it("test_header_shows_verdict_line_without_stars", async () => {
    stubFetch({
      detail: LONG_RUN_DETAIL,
      sections: SUMMARY_SECTIONS,
      track: [],
      report: LONG_RUN_REPORT,
    });
    renderDetail();

    // The run names the page; how the day's plan went is the line under it.
    const heading = await screen.findByRole("heading", {
      level: 1,
      name: "ロング 22.1km",
    });
    expect(heading).toBeInTheDocument();
    expect(screen.getByText("処方どおり")).toBeInTheDocument();
    expect(screen.getByText(/特記なし/)).toBeInTheDocument();

    // A run is not a score: no stars anywhere on the default page (#1247).
    expect(screen.queryByLabelText(/^評価/)).not.toBeInTheDocument();

    // The four numbers the page is opened for follow as one row.
    const kpis = screen.getByRole("region", { name: "このランの数値" });
    for (const value of ["22.14", "2:08:25", "5:48", "148"]) {
      expect(within(kpis).getByText(value)).toBeInTheDocument();
    }
  });

  it("test_header_has_no_verdict_line_without_plan_or_flags", async () => {
    stubFetch({
      detail: BASE_DETAIL,
      sections: {},
      track: [],
      report: BASE_REPORT,
    });
    renderDetail();

    await screen.findByRole("heading", { level: 1 });
    // Nothing was asked and nothing was found: the largest line under the
    // title has nothing to say (#1833).
    expect(screen.queryByText(/特記なし/)).not.toBeInTheDocument();
    expect(screen.queryByText("処方なし", { selector: "p *" })).toBeNull();
  });

  it("test_header_keeps_flags_without_a_plan", async () => {
    stubFetch({
      detail: BASE_DETAIL,
      sections: {},
      track: [],
      report: {
        ...BASE_REPORT,
        headline: {
          plan_label: "処方なし",
          flag_count: 1,
          flag_labels: ["接地時間が長め"],
        },
      },
    });
    renderDetail();

    expect(
      await screen.findByText("注意 1件: 接地時間が長め"),
    ).toHaveClass("text-status-warn");
  });

  it("test_header_flag_is_warn_toned", async () => {
    stubFetch({
      detail: LONG_RUN_DETAIL,
      sections: {},
      track: [],
      report: {
        ...LONG_RUN_REPORT,
        headline: {
          plan_label: "処方どおり",
          flag_count: 1,
          flag_labels: ["接地時間が長め"],
        },
      },
    });
    renderDetail();

    // The plan label stays ink; only the exception takes colour.
    const flags = await screen.findByText("注意 1件: 接地時間が長め");
    expect(flags).toHaveClass("text-status-warn");
    expect(screen.queryByText(/特記なし/)).not.toBeInTheDocument();
  });

  it("test_hr_note_comes_from_report", async () => {
    stubFetch({
      detail: LONG_RUN_DETAIL,
      sections: SUMMARY_SECTIONS,
      track: [],
      report: LONG_RUN_REPORT,
      timeSeries: {
        timestamps: [0, 1, 2, 3],
        metrics: { heart_rate: [140, 151, 152, 149] },
      },
    });
    renderDetail();

    // The cap and the time above it are served by the report, which reads the
    // seconds off the HR zones — no regex over the analyst's prose (which
    // never mentions 150 here) and no scan of the time series (#1252).
    expect(await screen.findByText("上限 150 · 超過 5:21")).toBeInTheDocument();
    const summaryProse = SUMMARY_SECTIONS.summary.data?.summary as string;
    expect(summaryProse).not.toContain("150");
  });

  it("test_activity_kpi_row_uses_large_values", async () => {
    stubFetch({
      detail: {
        ...LONG_RUN_DETAIL,
        activity: { ...LONG_RUN_DETAIL.activity, total_distance_km: 25.07 },
      },
      sections: SUMMARY_SECTIONS,
      track: [],
      report: LONG_RUN_REPORT,
    });
    renderDetail();

    // These four are what the page is opened for, so they take the KPI size
    // the brief reserves for a page's own numbers (#1153).
    expect(await screen.findByText("25.07")).toHaveClass("text-[30px]");
  });

  it("test_verdict_line_is_smaller_than_title", async () => {
    stubFetch({
      detail: LONG_RUN_DETAIL,
      sections: SUMMARY_SECTIONS,
      track: [],
      report: LONG_RUN_REPORT,
    });
    renderDetail();

    // The run names the page and stays its largest text; the verdict reads at
    // 20px under it. Shipped the other way round, the verdict (40px) shouted
    // over the title it was judging (#1270).
    const heading = await screen.findByRole("heading", {
      level: 1,
      name: "ロング 22.1km",
    });
    const verdict = screen.getByText("処方どおり").parentElement as HTMLElement;
    expect(heading.className).toContain("text-[26px]");
    expect(verdict.className).toContain("text-xl");
    expect(verdict.className).not.toMatch(/text-\[(26|32|40)px\]/);
  });

  it("test_verdict_remainder_is_regular_weight", async () => {
    stubFetch({
      detail: LONG_RUN_DETAIL,
      sections: SUMMARY_SECTIONS,
      track: [],
      report: LONG_RUN_REPORT,
    });
    renderDetail();

    // Only the judgement is bold; what it amounts to is said in plain weight.
    const rest = await screen.findByText(/特記なし/);
    expect(rest).toHaveClass("font-normal", "text-ink-soft");
  });

  it("test_header_says_when_and_where", async () => {
    const dated = {
      ...LONG_RUN_DETAIL,
      activity: {
        ...LONG_RUN_DETAIL.activity,
        activity_date: "2026-09-13",
        start_time_local: "2026-09-13 13:45:19",
        location_name: "Sample City",
      },
    };
    stubFetch({
      detail: dated,
      sections: SUMMARY_SECTIONS,
      track: [],
      report: LONG_RUN_REPORT,
    });
    renderDetail();

    // A 13:45 start and a 06:00 start are different runs in the same day's
    // heat, so the hour sits next to the date (#1153). Physiology numbers do
    // not change with the run, so they left this line (#1766).
    expect(
      await screen.findByText("2026年9月13日（日） 13:45 · Sample City"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/VO2max/)).not.toBeInTheDocument();
    expect(screen.queryByText(/乳酸閾値/)).not.toBeInTheDocument();
  });

  it("test_similar_run_line_links_to_that_run", async () => {
    stubFetch({
      detail: LONG_RUN_DETAIL,
      sections: {},
      track: [],
      report: LONG_RUN_REPORT,
      similarRun: {
        activity_id: 456,
        activity_date: "2025-09-20",
        distance_km: 21.04,
        pace_delta_s_per_km: -25,
        hr_delta_bpm: 1,
        temp_delta_c: -8.2,
      },
    });
    renderDetail();

    const line = await screen.findByTestId("similar-run");
    expect(line).toHaveTextContent(
      "前回の同じくらいのラン 9/20 の 21km より、心拍はほぼ同じで 1kmあたり25秒速い（気温は8℃低い）",
    );
    expect(within(line).getByRole("link")).toHaveAttribute(
      "href",
      "/activities/456",
    );
  });

  it("test_activity_detail_header_degrades_without_name", async () => {
    stubFetch({
      detail: {
        ...LONG_RUN_DETAIL,
        activity: { ...LONG_RUN_DETAIL.activity, activity_name: null },
      },
      sections: {},
      track: [],
    });
    renderDetail();

    expect(
      await screen.findByRole("heading", { level: 1, name: "アクティビティ" }),
    ).toBeInTheDocument();
    // Without an analysis there is no review to show, and the page says so
    // instead of leaving a hole.
    expect(
      screen.getByText("このランの総評はまだありません"),
    ).toBeInTheDocument();
  });
});

describe("ActivityDetail metric toggles", () => {
  it("test_activity_detail_default_toggles", async () => {
    stubFetch({ detail: BASE_DETAIL, sections: {}, track: [] });
    renderDetail();

    await pageLoaded();
    const chart = within(document.getElementById("section-flow") as HTMLElement);

    expect(chart.getByRole("checkbox", { name: "ペース" })).toBeChecked();
    expect(chart.getByRole("checkbox", { name: "心拍" })).toBeChecked();
    // Offered on a wide screen, behind その他 on a phone.
    const cadence = chart.getByRole("checkbox", { name: /ケイデンス/ });
    expect(cadence).not.toBeChecked();
    expect(cadence.closest("label")).toHaveClass("hidden", "md:inline-flex");
    expect(chart.queryByRole("checkbox", { name: /上下動/ })).toBeNull();

    fireEvent.click(chart.getByRole("button", { name: "その他の指標" }));
    expect(cadence.closest("label")).not.toHaveClass("hidden");
    expect(chart.getAllByRole("checkbox")).toHaveLength(7);
  });
});

/** Split row helper: 1 km unless `distance` says otherwise. */
function splitRow(
  split_index: number,
  pace_seconds_per_km: number,
  heart_rate: number,
  distance = 1.0,
) {
  return {
    activity_id: 123,
    split_index,
    distance,
    duration_seconds: Math.round(pace_seconds_per_km * distance),
    pace_seconds_per_km,
    heart_rate,
    cadence: 168,
    power: 250,
    elevation_gain: split_index,
  };
}

async function renderSplits(
  splits: ReturnType<typeof splitRow>[],
  sections: SectionsResponse = {},
  anomalies?: { response?: SplitAnomaliesResponse; status?: number },
  report: RunReport = BASE_REPORT,
  // The record block lists what the report drew, so the flow has to describe
  // the splits under test unless a case deliberately overrides it (#1269).
  flow: RunFlowData | null = flowFor(splits),
) {
  stubFetch({
    detail: { ...BASE_DETAIL, splits },
    sections,
    track: [],
    report: { ...report, flow },
    splitAnomalies: anomalies?.response,
    splitAnomaliesStatus: anomalies?.status,
  });
  renderDetail();
  await pageLoaded();
  // Row 0 of each table is the header; the body rows follow in split order.
  return screen
    .getAllByRole("table")
    .flatMap((table) => within(table).getAllByRole("row").slice(1));
}

describe("ActivityDetail splits table", () => {
  it("test_km_table_fits_a_phone_and_scopes_its_headers", async () => {
    const rows = await renderSplits([splitRow(1, 390, 138), splitRow(2, 360, 142)]);

    // Four columns, so nothing scrolls sideways at 390px (#1766).
    const table = screen.getAllByRole("table")[0];
    expect(table.closest(".overflow-x-auto")).toBeNull();
    const headers = within(table).getAllByRole("columnheader");
    expect(headers.map((header) => header.textContent)).toEqual([
      "km",
      "ペース",
      "心拍",
      "上り",
    ]);
    for (const header of headers) {
      expect(header).toHaveAttribute("scope", "col");
    }
    expect(
      within(rows[1])
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    ).toEqual(["2", "6:00", "142", "+2m"]);
  });

  it("test_km_table_places_laps_that_are_off_the_marks", async () => {
    // A lap press at 1.6 km: lap 4 is 2.6–3.6 km, and the chart above says so.
    const rows = await renderSplits([
      splitRow(1, 390, 138),
      splitRow(2, 360, 142, 0.6),
      splitRow(3, 345, 146),
      splitRow(4, 330, 150),
    ]);

    expect(
      rows.map((row) => within(row).getAllByRole("cell")[0].textContent),
    ).toEqual(["0.0–1.0", "1.0–1.6", "1.6–2.6", "2.6–3.6"]);
    expect(
      screen.getByRole("heading", { name: "ラップごとの記録" }),
    ).toBeInTheDocument();
  });

  it("test_km_table_draws_no_bars", async () => {
    // The bars ran from the slowest to the fastest kilometre, so a few seconds
    // read as several times the length; the chart above draws the shape (#1835).
    await renderSplits([splitRow(1, 390, 138), splitRow(2, 380, 142)]);
    expect(document.querySelector('[data-part="pace-bar"]')).toBeNull();
  });

  it("test_split_table_lists_a_fragment_without_a_report", async () => {
    // A 10 m manual-lap fragment at an artifact pace (4:04/km) is mixed into
    // the same 5:30-6:30 field as above. Without a report to say which splits
    // were drawn (an old or failed report), every row is listed.
    const rows = await renderSplits(
      [
        splitRow(1, 390, 138),
        splitRow(2, 360, 142),
        splitRow(3, 345, 146),
        splitRow(4, 330, 150),
        splitRow(5, 375, 144),
        splitRow(6, 244, 120, 0.01),
      ],
      {},
      undefined,
      BASE_REPORT,
      null,
    );
    expect(rows).toHaveLength(6);

    const fragmentCells = within(rows[5]).getAllByRole("cell");
    expect(fragmentCells[0]).toHaveTextContent("0.01");
    expect(fragmentCells[1]).toHaveTextContent("4:04");
  });
});

describe("ActivityDetail splits table reading aids", () => {
  /** 23 one-kilometre splits, as a long run produces. */
  const LONG_SPLITS = Array.from({ length: 23 }, (_, index) =>
    splitRow(index + 1, 380 + (index % 5), 140 + (index % 6)),
  );

  it("test_flagged_split_rows_highlighted", async () => {
    const rows = await renderSplits(
      LONG_SPLITS,
      {},
      {
        response: {
          activity_id: 123,
          total: 2,
          material: 1,
          splits: [
            {
              split_index: 20,
              anomalies: 2,
              material: 1,
              severity_high: 0,
              max_z: 3.9,
              metrics: ["gct"],
            },
          ],
        },
      },
    );

    // The legend lands with the response, so waiting for it settles the query.
    expect(await screen.findByText(/^色のついた行は/)).toBeInTheDocument();

    // The kilometre the detector actually flagged is tinted, so the table can
    // be scanned for exceptions instead of read end to end (#1132).
    const flagged = rows.find(
      (row) => within(row).getAllByRole("cell")[0].textContent === "20",
    );
    expect(flagged).toHaveClass("bg-warn-tint");
    // Hovering names the metric that moved rather than just "something here".
    expect(flagged).toHaveAttribute("title", expect.stringContaining("gct"));

    // Its neighbours stay plain.
    const plain = rows.find(
      (row) => within(row).getAllByRole("cell")[0].textContent === "21",
    );
    expect(plain).not.toHaveClass("bg-warn-tint");
    expect(plain).not.toHaveAttribute("title");
  });

  it("test_flagged_splits_degrade_on_error", async () => {
    const rows = await renderSplits(LONG_SPLITS, {}, { status: 500 });

    // The lookup really was attempted (and rejected) before we assert absence.
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([input]) =>
          String(input).includes("/split-anomalies"),
        ),
      ).toBe(true),
    );

    // The highlight is an aid, not the content: a failed lookup leaves the
    // table plain and stays silent instead of raising an error panel.
    for (const row of rows) {
      expect(row).not.toHaveClass("bg-warn-tint");
    }
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(/^色のついた行は/)).not.toBeInTheDocument();

    // The rest of the page still renders.
    expect(rows.length).toBeGreaterThan(0);
  });

  it("test_km_table_lists_every_split", async () => {
    const rows = await renderSplits(LONG_SPLITS);

    // Every kilometre without a tap: the fold hid the second half of a long
    // run, which is the half it is opened for.
    expect(rows).toHaveLength(23);
    expect(
      rows.map((row) => within(row).getAllByRole("cell")[0].textContent),
    ).toEqual(LONG_SPLITS.map((split) => String(split.split_index)));
    for (const row of rows) {
      expect(row.closest("details")).toBeNull();
    }
  });

  it("test_record_block_lists_only_drawn_splits_for_steady_runs", async () => {
    const rows = await renderSplits([
      splitRow(1, 390, 138),
      splitRow(2, 360, 142),
      splitRow(3, 345, 146),
      splitRow(4, 330, 150),
      splitRow(5, 375, 144),
      splitRow(6, 244, 120, 0.03),
      splitRow(7, 250, 118, 0.03),
    ]);

    // The table is the chart's own list of splits: a lap press whose pace is
    // a measurement artifact gets no row, and one mono line says so rather
    // than leaving the reader to find the missing lap numbers.
    expect(rows).toHaveLength(5);
    expect(
      screen.getByText(
        "端数スプリット 2 本（計 0.06 km）は、図と表から除いています。距離の位置には数えています。",
      ),
    ).toBeInTheDocument();
  });

  it("test_record_block_shows_steps_table_for_multi_step_runs", async () => {
    // 4/20: two threshold reps, the first recorded as 1.0 + 0.11 km.
    const splits = [
      splitRow(1, 420, 120),
      splitRow(2, 420, 128),
      splitRow(3, 324, 168),
      splitRow(4, 324, 172, 0.11),
      splitRow(5, 667, 150, 0.18),
      splitRow(6, 324, 170),
      splitRow(7, 324, 173, 0.11),
      splitRow(8, 420, 135),
      splitRow(9, 420, 128),
    ];
    const steps: RunFlowStep[] = [
      flowStep("s1", ["ウォームアップ", "アップ"], [1, 2], {
        distance_km: 2,
        duration_s: 840,
        pace_s_per_km: 420,
        avg_hr: 124,
        max_hr: 132,
      }),
      flowStep("s2", ["1本目", "1本目"], [3, 4], {
        distance_km: 1.11,
        duration_s: 360,
        pace_s_per_km: 324,
        avg_hr: 170,
        max_hr: 175,
      }),
      flowStep("s3", ["レスト1", "R"], [5, 5], {
        distance_km: 0.18,
        duration_s: 120,
        pace_s_per_km: 667,
        avg_hr: 150,
        max_hr: 168,
      }),
      flowStep("s4", ["2本目", "2本目"], [6, 7], {
        distance_km: 1.11,
        duration_s: 360,
        pace_s_per_km: 324,
        avg_hr: 171,
        max_hr: 176,
      }),
      flowStep("s5", ["クールダウン", "ダウン"], [8, 9], {
        distance_km: 2,
        duration_s: 840,
        pace_s_per_km: 420,
        avg_hr: 131,
        max_hr: 140,
      }),
    ];
    await renderSplits(splits, {}, undefined, BASE_REPORT, {
      ...flowFor(splits),
      axis: "time",
      steps,
    });

    // The reader asks "how did the reps go", not "what did lap 6 do": the
    // steps are the record, and the raw laps sit behind a disclosure (#1269).
    const table = screen.getAllByRole("table")[0];
    const stepRows = within(table).getAllByRole("row").slice(1);
    expect(
      stepRows.map((row) => within(row).getAllByRole("cell")[0].textContent),
    ).toEqual(["ウォームアップ", "1本目", "レスト1", "2本目", "クールダウン"]);
    const repCells = within(stepRows[1]).getAllByRole("cell");
    expect(repCells[1]).toHaveTextContent("1.11");
    expect(repCells[2]).toHaveTextContent("6:00");

    const trigger = screen.getByText(/記録されたラップ 9 本を見る/);
    expect(trigger.closest("details")?.hasAttribute("open")).toBe(false);
    expect(
      screen.getAllByRole("columnheader", { name: "ラップ" }).length,
    ).toBeGreaterThan(0);
    // Each lap says which step it belongs to: lap 4 is the rest of rep 1.
    expect(
      screen
        .getAllByRole("table")
        .slice(1)
        .flatMap((half) => within(half).getAllByRole("row").slice(1))[3],
    ).toHaveTextContent("41本目0.11");
  });

  it("keeps a short run in one table", async () => {
    await renderSplits(LONG_SPLITS.slice(0, 8));

    expect(screen.getAllByRole("table")).toHaveLength(1);
  });
});

describe("ActivityDetail legacy analysis", () => {
  it("test_legacy_sections_behind_disclosure", async () => {
    stubFetch({
      detail: LONG_RUN_DETAIL,
      sections: {
        ...SUMMARY_SECTIONS,
        efficiency: {
          data: { evaluation: "接地時間は安定していました。" },
          parse_error: false,
          raw: null,
        },
        phase: {
          data: { warmup: "入りは丁寧でした。" },
          parse_error: false,
          raw: null,
        },
      },
      track: [],
      report: LONG_RUN_REPORT,
    });
    renderDetail();

    // The five graded sections are kept and readable, but they are no longer
    // what the page says: they sit folded away under one line (#1247).
    const trigger = await screen.findByText("以前の分析（旧形式）");
    const details = trigger.closest("details");
    expect(details?.hasAttribute("open")).toBe(false);
    expect(
      within(details as HTMLElement).getAllByText("接地時間は安定していました。")
        .length,
    ).toBeGreaterThan(0);
    expect(
      within(details as HTMLElement).getByText("入りは丁寧でした。"),
    ).toBeInTheDocument();
  });

  it("omits the disclosure when nothing legacy was saved", async () => {
    stubFetch({
      detail: LONG_RUN_DETAIL,
      sections: {
        run_note: {
          data: {
            story: "ロング前日の一本でした。狙いどおりに収まっています。",
            good_points: [
              { text: "心拍が終始ゾーン2でした。", evidence: "signals.hr_drift" },
            ],
            growth_points: [],
            next_challenge: "次回も150bpmを超えないように入りましょう。",
            timeline: [{ moment_id: "m1", text: "抑えて入れました。" }],
            notes: [],
          },
          parse_error: false,
          raw: null,
        },
      },
      track: [],
      report: LONG_RUN_REPORT,
    });
    renderDetail();

    expect(
      await screen.findByText("ロング前日の一本でした。狙いどおりに収まっています。"),
    ).toBeInTheDocument();
    expect(screen.queryByText("以前の分析（旧形式）")).not.toBeInTheDocument();
  });
});

describe("ActivityDetail version selector", () => {
  const OLD_STAMP = "2025-10-09 12:00:00";
  const NEW_STAMP = "2025-10-09 13:00:00";

  /** Stub returning 2 analysis batches; sections vary by the created_at pin. */
  function stubVersionedFetch() {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      let body: unknown;
      if (url.includes("/sections/versions")) {
        body = [
          { run_id: 2, created_at: NEW_STAMP, section_types: ["run_note"] },
          {
            run_id: 1,
            created_at: OLD_STAMP,
            section_types: ["summary", "split"],
          },
        ];
      } else if (url.includes("/sections")) {
        const pinned = url.includes("run_id=");
        body = {
          run_note: {
            data: {
              story: pinned ? "旧版の総評です。" : "最新版の総評です。",
              good_points: [
                { text: "心拍が安定していました。", evidence: "signals.hr_drift" },
              ],
              growth_points: [],
              next_challenge: "次回も同じ入りで。",
              timeline: [],
              notes: [],
            },
            parse_error: false,
            raw: null,
          },
        };
      } else if (url.includes("/report")) {
        body = BASE_REPORT;
      } else if (url.includes("/similar-run")) {
        body = { similar_run: null };
      } else if (url.includes("/time-series")) {
        body = { timestamps: [], metrics: {} };
      } else if (url.includes("/track")) {
        body = { points: [] };
      } else {
        body = BASE_DETAIL;
      }
      return Promise.resolve(
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("test_version_select_has_focus_ring", async () => {
    stubVersionedFetch();
    renderDetail();

    const select = await screen.findByLabelText("版を選択:");

    // Keyboard focus must stay visible: the old style removed the UA outline
    // and offered only a border tint in exchange (#912).
    const classes = select.className.split(" ");
    expect(select.className).toContain("focus-visible:ring-2");
    expect(classes).not.toContain("focus:outline-none");
    expect(classes).not.toContain("outline-none");
  });

  it("バージョンセレクタが2版を表示し切替できる", async () => {
    const fetchMock = stubVersionedFetch();
    renderDetail();

    // Selector shows both versions with the total-count badge.
    const select = (await screen.findByLabelText(
      "版を選択:",
    )) as HTMLSelectElement;
    expect(within(select).getAllByRole("option")).toHaveLength(2);
    expect(screen.getByText("全2版")).toBeInTheDocument();

    // Switching to the older run re-fetches sections with the run_id pin.
    fireEvent.change(select, { target: { value: "1" } });

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([input]) =>
          String(input).includes("/sections?run_id=1"),
        ),
      ).toBe(true);
    });
  });
});

/** A scene as the report (or a note's snapshot) carries it. */
function scene(id: string, kind: string, label: string, km: number): RunMoment {
  return {
    id,
    kind,
    unit: "km",
    label_ja: label,
    step_id: "s1",
    rep_no: null,
    km_from: km,
    km_to: km + 1,
    t_from_s: km * 400,
    t_to_s: (km + 1) * 400,
    split_from: 1,
    split_to: 1,
    facts: {},
  };
}

/** Live scenes after detection changed: m2 is now a surge at 10–13 km. */
const LIVE_SCENES = [
  scene("m1", "start", "0–1 km", 0),
  scene("m2", "surge", "10–13 km", 1),
];
/** The scenes the note was written against: m2 was the walk break. */
const SAVED_SCENES = [
  scene("m1", "start", "0–1 km", 0),
  scene("m2", "walk_break", "13 km 付近", 1),
];

function noteSections(extra: Record<string, unknown> = {}): SectionsResponse {
  return {
    run_note: {
      data: {
        story: "有酸素のロング走でした。",
        next_challenge: "次回も落ち着いて入りましょう。",
        good_points: [],
        growth_points: [],
        timeline: [{ moment_id: "m2", text: "歩きの文です。" }],
        notes: [],
        ...extra,
      },
      parse_error: false,
      raw: null,
    },
  };
}

async function sceneLabels(): Promise<string[]> {
  const labels = await screen.findAllByTestId("scene-label");
  return labels.map((label) => label.textContent ?? "");
}

describe("ActivityDetail scene snapshot (#1328)", () => {
  it("uses the note's saved scenes over the live report", async () => {
    stubFetch({
      detail: BASE_DETAIL,
      sections: noteSections({ report_moments: SAVED_SCENES }),
      track: [],
      report: { ...BASE_REPORT, moments: LIVE_SCENES },
    });
    renderDetail();

    expect(await sceneLabels()).toEqual(["0–1 km", "13 km 付近"]);
    // The walk sentence stays on the walk scene it was written about.
    const row = screen.getByText("13 km 付近").closest("li");
    expect(row).toHaveTextContent("歩きの文です。");
    expect(screen.queryByText("10–13 km")).not.toBeInTheDocument();
  });

  it("falls back to live scenes without a snapshot", async () => {
    // A note saved before #1328 carries no report_moments: the page renders
    // the live scenes exactly as it did before.
    stubFetch({
      detail: BASE_DETAIL,
      sections: noteSections(),
      track: [],
      report: { ...BASE_REPORT, moments: LIVE_SCENES },
    });
    renderDetail();

    expect(await sceneLabels()).toEqual(["0–1 km", "10–13 km"]);
  });

  it("falls back to live scenes without a note", async () => {
    stubFetch({
      detail: BASE_DETAIL,
      sections: {},
      track: [],
      report: {
        ...BASE_REPORT,
        // One judged scene: a list with no words at all is not drawn (#1833).
        moments: LIVE_SCENES.map((scene, index) =>
          index === 0
            ? { ...scene, policy: { verdict: "concern", reason: "test" } }
            : scene,
        ),
      },
    });
    renderDetail();

    expect(await sceneLabels()).toEqual(["0–1 km", "10–13 km"]);
  });
});
