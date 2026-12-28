import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "../test/utils";
import {
  HARD_TIME_COLOR,
  METRIC_COLORS,
  THRESHOLD_LINE,
} from "../components/chartTheme";
import Performance from "./Performance";

// EChart is replaced by a collector: the page's contract is which window each
// chart is given, and jsdom has no canvas to draw on.
const charts = vi.hoisted(() => new Map<string, ChartOption>());

interface ChartOption {
  xAxis: { type: string; min?: number; max?: number; data?: string[] };
  series?: { name?: string; itemStyle?: { color?: string } }[];
}

vi.mock("../components/EChart", () => ({
  default: (props: { option: unknown; ariaLabel: string }) => {
    charts.set(props.ariaLabel, props.option as ChartOption);
    return <div role="img" aria-label={props.ariaLabel} />;
  },
}));

const TODAY = "2025-10-22";

const volume = (bucket: string, distance_km: number) => ({
  bucket,
  distance_km,
  duration_seconds: 5400,
  run_count: 2,
});

const NARRATION = {
  granularity: "week",
  period_start: "2025-10-13",
  period_end: "2025-10-19",
  analysis_data: { summary: "今週は距離を維持しながらHRを抑えられています。" },
  created_at: "2025-10-20T09:00:00",
};

const easyRun = (date: string, pace_at_hr140: number) => ({
  date,
  pace_at_hr140,
});

const longRun = (
  activity_id: number,
  activity_date: string,
  decoupling_pct: number,
) => ({
  activity_id,
  activity_date,
  distance_km: 21,
  decoupling_pct,
  avg_hr: 150,
  pace_fade_pct: 5.1,
  gct_fade_pct: 5.8,
  vo_fade_pct: 3.2,
  vr_fade_pct: 2.6,
});

const PAYLOADS: Record<string, unknown> = {
  "/api/trends/volume?granularity=week": [
    volume("2023-03-06", 12),
    volume("2025-09-22", 30),
    volume("2025-09-29", 20),
    volume("2025-10-20", 8),
  ],
  "/api/trends/volume?granularity=month": [
    volume("2023-03", 40),
    volume("2025-10", 120),
  ],
  "/api/trends/objective-fitness": {
    // Six weeks apart, so the page can read a four-week VDOT delta (+0.7).
    objective_curve: [
      { date: "2025-09-01", vdot: 34.5, source_distance_km: 5 },
      { date: "2025-10-13", vdot: 35.2, source_distance_km: 5 },
    ],
    garmin_vo2max: [{ date: "2025-10-13", value: 45.1 }],
    optimism_gap: null,
  },
  "/api/trends/easy-pace": [
    easyRun("2025-04-02", 480),
    easyRun("2025-04-09", 480),
    easyRun("2025-04-16", 480),
    easyRun("2025-09-02", 460),
    easyRun("2025-09-09", 460),
    easyRun("2025-09-16", 460),
    easyRun("2025-10-02", 420),
    easyRun("2025-10-09", 420),
    easyRun("2025-10-16", 420),
  ],
  "/api/trends/intensity": [
    { month: "2025-09", zone_seconds: [0, 3600, 3600, 0, 0] },
    { month: "2025-10", zone_seconds: [3600, 7200, 3600, 0, 0] },
  ],
  "/api/trends/form": [
    {
      date: "2025-10-06",
      overall_score: 4.2,
      gct_delta: 2.5,
      vo_delta: 0.4,
      vr_delta: 0.3,
      dynamics_source: "wrist",
    },
  ],
  "/api/durability-trend": {
    activities: [longRun(1, "2025-10-05", 4.2), longRun(2, "2025-10-19", 6.3)],
    trend: {
      decoupling_slope_per_day: 0.15,
      data_points: 2,
      direction: "worsening",
      gct_fade_slope_per_day: 0.26,
      form_direction: "worsening",
    },
  },
  "/api/weight-economy-coupling": {
    weeks: 52,
    n_matched: 0,
    weight_spread_kg: 0,
    model: null,
    series: [],
    note: "",
  },
  "/api/trends/narration/notice": null,
  "/api/trends/narration": NARRATION,
};

/** The in-page table of contents: one list drives the nav and the blocks. */
const SECTIONS = [
  { id: "fitness", label: "走力" },
  { id: "easy-pace", label: "同じ心拍でのペース" },
  { id: "volume", label: "走行量" },
  { id: "intensity", label: "強度の配分" },
  { id: "durability", label: "後半の落ち" },
  { id: "form", label: "フォーム" },
];

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function stubFetch({
  overrides = {},
  // Any endpoint starting with this never resolves: a slow block.
  slowPrefix,
  narration404 = false,
}: {
  overrides?: Record<string, unknown>;
  slowPrefix?: string;
  narration404?: boolean;
} = {}): void {
  const payloads = Object.entries({ ...PAYLOADS, ...overrides });
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation((url: string) => {
      if (slowPrefix != null && url.startsWith(slowPrefix)) {
        return new Promise<Response>(() => {});
      }
      if (narration404 && url.startsWith("/api/trends/narration")) {
        return Promise.resolve(jsonResponse({ detail: "not found" }, 404));
      }
      const match = payloads.find(([prefix]) => url.startsWith(prefix));
      return match != null
        ? Promise.resolve(jsonResponse(match[1]))
        : Promise.reject(new Error(`Unexpected fetch: ${url}`));
    }),
  );
}

/** The page links its vitals cells to in-page anchors, so it needs a router. */
function renderPerformance() {
  return render(
    <MemoryRouter>
      <Performance />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  charts.clear();
  // Only the clock is fixed; the timers the queries rely on keep running.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T12:00:00`) });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Performance", () => {
  it("test_performance_page_six_sections", async () => {
    stubFetch();
    const { container } = renderPerformance();

    // The verdict is the page's h1: the reader lands on the judgement.
    expect(await screen.findByText("速くなっている。")).toBeInTheDocument();
    expect(
      await screen.findByText("VDOTも、同じ心拍でのペースも上昇。"),
    ).toBeInTheDocument();

    const headings = await screen.findAllByRole("heading", { level: 2 });
    expect(headings.map((h) => h.textContent)).toEqual(
      SECTIONS.map(({ label }) => label),
    );
    // Every entry of the table of contents reaches a rendered section.
    const nav = screen.getByRole("navigation", { name: "セクション目次" });
    for (const { id, label } of SECTIONS) {
      expect(within(nav).getByRole("link", { name: label })).toHaveAttribute(
        "href",
        `#${id}`,
      );
      expect(container.querySelector(`#${id}`)).not.toBeNull();
    }
  });

  it("test_missing_narration_is_said_beside_the_last_one", async () => {
    stubFetch({
      overrides: {
        "/api/trends/narration/notice": {
          period_start: "2025-10-13",
          period_end: "2025-10-19",
          reason: null,
        },
      },
    });
    renderPerformance();

    expect(
      await screen.findByText("10/13〜10/19 の解説を作れていません。"),
    ).toBeInTheDocument();
  });

  it("test_hard_time_is_not_a_warning_colour", async () => {
    stubFetch();
    renderPerformance();
    await screen.findByRole("img", {
      name: "走行時間と低い強度の割合のグラフ",
    });

    // Hard running is a share of the month, not a fault (#1835).
    const hard = charts
      .get("走行時間と低い強度の割合のグラフ")
      ?.series?.find((series) => series.name === "Z3以上");
    expect(hard?.itemStyle?.color).toBe(HARD_TIME_COLOR);
    expect([
      METRIC_COLORS.heart_rate,
      ...Object.values(THRESHOLD_LINE),
    ]).not.toContain(HARD_TIME_COLOR);
  });

  it("test_period_switch_moves_every_chart", async () => {
    stubFetch();
    renderPerformance();
    await screen.findByRole("img", { name: "接地時間のずれの推移グラフ" });
    await screen.findByRole("img", { name: "長いランの後半の落ちのグラフ" });

    const dated = [
      "実走からのVDOTとGarmin VO2maxの推移グラフ",
      "心拍140に換算したペースの推移グラフ",
      "長いランの後半の落ちのグラフ",
      "接地時間のずれの推移グラフ",
      "上下動のずれの推移グラフ",
      "上下動比のずれの推移グラフ",
    ];
    /** The distinct axis starts of the dated charts. */
    const starts = () => [
      ...new Set(dated.map((name) => charts.get(name)?.xAxis.min)),
    ];
    const year = starts();
    expect(year).toHaveLength(1);
    expect(charts.get("週ごとの距離のグラフ")?.xAxis.data?.[0]).toBe(
      "2024-10-28",
    );
    expect(
      charts.get("走行時間と低い強度の割合のグラフ")?.xAxis.data,
    ).toHaveLength(12);

    const segment = screen.getByRole("group", { name: "期間" });
    fireEvent.click(within(segment).getByRole("button", { name: "半年" }));
    const half = starts();
    expect(half).toHaveLength(1);
    expect(half[0]).toBeGreaterThan(year[0] ?? Infinity);
    expect(charts.get("週ごとの距離のグラフ")?.xAxis.data?.[0]).toBe(
      "2025-04-28",
    );
    expect(
      charts.get("走行時間と低い強度の割合のグラフ")?.xAxis.data,
    ).toHaveLength(6);

    fireEvent.click(within(segment).getByRole("button", { name: "全期間" }));
    const all = starts();
    expect(all).toHaveLength(1);
    expect(all[0]).toBeLessThan(year[0] ?? -Infinity);
    // Years of weekly bars are a texture: the whole record is drawn by month,
    // and the shares by year.
    await screen.findByRole("img", { name: "月ごとの距離のグラフ" });
    expect(
      screen.queryByRole("img", { name: "週ごとの距離のグラフ" }),
    ).toBeNull();
    expect(
      charts.get("走行時間と低い強度の割合のグラフ")?.xAxis.data,
    ).toEqual(["2025年"]);
  });

  it("test_performance_vitals_row", async () => {
    stubFetch();
    renderPerformance();

    const vitals = await screen.findByRole("region", { name: "客観指標" });
    expect(await within(vitals).findByText("35.2")).toBeInTheDocument();
    expect(within(vitals).getByText("4週で +0.7")).toBeInTheDocument();
    expect(await within(vitals).findByText("7:00")).toBeInTheDocument();
    expect(
      within(vitals).getByText("10月・半年前は 8:00"),
    ).toBeInTheDocument();
    expect(await within(vitals).findByText("75")).toBeInTheDocument();

    // 6.3% misses the 5% line, so its note is the warn tone.
    expect(await within(vitals).findByText("+6.3")).toBeInTheDocument();
    expect(within(vitals).getByText(/目安は5%以下/).className).toContain(
      "text-status-warn",
    );
  });

  it("keeps the slower measures folded until they are asked for", async () => {
    stubFetch({
      overrides: {
        "/api/trends/physiology": {
          vo2max: [],
          lactate_threshold: [
            { date: "2025-10-13", heart_rate: 168, speed_mps: 3.2 },
          ],
        },
        "/api/trends/critical-speed": [],
      },
    });
    renderPerformance();

    const summary = await screen.findByText(
      "乳酸閾値とクリティカルスピードを見る",
    );
    expect(screen.queryByText("乳酸閾値（Garminの推定）")).toBeNull();
    expect(fetch).not.toHaveBeenCalledWith(
      expect.stringContaining("/api/trends/physiology"),
    );

    const details = summary.closest("details") as HTMLDetailsElement;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    expect(
      await screen.findByText("乳酸閾値（Garminの推定）"),
    ).toBeInTheDocument();
  });

  it("test_performance_hides_narration_when_absent", async () => {
    stubFetch({ narration404: true });
    renderPerformance();

    // The verdict still stands on its numbers; only the prose is missing.
    expect(await screen.findByText("速くなっている。")).toBeInTheDocument();
    expect(screen.queryByText(/のコーチ解説/)).toBeNull();
  });

  it("test_performance_opens_with_the_two_measures", async () => {
    stubFetch();
    renderPerformance();

    expect(
      await screen.findByText(
        "4週で、実走からのVDOTは 34.5 から 35.2 になりました。心拍140のペースは1kmあたり40秒速くなりました。",
      ),
    ).toBeInTheDocument();
  });

  it("test_performance_links_to_the_week_note", async () => {
    stubFetch();
    renderPerformance();

    expect(
      await screen.findByRole("link", { name: "10/13〜10/19 のコーチ解説 →" }),
    ).toHaveAttribute("href", "/weekly-notes/2025-10-13");
    // The text itself is read on that page.
    expect(screen.queryByText(/今週は距離を維持しながら/)).toBeNull();
  });

  it("says so when the period holds no long run", async () => {
    stubFetch({
      overrides: {
        "/api/durability-trend": {
          activities: [],
          trend: {
            decoupling_slope_per_day: 0,
            data_points: 0,
            direction: "insufficient_data",
            gct_fade_slope_per_day: null,
            form_direction: "insufficient_data",
          },
        },
      },
    });
    renderPerformance();

    expect(
      await screen.findByText("この期間に10km以上のランがありません"),
    ).toBeInTheDocument();
  });

  it("renders resolved blocks independently of slow ones", async () => {
    stubFetch({ slowPrefix: "/api/trends/easy-pace" });
    renderPerformance();

    expect(await screen.findByText(/今週は途中で 8\.0km/)).toBeInTheDocument();
    expect(
      screen
        .getAllByRole("status")
        .some((el) => el.getAttribute("aria-label") === "同じ心拍でのペース"),
    ).toBe(true);
  });
});
