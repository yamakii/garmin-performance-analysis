import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "../test/utils";
import WeeklyNote from "./WeeklyNote";

// EChart is replaced by a collector: jsdom has no canvas to draw on, and the
// contract is which data each chart is given.
const charts = vi.hoisted(() => new Map<string, ChartOption>());

interface ChartOption {
  xAxis: { data: string[] };
  series: { data: { value: number | null }[] }[];
}

vi.mock("../components/EChart", () => ({
  default: (props: { option: unknown; ariaLabel: string }) => {
    charts.set(props.ariaLabel, props.option as ChartOption);
    return <div role="img" aria-label={props.ariaLabel} />;
  },
}));

const HRV_CHART = "夜間の心拍変動のグラフ";
const DISTANCE_CHART = "週の距離のグラフ";
const PACE_CHART = "2本のランの1kmごとのペースのグラフ";

// 10/6 was never written, so 9/29 and 10/13 are neighbours.
const WEEKS = [
  { period_start: "2025-10-20", period_end: "2025-10-26" },
  { period_start: "2025-10-13", period_end: "2025-10-19" },
  { period_start: "2025-09-29", period_end: "2025-10-05" },
];

const version = (start: string, narrative: string, created_at: string) => ({
  granularity: "week",
  period_start: start,
  period_end: WEEKS.find((week) => week.period_start === start)?.period_end,
  analysis_data: {
    narrative,
    key_learnings: ["低い心拍で長く走れました。"],
    recommendations: ["次の週は距離を減らします。"],
  },
  created_at,
});

const VERSIONS: Record<string, unknown[]> = {
  "2025-10-20": [
    version("2025-10-20", "最新の週の文章です。", "2025-10-27T09:00:00"),
  ],
  "2025-10-13": [
    version("2025-10-13", "書き直した文章です。", "2025-10-21T09:00:00"),
    version("2025-10-13", "最初の文章です。", "2025-10-20T09:00:00"),
  ],
  "2025-09-29": [
    version("2025-09-29", "9月の週の文章です。", "2025-10-06T09:00:00"),
  ],
};

// A week told in blocks (#1889): the coach's text holds no number, and
// page_records is what the server looked up for the ids and the day in it.
const PAGE_VERSION = {
  ...version("2025-10-13", "", "2025-10-20T09:00:00"),
  analysis_data: {
    page: {
      headline: "歩かずに走りきった週",
      lead: "下げる日を自分で選べました。",
      blocks: [
        {
          type: "run_compare",
          activity_id: 2,
          other_activity_id: 1,
          comment: "暑さのせいではありません。",
        },
        { type: "quote", context_id: 7, text: "自信になりました" },
        { type: "mornings", comment: "崩れたのは一日だけでした。" },
        { type: "week_distance", comment: "積み上げに戻しました。" },
        { type: "text", title: "シューズのこと", text: "替えどきです。" },
        { type: "next_session", date: "2025-10-25", comment: "下げてもかまいません。" },
      ],
    },
  },
  page_records: {
    runs: {
      "1": {
        activity_id: 1,
        activity_date: "2025-09-21",
        distance_km: 30.07,
        pace_s_per_km: 404.2,
        heart_rate: 142,
        temp_c: 12.2,
        wind_mps: 1.4,
        week_km_before: 19.9,
        laps: [
          { end_km: 1, pace_s_per_km: 383 },
          { end_km: 2, pace_s_per_km: 399 },
        ],
      },
      "2": {
        activity_id: 2,
        activity_date: "2025-10-19",
        distance_km: 30.01,
        pace_s_per_km: 417.9,
        heart_rate: 143,
        temp_c: 3.9,
        wind_mps: null,
        week_km_before: 31,
        laps: [
          { end_km: 1, pace_s_per_km: 424 },
          { end_km: 2, pace_s_per_km: 427 },
        ],
      },
    },
    quotes: {
      "7": { activity_id: 2, activity_date: "2025-10-19", distance_km: 30.01 },
    },
    sessions: { "2025-10-25": { title: "ロング18km" } },
  },
};

const MORNINGS = [
  {
    date: "2025-10-13",
    resting_hr: 47,
    hrv_overnight_ms: 60,
    hrv_baseline_low: 50,
    hrv_baseline_high: 70,
  },
  {
    date: "2025-10-15",
    resting_hr: 52,
    hrv_overnight_ms: 45,
    hrv_baseline_low: 50,
    hrv_baseline_high: 70,
  },
];

const volume = (bucket: string, distance_km: number) => ({
  bucket,
  distance_km,
  duration_seconds: 5400,
  run_count: 2,
});

// Nothing was run in the week of 10/6.
const VOLUME = [
  volume("2025-09-29", 30),
  volume("2025-10-13", 42.5),
  volume("2025-10-20", 55),
];

function stubFetch({
  weeks = WEEKS,
  failPrefix,
  volumes = VOLUME,
  versions = VERSIONS,
}: {
  weeks?: typeof WEEKS;
  versions?: Record<string, unknown[]>;
  failPrefix?: string;
  volumes?: typeof VOLUME;
} = {}) {
  const ok = (body: unknown) =>
    Promise.resolve(new Response(JSON.stringify(body)));
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      if (failPrefix != null && url.startsWith(failPrefix)) {
        return Promise.resolve(new Response("{}", { status: 500 }));
      }
      if (url === "/api/trends/narration/weeks") {
        return ok(weeks);
      }
      if (url.startsWith("/api/trends/narration/versions")) {
        const start = new URL(url, "http://x").searchParams.get("period_start");
        return ok(versions[start ?? ""] ?? []);
      }
      if (url === "/api/trends/mornings?start_date=2025-10-13&end_date=2025-10-19") {
        return ok(MORNINGS);
      }
      if (url.startsWith("/api/trends/mornings")) {
        return ok([]);
      }
      if (url.startsWith("/api/trends/volume")) {
        return ok(volumes);
      }
      throw new Error(`unexpected request: ${url}`);
    }),
  );
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/weekly-notes" element={<WeeklyNote />} />
        <Route path="/weekly-notes/:weekStart" element={<WeeklyNote />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => charts.clear());
afterEach(() => vi.unstubAllGlobals());

describe("WeeklyNote", () => {
  it("test_opens_a_past_week_with_its_text_and_charts", async () => {
    stubFetch();
    renderAt("/weekly-notes/2025-10-13");

    expect(await screen.findByText("書き直した文章です。")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "10/13〜10/19 の解説" }),
    ).toBeInTheDocument();
    expect(screen.getByText("低い心拍で長く走れました。")).toBeInTheDocument();
    expect(screen.getByText("次の週は距離を減らします。")).toBeInTheDocument();

    // Seven days whatever was recorded; the missing mornings stay empty.
    await screen.findByRole("img", { name: HRV_CHART });
    const hrv = charts.get(HRV_CHART)!;
    expect(hrv.xAxis.data).toHaveLength(7);
    expect(hrv.series.at(-1)!.data.map((d) => d.value)).toEqual([
      60, null, 45, null, null, null, null,
    ]);
    expect(
      screen.getAllByRole("cell").map((cell) => cell.textContent),
    ).toEqual(["47", "—", "52", "—", "—", "—", "—"]);
    expect(
      screen.getAllByRole("columnheader").map((cell) => cell.textContent),
    ).toEqual([
      "10/13月",
      "10/14火",
      "10/15水",
      "10/16木",
      "10/17金",
      "10/18土",
      "10/19日",
    ]);
  });

  it("opens the latest week when none is named", async () => {
    stubFetch();
    renderAt("/weekly-notes");

    expect(await screen.findByText("最新の週の文章です。")).toBeInTheDocument();
  });

  it("test_week_links_skip_a_week_without_a_note", async () => {
    stubFetch();
    renderAt("/weekly-notes/2025-10-13");

    const nav = await screen.findByRole("navigation", { name: "週の移動" });
    expect(within(nav).getByRole("link", { name: "次の週 →" })).toHaveAttribute(
      "href",
      "/weekly-notes/2025-10-20",
    );
    fireEvent.click(within(nav).getByRole("link", { name: "← 前の週" }));

    expect(await screen.findByText("9月の週の文章です。")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "← 前の週" })).toBeNull();

    fireEvent.change(screen.getByRole("combobox", { name: "週を選ぶ" }), {
      target: { value: "2025-10-20" },
    });
    expect(await screen.findByText("最新の週の文章です。")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "次の週 →" })).toBeNull();
  });

  it("test_version_picker_only_when_a_week_has_versions", async () => {
    stubFetch();
    renderAt("/weekly-notes/2025-10-13");

    fireEvent.change(await screen.findByLabelText("版を選択:"), {
      target: { value: "1" },
    });
    expect(screen.getByText("最初の文章です。")).toBeInTheDocument();
    expect(screen.getByText("旧版を表示中")).toBeInTheDocument();

    // The older version does not follow to the next week.
    fireEvent.click(screen.getByRole("link", { name: "次の週 →" }));
    expect(await screen.findByText("最新の週の文章です。")).toBeInTheDocument();
    expect(screen.queryByLabelText("版を選択:")).toBeNull();
  });

  it("test_text_stays_when_a_chart_fails", async () => {
    stubFetch({ failPrefix: "/api/trends/mornings" });
    renderAt("/weekly-notes/2025-10-13");

    expect(await screen.findByText("書き直した文章です。")).toBeInTheDocument();
    expect(
      await screen.findByRole("img", { name: DISTANCE_CHART }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: HRV_CHART })).toBeNull();
  });

  it("test_distance_chart_ends_at_the_week", async () => {
    stubFetch();
    renderAt("/weekly-notes/2025-10-13");

    await screen.findByRole("img", { name: DISTANCE_CHART });
    const chart = charts.get(DISTANCE_CHART)!;
    expect(chart.xAxis.data).toEqual(["9/29", "10/6", "10/13"]);
    expect(chart.series[0].data.map((d) => d.value)).toEqual([30, 0, 42.5]);
  });

  it("shows the week and the eight before it, however far back the runs go", async () => {
    stubFetch({ volumes: [volume("2025-07-07", 20), ...VOLUME] });
    renderAt("/weekly-notes/2025-10-13");

    await screen.findByRole("img", { name: DISTANCE_CHART });
    const weeks = charts.get(DISTANCE_CHART)!.xAxis.data;
    expect(weeks).toHaveLength(9);
    expect([weeks[0], weeks[8]]).toEqual(["8/18", "10/13"]);
  });

  it("test_page_blocks_render_numbers_from_records", async () => {
    stubFetch({ versions: { "2025-10-13": [PAGE_VERSION] } });
    renderAt("/weekly-notes/2025-10-13");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "歩かずに走りきった週",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("下げる日を自分で選べました。")).toBeInTheDocument();

    // The coach's order, under headings the site makes from the records.
    await screen.findByRole("img", { name: DISTANCE_CHART });
    await screen.findByRole("img", { name: HRV_CHART });
    expect(
      screen
        .getAllByRole("heading", { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual([
      "9/21 の30kmと比べて",
      "朝の回復",
      "週の距離",
      "シューズのこと",
      "次は 10/25 のロング18km",
    ]);
    expect(screen.getByText("替えどきです。")).toBeInTheDocument();
    expect(screen.getByText("下げてもかまいません。")).toBeInTheDocument();

    const comparison = screen.getByRole("table", { name: "2本のランの比較" });
    expect(
      within(comparison)
        .getAllByRole("row")
        .map((row) => row.textContent),
    ).toEqual([
      "10/199/21",
      "距離30.0 km30.1 km",
      "平均ペース6:58/km6:44/km",
      "平均心拍143 bpm142 bpm",
      "気温4°C12°C",
      "風-1.4 m/s",
      "その週に先に走った距離31 km20 km",
    ]);
    expect(
      charts.get(PACE_CHART)!.series.map((s) => s.data),
    ).toEqual([
      [[1, 383], [2, 399]],
      [[1, 424], [2, 427]],
    ]);

    const quote = screen.getByText("「自信になりました」").closest("figure")!;
    expect(within(quote).getByText("10/19 の30kmのあと")).toBeInTheDocument();
  });

  it("points a week without a note to the latest one", async () => {
    stubFetch();
    renderAt("/weekly-notes/2025-10-06");

    expect(await screen.findByText("この週の解説はありません")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "最新の週の解説へ" }),
    ).toHaveAttribute("href", "/weekly-notes");
  });

  it("says so before the first note is written", async () => {
    stubFetch({ weeks: [] });
    renderAt("/weekly-notes");

    expect(await screen.findByText("週の解説はまだありません")).toBeInTheDocument();
  });
});
