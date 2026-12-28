import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "../../test/utils";
import NextPerformance from "./NextPerformance";

const TODAY = "2026-03-31";

const volume = (bucket: string, distance_km: number) => ({
  bucket,
  distance_km,
  duration_seconds: 5400,
  run_count: 2,
});

const easy = (month: string, pace: number) =>
  ["03", "10", "17"].map((day) => ({
    date: `${month}-${day}`,
    pace_at_hr140: pace,
  }));

const longRun = (
  activity_id: number,
  activity_date: string,
  decoupling_pct: number,
  avg_hr = 145,
) => ({
  activity_id,
  activity_date,
  distance_km: 20 + activity_id,
  decoupling_pct,
  avg_hr,
  pace_fade_pct: 0,
  gct_fade_pct: 1.5,
  vo_fade_pct: 0,
  vr_fade_pct: 0,
});

const form = (date: string, gct_delta: number, dynamics_source: string) => ({
  date,
  overall_score: null,
  gct_delta,
  vo_delta: 0.1,
  vr_delta: 0.5,
  dynamics_source,
});

const race = (activity_id: number, activity_date: string, seconds: number) => ({
  activity_id,
  activity_date,
  total_distance_km: 21.1,
  total_time_seconds: seconds + 3,
  official_net_seconds: seconds,
  official_status: "final",
  race_name: "見本ハーフ",
});

const PAYLOADS: Record<string, unknown> = {
  "/api/trends/volume?granularity=week": [
    volume("2021-05-03", 12),
    volume("2026-02-16", 40),
    volume("2026-03-02", 40),
    volume("2026-03-09", 40),
    volume("2026-03-16", 40),
    volume("2026-03-23", 40),
    volume("2026-03-30", 5),
  ],
  "/api/trends/volume?granularity=month": [
    volume("2021-05", 50),
    volume("2026-02", 120),
    volume("2026-03", 165),
  ],
  "/api/trends/objective-fitness": {
    objective_curve: [
      { date: "2021-05-04", vdot: 30, source_distance_km: 5 },
      { date: "2026-02-01", vdot: 34.5, source_distance_km: 5 },
      { date: "2026-03-15", vdot: 36.2, source_distance_km: 21 },
    ],
    garmin_vo2max: [{ date: "2026-02-01", value: 45 }],
    optimism_gap: null,
  },
  // No October to January: the line may not cross it.
  "/api/trends/easy-pace": [
    ...easy("2025-08", 470),
    ...easy("2025-09", 460),
    ...easy("2026-02", 450),
    ...easy("2026-03", 420),
  ],
  "/api/trends/intensity": [
    { month: "2026-02", zone_seconds: [3600, 7200, 3600, 0, 0] },
    { month: "2026-03", zone_seconds: [3600, 10800, 3600, 0, 0] },
  ],
  "/api/trends/form": [
    ...Array.from({ length: 12 }, (_, index) =>
      form(`2026-03-${String(index + 1).padStart(2, "0")}`, index % 3, "wrist"),
    ),
    form("2026-03-20", -9, "wrist"),
    form("2026-03-22", 20, "pod"),
  ],
  "/api/durability-trend": {
    activities: [
      longRun(1, "2026-02-15", 9.8),
      longRun(2, "2026-03-15", 1.2),
      longRun(3, "2026-03-22", 17, 105),
    ],
    trend: {},
  },
  "/api/weight-economy-coupling": { model: null, series: [] },
  "/api/trends/narration/notice": null,
  "/api/trends/narration": {
    granularity: "week",
    period_start: "2026-03-23",
    period_end: "2026-03-29",
    analysis_data: {},
    created_at: null,
  },
  "/api/activities": [
    race(2, "2026-03-15", 6900),
    race(9, "2025-03-16", 7500),
  ],
  "/api/trends/heat-adjusted": {
    status: "ok",
    coefficients: { beta_heat: 0.8, ref_temp_c: 15, n: 20 },
    points: [
      { date: "2025-08-10", temp_c: 30, raw_hr: 150, heat_cost: 12, neutral_hr: 138 },
    ],
  },
  "/api/trends/physiology": {
    vo2max: [],
    lactate_threshold: [{ date: "2026-03-15", heart_rate: 168, speed_mps: 3.2 }],
  },
  "/api/trends/critical-speed": [
    {
      quarter: "2026-Q1",
      cs_mps: 3.3,
      cs_pace_sec_per_km: 303,
      r_squared: 0.9991,
      n: 12,
      label: "",
    },
  ],
};

function open({
  without = [],
  overrides = {},
}: { without?: string[]; overrides?: Record<string, unknown> } = {}) {
  const served = Object.entries({ ...PAYLOADS, ...overrides });
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      const match = served.find(([prefix]) => url.startsWith(prefix));
      return Promise.resolve(
        match == null || without.some((prefix) => url.startsWith(prefix))
          ? new Response("{}", { status: 500 })
          : new Response(JSON.stringify(match[1])),
      );
    }),
  );
  return render(
    <MemoryRouter>
      <NextPerformance today={TODAY} />
    </MemoryRouter>,
  );
}

const ROWS = [
  "心拍140で走ったペース",
  "VDOT",
  "走った距離 km",
  "ゆっくり走った時間の割合",
  "長いランの後半の落ち",
];

const figure = () => screen.findByRole("slider", { name: "走力の推移" });

/** The five rows with everything landed. */
async function drawn() {
  const element = await figure();
  await waitFor(() =>
    expect(within(element).queryByText("読み込んでいます")).toBeNull(),
  );
  return element;
}

afterEach(() => vi.unstubAllGlobals());

describe("NextPerformance", () => {
  it("test_five_rows_share_one_axis", async () => {
    const { container } = open();
    const element = await drawn();
    for (const row of ROWS) {
      expect(within(element).getByText(row)).toBeInTheDocument();
    }
    // The same months under the first row and under the last.
    const names = within(element).getAllByText("4月");
    expect(names).toHaveLength(2);
    expect(names[0].getAttribute("x")).toBe(names[1].getAttribute("x"));
    // One line through all five plots, and the long run of that day stands on it.
    fireEvent.pointerDown(element, { clientX: 342 });
    expect(screen.getByText("3月22日 日曜")).toBeInTheDocument();
    const line = container.querySelector(".nx-s-pick")?.getAttribute("d") ?? "";
    const x = /^M([\d.]+) /.exec(line)?.[1];
    expect(line.match(/M/g)).toHaveLength(5);
    expect(container.querySelector("circle.nx-s-ring")).toHaveAttribute("cx", x);
  });

  it("test_period_moves_every_row", async () => {
    const { container } = open();
    let element = await drawn();
    const drawing = () => ({
      dots: element.querySelectorAll("circle.nx-f-past").length,
      steps: element.querySelector(".nx-s-past")?.getAttribute("d"),
      bar: element.querySelector("rect.nx-f-run")?.getAttribute("x"),
      zone: [...element.querySelectorAll("rect.nx-f-run-soft")]
        .at(-1)
        ?.getAttribute("x"),
      fade: element.querySelector("circle.nx-f-out")?.getAttribute("cx"),
    });
    const year = drawing();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("この1年");

    fireEvent.click(screen.getByRole("button", { name: "半年" }));
    element = await drawn();
    const half = drawing();
    for (const row of Object.keys(year) as (keyof typeof year)[]) {
      expect(half[row], row).not.toEqual(year[row]);
    }

    fireEvent.click(screen.getByRole("button", { name: "全期間" }));
    element = await drawn();
    expect(within(element).getAllByText("2021")).toHaveLength(2);
    expect(within(element).getAllByText("2026")).toHaveLength(2);
    expect(
      screen.getByText(/記録の中でいちばん速かった月は、2026年3月の7:00です/),
    ).toBeInTheDocument();
    expect(within(element).getByText(/棒は1か月/)).toBeInTheDocument();
    expect(container.querySelectorAll('[aria-pressed="true"]')).toHaveLength(1);
  });

  it("test_every_current_chart_is_reachable", async () => {
    open();
    await drawn();
    expect(
      await screen.findByRole("slider", { name: "走り方の推移" }),
    ).toBeInTheDocument();
    const figures: [string, string][] = [
      ["2021年からの月ごとの距離", "月ごとの距離"],
      ["週の距離と4週の平均", "週の距離と4週の平均"],
      ["暑さの影響", "暑さで上がった心拍"],
      ["心拍ゾーンごとの時間", "心拍ゾーンごとの時間"],
      ["長いランの後半の接地時間", "長いランの後半の接地時間"],
    ];
    for (const [title, label] of figures) {
      expect(screen.queryByRole("slider", { name: label })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: title }));
      expect(await screen.findByRole("slider", { name: label })).toBeInTheDocument();
    }
    fireEvent.click(
      screen.getByRole("button", { name: "乳酸閾値とクリティカルスピード" }),
    );
    expect(await screen.findByText("168")).toBeInTheDocument();
    expect(await screen.findByText("2026年1–3月")).toBeInTheDocument();
    // And the way to the coach's notes.
    expect(
      screen.getByRole("link", { name: "3月23日から3月29日の週のコーチの解説" }),
    ).toHaveAttribute("href", "/next/weekly-notes/2026-03-23");
  });

  it("test_reference_runs_are_drawn_apart", async () => {
    const { container } = open();
    await drawn();
    // 17% on a run at 105 bpm is past the line, and still not red.
    expect(container.querySelectorAll("circle.nx-s-ring")).toHaveLength(1);
    expect(container.querySelectorAll("circle.nx-f-out")).toHaveLength(1);
    expect(screen.getByText(/平均心拍が120に届かなかった/)).toBeInTheDocument();
    expect(
      screen.getByText(/10km以上走った2本のうち、後半の落ちが5%を超えたのは1本です/),
    ).toBeInTheDocument();
  });

  it("test_page_opens_with_what_moved", async () => {
    const { container } = open();
    await screen.findByText(
      /半年前の9月（7:40）より1kmあたり40秒速くなっています。直近の4週では、VDOTが34.5から36.2に上がり/,
    );
    expect(
      screen.getByText(
        /2026年3月の見本ハーフは、2025年3月の2:05:00より10分速い1:55:00でした/,
      ),
    ).toBeInTheDocument();
    expect(
      [...container.querySelectorAll(".nx-lead dd:first-of-type")].map(
        (value) => value.textContent,
      ),
    ).toEqual(["7:00", "36.2"]);
  });

  it("test_pressing_a_day_shows_that_runs_values", async () => {
    open();
    const element = await drawn();
    fireEvent.keyDown(element, { key: "End" });
    fireEvent.keyDown(element, { key: "ArrowLeft" });
    fireEvent.keyDown(element, { key: "ArrowLeft" });
    expect(screen.getByText("3月15日 日曜")).toBeInTheDocument();
    expect(screen.getByText("見本ハーフ")).toBeInTheDocument();
    expect(within(element).getByText("+1.2")).toBeInTheDocument();
    expect(within(element).getByText("3/9の週")).toBeInTheDocument();
    expect(element).toHaveAttribute(
      "aria-valuetext",
      "3月15日 日曜 心拍140のペース 記録なし、VDOT 36.2、3/9の週の距離 40.0km、3月のゆっくり走った割合 80%、後半の落ち +1.2%",
    );
  });

  it("test_pace_line_breaks_over_months_without_runs", async () => {
    open();
    const element = await drawn();
    const line = element.querySelector(".nx-s-run")?.getAttribute("d") ?? "";
    expect(line.match(/M/g)).toHaveLength(2);
  });

  it("test_form_numbers_name_their_own_day", async () => {
    open();
    const element = await screen.findByRole("slider", { name: "走り方の推移" });
    expect(within(element).getByText("3月20日")).toBeInTheDocument();
    expect(within(element).getByText("3月22日")).toBeInTheDocument();
  });

  it("test_form_of_several_years_names_the_years", async () => {
    open({
      overrides: {
        "/api/trends/form": [
          form("2023-11-20", 1, "wrist"),
          form("2024-06-01", 1, "wrist"),
          form("2026-03-20", 1, "wrist"),
        ],
      },
    });
    await drawn();
    fireEvent.click(screen.getByRole("button", { name: "全期間" }));
    const element = await screen.findByRole("slider", { name: "走り方の推移" });
    // Six weeks of 2023 have no room for a name.
    expect(within(element).queryByText("2023")).toBeNull();
    for (const year of ["2024", "2025", "2026"]) {
      expect(within(element).getByText(year)).toBeInTheDocument();
    }
    fireEvent.keyDown(element, { key: "Home" });
    expect(screen.getByText("2023年11月20日 月曜")).toBeInTheDocument();
  });

  it("test_a_rise_of_exactly_the_limit_is_named", async () => {
    open({
      overrides: {
        "/api/trends/objective-fitness": {
          objective_curve: [
            { date: "2026-02-01", vdot: 35.2, source_distance_km: 5 },
            { date: "2026-03-08", vdot: 35.5, source_distance_km: 5 },
          ],
          garmin_vo2max: [],
          optimism_gap: null,
        },
      },
    });
    expect(within(await drawn()).getByText("3/8で35.5")).toBeInTheDocument();
  });

  it("test_failed_row_says_so_and_leaves_the_rest", async () => {
    open({ without: ["/api/trends/objective-fitness", "/api/trends/form"] });
    const element = await drawn();
    expect(within(element).getAllByText("読み込めませんでした")).toHaveLength(1);
    expect(screen.getByText(/^VDOTを読み込めませんでした/)).toBeInTheDocument();
    expect(
      await screen.findByText(/^走り方を読み込めませんでした/),
    ).toBeInTheDocument();
    expect(element.querySelectorAll("circle.nx-f-past")).toHaveLength(12);
  });

  it("test_no_records_yet", async () => {
    const empty = Object.fromEntries(
      Object.keys(PAYLOADS)
        .filter((path) => path !== "/api/weight-economy-coupling")
        .map((path) => [path, []]),
    );
    open({
      overrides: {
        ...empty,
        "/api/trends/objective-fitness": {
          objective_curve: [],
          garmin_vo2max: [],
          optimism_gap: null,
        },
        "/api/durability-trend": { activities: [], trend: {} },
        "/api/trends/narration/notice": null,
      },
      without: ["/api/trends/narration?"],
    });
    const element = await drawn();
    expect(within(element).getAllByText("この期間の記録はありません")).toHaveLength(4);
    expect(
      await screen.findByText("前と比べられるだけの記録が、まだありません。"),
    ).toBeInTheDocument();
    // Pressing an empty figure reads nothing, and breaks nothing.
    fireEvent.pointerDown(element, { clientX: 100 });
    fireEvent.keyDown(element, { key: "ArrowLeft" });
    fireEvent.keyDown(element, { key: "End" });
    fireEvent.click(screen.getByRole("button", { name: "月ごとの距離" }));
    expect(await screen.findByText("走った記録がまだありません。")).toBeInTheDocument();
  });
});
