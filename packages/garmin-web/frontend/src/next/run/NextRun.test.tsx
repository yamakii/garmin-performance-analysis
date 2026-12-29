import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "../../test/utils";
import type { RunFlowStep, RunReport, SplitRow } from "../../types";
import NextRun from "./NextRun";

vi.mock("../../components/MapPanel", () => ({
  default: () => <div>地図</div>,
}));

// Every number below is made up.
const TODAY = "2026-03-31";
const LAP_S = 400;

function split(
  at: number,
  km = 1,
  seconds = LAP_S,
  changes: Partial<SplitRow> = {},
): SplitRow {
  return {
    activity_id: 7,
    split_index: at + 1,
    distance: km,
    duration_seconds: seconds,
    pace_seconds_per_km: seconds / km,
    heart_rate: 140,
    max_heart_rate: 149,
    elevation_gain: 3,
    elevation_loss: 2,
    ground_contact_time: 250 + at,
    cadence: 180,
    power: 260,
    ...changes,
  };
}

const activity = {
  activity_id: 7,
  activity_date: "2026-03-29",
  activity_name: "見本市 ラン",
  start_time_local: "2026-03-29T08:05:00",
  location_name: "見本市",
  total_distance_km: 12,
  total_time_seconds: 4800,
  avg_pace_seconds_per_km: 400,
  avg_heart_rate: 140,
  max_heart_rate: 160,
};

function flowOf(splits: SplitRow[], steps: RunFlowStep[] = []) {
  let km = 0;
  let seconds = 0;
  const segments = splits.map((row, at) => {
    const from = { km, seconds };
    km += row.distance ?? 0;
    seconds += row.duration_seconds ?? 0;
    return {
      split_from: at + 1,
      split_to: at + 1,
      step_id: steps[at]?.id ?? "s1",
      start_km: from.km,
      end_km: km,
      start_s: from.seconds,
      end_s: seconds,
      pace_s_per_km: row.pace_seconds_per_km,
      avg_hr: row.heart_rate,
      max_hr: null,
    };
  });
  return {
    axis: steps.length > 0 ? ("time" as const) : ("distance" as const),
    total_km: km,
    total_s: seconds,
    segments,
    steps,
    fragments: { count: 0, distance_km: 0 },
  };
}

function reportOf(splits: SplitRow[], changes: Partial<RunReport> = {}) {
  return {
    activity_id: 7,
    activity_date: activity.activity_date,
    intensity_category: "easy",
    purpose: { id: "long_easy", label_ja: "ロング（有酸素）", source: "prescription" },
    headline: { plan_label: "一部ずれ", flag_count: 0, flag_labels: [] },
    plan: {
      verdict: "",
      title: "見本のロング",
      hr_ceiling: { bpm: 150, seconds_over: 200, pct_over: 4.2 },
      checks: [
        {
          axis: "hr_ceiling",
          label_ja: "心拍上限",
          target: "150 bpm 以下",
          actual: "140 bpm",
          status: "off_plan",
          on_plan: false,
        },
      ],
    },
    judged_share: { hr: 1, form: 1 },
    signals: [
      {
        family: "form",
        metric: "gct",
        label_ja: "接地時間",
        unit: "ms",
        today: 270,
        expected: 255,
        normal_low: 250,
        normal_high: 260,
        z: 3,
        status: "outside",
        adverse: true,
        streak: 1,
        reason: null,
      },
    ],
    zones: [{ zone: 2, pct: 100 }],
    moments: [],
    flow: flowOf(splits),
    recurrence: [],
    phases: [],
    conditions: {
      temp_c: 8,
      humidity_pct: 50,
      wind_mps: 1,
      terrain: "flat",
      elevation_gain_m: 36,
    },
    vs_previous: null,
    next_run_target: null,
    next_session: null,
    ...changes,
  } as RunReport;
}

/** Over the cap from 800 s for `seconds`; a reading every two seconds. */
function seriesOf(seconds: number) {
  const timestamps = Array.from({ length: 2400 }, (_, at) => at * 2);
  return {
    timestamps,
    metrics: {
      heart_rate: timestamps.map((at) =>
        at >= 800 && at < 800 + seconds ? 156 : 140,
      ),
      speed: timestamps.map(() => 2.5),
      elevation: timestamps.map(() => 10),
    },
  };
}

const laps = Array.from({ length: 12 }, (_, at) => split(at));

const NOTE = {
  story: "見本の一文目です。続きの文です。",
  good_points: [{ text: "良かった所です。", evidence: "plan.volume" }],
  growth_points: [],
  next_challenge: "次も同じように。",
  next_challenge_evidence: "plan.volume",
  question: null,
  notes: [],
  timeline: [],
};

function open(changes: Record<string, unknown> = {}) {
  const base = "/api/activities/7";
  const answers: Record<string, unknown> = {
    [base]: {
      activity,
      splits: laps,
      hr_zones: [],
      performance_trends: null,
      form_evaluations: null,
      vo2_max: null,
      lactate_threshold: null,
    },
    [`${base}/report`]: reportOf(laps),
    [`${base}/time-series`]: seriesOf(200),
    [`${base}/track`]: { points: [{ seq_no: 0, lat: 0, lon: 0 }] },
    [`${base}/sections`]: {
      run_note: { data: NOTE, parse_error: false, raw: null },
    },
    [`${base}/sections/versions`]: [],
    [`${base}/similar-run`]: { similar_run: null },
    [`${base}/split-anomalies`]: {
      activity_id: 7,
      total: 0,
      material: 0,
      splits: [],
    },
    "/api/goal": {
      profile: { current_focus: null, focus_notes: null, updated_at: null },
      goals: [],
      retrospectives: [],
    },
    "/api/activities": [],
    ...changes,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation((url: string) => {
      const body = answers[url.split("?")[0]];
      return Promise.resolve(
        body === undefined
          ? new Response("{}", { status: 500 })
          : new Response(JSON.stringify(body), { status: 200 }),
      );
    }),
  );
  return render(
    <MemoryRouter initialEntries={["/activities/7"]}>
      <Routes>
        <Route
          path="/activities/:id"
          element={<NextRun today={TODAY} />}
        />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const lapRows = async () =>
  within(await screen.findByRole("table", { name: "1kmごとの記録" }))
    .getAllByRole("row")
    .slice(1);

const RACE_NEXT = {
  date: "2026-04-05",
  days_ahead: 7,
  session_type: "tempo",
  session_label_ja: "テンポ",
  title: "見本ハーフ",
  target_km: 21.1,
  target_minutes: null,
  hr_low: null,
  hr_high: null,
  source: "prescription",
} as const;

describe("NextRun", () => {
  it("test_next_session_is_named_as_the_plan_names_it", async () => {
    open({
      "/api/activities/7/report": reportOf(laps, { next_session: RACE_NEXT }),
      "/api/plan/month": {
        weeks: [
          {
            days: [
              {
                date: RACE_NEXT.date,
                prescriptions: [
                  { ...RACE_NEXT, purpose: "race", status: "prescribed" },
                ],
                activities: [],
              },
            ],
          },
        ],
      },
    });
    expect(
      await screen.findByText("4月5日 日曜、レース 21.1km。"),
    ).toBeInTheDocument();
  });

  it("test_next_session_falls_back_to_the_report", async () => {
    open({
      "/api/activities/7/report": reportOf(laps, { next_session: RACE_NEXT }),
    });
    expect(
      await screen.findByText("4月5日 日曜、テンポ21.1km。"),
    ).toBeInTheDocument();
  });

  it("test_lap_table_keeps_every_lap", async () => {
    open();
    const rows = await lapRows();
    expect(rows).toHaveLength(12);
    expect(rows.map((row) => row.firstChild?.textContent)).toEqual(
      laps.map((_, at) => String(at + 1)),
    );
    expect(rows[11]).toHaveTextContent("6:40140149+3−2261");
    fireEvent.change(
      screen.getByRole("combobox", { name: "最後の列に出す数値" }),
      { target: { value: "power" } },
    );
    expect(rows[11]).toHaveTextContent("260");
  });

  it("test_long_time_over_the_cap_is_marked", async () => {
    const { container } = open();
    await screen.findByText("3:20");
    expect(screen.getByText("3:20")).toHaveClass("nx-laps-over");
    await waitFor(() =>
      expect(container.querySelector("[data-part=long-over]")).not.toBeNull(),
    );
    expect(screen.getByText("3分20秒続いた")).toBeInTheDocument();
    expect(screen.getByText("3分20秒超えた（4.2%）")).toBeInTheDocument();
  });

  it("test_short_time_over_the_cap_stays_grey", async () => {
    const { container } = open({
      "/api/activities/7/time-series": seriesOf(100),
    });
    expect(await screen.findByText("1:40")).not.toHaveClass("nx-laps-over");
    expect(container.querySelector("[data-part=long-over]")).toBeNull();
  });

  it("test_interval_run_shows_its_sets", async () => {
    const rows = [
      split(0, 1.5, 600),
      split(1, 0.8, 200),
      split(2, 0.2, 100),
      split(3, 0.8, 212),
      split(4, 1, 480),
    ];
    const names: [string, string, number | null][] = [
      ["warmup", "アップ", null],
      ["run", "1本目", 1],
      ["recovery", "R", null],
      ["run", "2本目", 2],
      ["cooldown", "ダウン", null],
    ];
    let km = 0;
    let seconds = 0;
    const steps = names.map(([role, name, rep], at): RunFlowStep => {
      const start = { km, seconds };
      km += rows[at].distance ?? 0;
      seconds += rows[at].duration_seconds ?? 0;
      return {
        id: `s${at}`,
        role,
        label_ja: name,
        short_ja: name,
        rep_no: rep,
        split_from: at + 1,
        split_to: at + 1,
        start_km: start.km,
        end_km: km,
        start_s: start.seconds,
        end_s: seconds,
        distance_km: rows[at].distance ?? 0,
        duration_s: rows[at].duration_seconds ?? 0,
        pace_s_per_km: rows[at].pace_seconds_per_km,
        avg_hr: 150,
        max_hr: 160,
        is_long: false,
      };
    });
    open({
      "/api/activities/7": { activity, splits: rows },
      "/api/activities/7/report": reportOf(rows, {
        purpose: {
          id: "intervals",
          label_ja: "インターバル",
          source: "prescription",
        } as RunReport["purpose"],
        flow: flowOf(rows, steps),
        plan: {
          verdict: "",
          title: "見本の2本（4:15-4:20/km）",
          hr_ceiling: null,
          checks: [
            {
              axis: "pace_band",
              label_ja: "ペース帯",
              target: "4:15-4:20/km",
              actual: "",
              status: "off_plan",
              on_plan: false,
              segments: [],
            },
          ],
        },
      }),
    });
    const table = await screen.findByRole("table", {
      name: "区間ごとの時間・距離・ペース・心拍",
    });
    // The plan's own name for the session, not the category beside it.
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("見本の2本");
    expect(heading).not.toHaveTextContent(/インターバル|4:15/);
    const shown = within(table).getAllByRole("row").slice(1);
    expect(shown).toHaveLength(5);
    expect(shown[1]).toHaveTextContent("1本目3:200.804:105秒速い150160");
    expect(shown[2]).toHaveTextContent("つなぎ");
    expect(shown[3]).toHaveTextContent("4:255秒遅い");
    expect(
      screen.getByText(/いちばん速い1本目と遅い2本目の差は、1kmあたり15秒です/),
    ).toBeInTheDocument();
    // The laps the watch recorded are one press away, all of them.
    expect(screen.getByText("記録されたラップ5本")).toBeInTheDocument();
  });

  it("test_race_day_shows_official_time", async () => {
    open({
      "/api/activities": [
        {
          ...activity,
          activity_id: 3,
          activity_date: "2025-03-30",
          total_time_seconds: 4930,
          race_name: "見本12km（一般）",
          official_net_seconds: 4920,
        },
      ],
      "/api/activities/7/sections": {
        run_note: {
          data: {
            story: "力を試す日でした。最後まで同じペースで走れました。",
            good_points: [],
            growth_points: [],
            next_challenge: "この入りを続けましょう。",
            timeline: [],
          },
          parse_error: false,
          raw: null,
        },
      },
      "/api/goal": {
        profile: { current_focus: null, focus_notes: null, updated_at: null },
        goals: [
          {
            goal_id: 1,
            race_name: "見本12km（一般）",
            race_date: activity.activity_date,
            priority: "B",
            goal_type: "other",
            distance_km: 12,
            target_time_seconds: 4860,
            status: "completed",
            notes: null,
            official_net_seconds: 4790,
            official_gross_seconds: 4805,
            official_status: "provisional",
          },
        ],
        retrospectives: [],
      },
    });
    expect(
      await screen.findByRole("heading", { level: 1 }),
    ).toHaveTextContent("見本12km（一般）");
    expect(screen.getByLabelText("ゴールタイム")).toHaveTextContent(
      "1:19:50速報",
    );
    expect(
      screen.getByText("目標1:21:00より1分10秒速い"),
    ).toBeInTheDocument();
    expect(screen.getByText(/グロス 1:20:05/)).toHaveTextContent("時計 1:20:00");
    // The result among the athlete's own, then the coach's whole account, once.
    expect(
      screen.getByText(/いちばん速く、前回のレース（2025年3月30日）より2分10秒速い/),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/最後まで同じペースで走れました/)).toHaveLength(1);
    expect(screen.getByRole("link", { name: "総評の続き" })).toBeInTheDocument();
    expect(await lapRows()).toHaveLength(12);
  });

  it("test_run_without_heart_rate_or_gps", async () => {
    const bare = laps.map((row) => ({
      ...row,
      heart_rate: null,
      max_heart_rate: null,
    }));
    const series = seriesOf(0);
    open({
      "/api/activities/7": {
        activity: { ...activity, avg_heart_rate: null, max_heart_rate: null },
        splits: bare,
      },
      "/api/activities/7/report": reportOf(bare),
      "/api/activities/7/time-series": {
        ...series,
        metrics: {
          ...series.metrics,
          heart_rate: series.timestamps.map(() => null),
        },
      },
      "/api/activities/7/track": { points: [] },
    });
    expect(await lapRows()).toHaveLength(12);
    expect(screen.getByText(/心拍の記録はありません/)).toBeInTheDocument();
    expect(
      screen.queryByRole("columnheader", { name: "心拍" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("コースの地図")).not.toBeInTheDocument();
  });

  it("test_page_stands_without_the_report_and_the_note", async () => {
    open({
      "/api/activities/7/report": undefined,
      "/api/activities/7/sections": undefined,
    });
    expect(
      await screen.findByText(/計画やいつもとの比較を読み込めませんでした/, {}, {
        timeout: 5000,
      }),
    ).toBeInTheDocument();
    expect(await lapRows()).toHaveLength(12);
  }, 10000);

  it("test_pressing_the_figure_shows_that_kilometre", async () => {
    open();
    const figure = await screen.findByRole("slider", {
      name: "ペースと心拍の流れ",
    });
    fireEvent.keyDown(figure, { key: "ArrowLeft" });
    expect(figure).toHaveAttribute(
      "aria-valuetext",
      expect.stringContaining("km目"),
    );
    expect(
      screen.getByRole("button", { name: "全体に戻す" }),
    ).toBeInTheDocument();
  });

  it("test_an_older_version_without_a_note_leads_back", async () => {
    const version = (id: number) => ({
      run_id: id,
      created_at: `2026-03-29T1${id}:00:00`,
      section_types: [],
    });
    open({ "/api/activities/7/sections/versions": [version(2), version(1)] });
    const picker = await screen.findByRole("combobox", { name: /書いた日時/ });
    vi.mocked(fetch).mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            summary: {
              data: { summary: "前の総評です（★★★★☆ 4.0/5.0）。" },
              parse_error: false,
              raw: null,
            },
          }),
        ),
      ),
    );
    fireEvent.change(picker, { target: { value: "1" } });
    expect(await screen.findAllByText("前の総評です。")).not.toHaveLength(0);
    fireEvent.change(
      screen.getByRole("combobox", { name: /前に書いたもの/ }),
      { target: { value: "2" } },
    );
    expect(await screen.findByText("見本の一文目です。")).toBeInTheDocument();
  });

  it("test_only_an_adverse_reading_is_red", async () => {
    open();
    expect(await screen.findByText("270ms")).toHaveClass("nx-out");
    expect(screen.getByText(/接地時間は範囲の外で、悪い側です/)).toBeVisible();
  });
});
