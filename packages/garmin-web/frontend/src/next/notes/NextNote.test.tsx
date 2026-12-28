import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  expectNoPictographs,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "../../test/utils";
import NextNote from "./NextNote";

// Every number and word here is made up. 10/6 was never written, so 9/29 and
// 10/13 are neighbours.
const WEEKS = [
  { period_start: "2025-10-20", period_end: "2025-10-26" },
  { period_start: "2025-10-13", period_end: "2025-10-19" },
  { period_start: "2025-09-29", period_end: "2025-10-05" },
];

const LONG = "長く書かれた週の文章です。".repeat(40);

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
    version("2025-10-13", `書き直した文章です。\n\n${LONG}`, "2025-10-21T09:00:00"),
    version("2025-10-13", "最初の文章です。", "2025-10-20T09:00:00"),
  ],
  "2025-09-29": [
    version("2025-09-29", "9月の週の文章です。", "2025-10-06T09:00:00"),
  ],
};

const record = (id: number, date: string, laps: number[]) => ({
  activity_id: id,
  activity_date: date,
  distance_km: 20.04,
  pace_s_per_km: 400 + id,
  heart_rate: 140,
  temp_c: 12.4,
  wind_mps: id === 1 ? 1.4 : null,
  week_km_before: 10 * id,
  laps: laps.map((pace_s_per_km, index) => ({
    end_km: index + 1,
    pace_s_per_km,
  })),
});

const PAGE = {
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
    { type: "next_session", date: "2025-10-28", comment: "軽めに。" },
  ],
};

const RECORDS = {
  runs: {
    "1": record(1, "2025-09-21", [390, 410]),
    "2": record(2, "2025-10-19", [405, 415]),
  },
  quotes: {
    "7": { activity_id: 2, activity_date: "2025-10-19", distance_km: 20.04 },
  },
  sessions: { "2025-10-25": { title: "ロング18km" } },
};

const pageVersion = (records: unknown = RECORDS) => ({
  ...version("2025-10-13", "", "2025-10-22T09:00:00"),
  analysis_data: { page: PAGE },
  page_records: records,
});

const morning = (date: string, resting_hr: number, hrv_overnight_ms: number) => ({
  date,
  resting_hr,
  hrv_overnight_ms,
  hrv_baseline_low: 50,
  hrv_baseline_high: 70,
});

const MORNINGS = [
  morning("2025-10-13", 47, 60),
  morning("2025-10-15", 52, 45),
  // Prints as 50, the lowest of the band: not under it.
  morning("2025-10-16", 48, 49.6),
];

const volume = (bucket: string, distance_km: number) => ({
  bucket,
  distance_km,
  duration_seconds: 5400,
  run_count: 2,
});

function stubFetch({
  weeks = WEEKS,
  versions = VERSIONS,
  fail,
}: {
  weeks?: typeof WEEKS;
  versions?: Record<string, unknown[]>;
  fail?: string;
} = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      const { pathname, searchParams } = new URL(url, "http://x");
      const answers: Record<string, () => unknown> = {
        "/api/trends/narration/weeks": () => weeks,
        "/api/trends/narration/versions": () =>
          versions[searchParams.get("period_start") ?? ""] ?? [],
        "/api/trends/mornings": () =>
          searchParams.get("start_date") === "2025-10-13" ? MORNINGS : [],
        // Nothing was run in the week of 10/6.
        "/api/trends/volume": () => [
          volume("2025-07-07", 20),
          volume("2025-09-29", 30),
          volume("2025-10-13", 42.5),
          volume("2025-10-20", 55),
        ],
        "/api/activities": () => [
          {
            activity_id: 2,
            activity_date: "2025-10-19",
            total_distance_km: 20.04,
          },
        ],
      };
      const isDown = pathname === fail || !(pathname in answers);
      return Promise.resolve(
        new Response(JSON.stringify(isDown ? {} : answers[pathname]()), {
          status: isDown ? 500 : 200,
        }),
      );
    }),
  );
}

function open(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        {["/weekly-notes", "/weekly-notes/:weekStart"].map((at) => (
          <Route
            key={at}
            path={at}
            element={<NextNote todayIso="2025-10-28" />}
          />
        ))}
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("NextNote", () => {
  it("test_blocks_keep_the_coachs_order", async () => {
    stubFetch({ versions: { "2025-10-13": [pageVersion()] } });
    const { container } = open("/weekly-notes/2025-10-13");

    await screen.findByRole("slider", { name: "7日間の朝の回復" });
    expect(
      screen.getAllByRole("heading").map((heading) => heading.textContent),
    ).toEqual([
      "10月13日〜19日の解説",
      "歩かずに走りきった週",
      "9月21日の20kmと比べて",
      "朝の回復",
      "週の距離",
      "シューズのこと",
      "次は10月25日のロング18km",
      "10月28日",
      "この週をほかの画面で見る",
    ]);
    expect(screen.getByText("「自信になりました」")).toBeInTheDocument();
    expectNoPictographs(container);
  });

  it("test_two_runs_are_compared_from_the_records", async () => {
    stubFetch({ versions: { "2025-10-13": [pageVersion()] } });
    open("/weekly-notes/2025-10-13");

    const table = await screen.findByRole("table", { name: "2本のランの比較" });
    expect(
      within(table)
        .getAllByRole("row")
        .map((line) => line.textContent),
    ).toEqual([
      "10月19日9月21日",
      "平均ペース6:42/km6:41/km",
      "平均心拍140140",
      "距離20.0km20.0km",
      "気温12℃12℃",
      "風–1.4m/s",
      "その週に先に走った距離20km10km",
    ]);
    expect(within(table).getByRole("link", { name: "9月21日" })).toHaveAttribute(
      "href",
      "/activities/1",
    );
    const figure = screen.getByRole("slider", {
      name: "2本のランの1kmごとのペース",
    });
    fireEvent.keyDown(figure, { key: "Home" });
    expect(figure).toHaveAttribute(
      "aria-valuetext",
      "1kmまで 10月19日 6:45、9月21日 6:30",
    );
  });

  it("test_a_block_without_its_records_keeps_the_coachs_words", async () => {
    stubFetch({
      versions: {
        "2025-10-13": [pageVersion({ runs: {}, quotes: {}, sessions: {} })],
      },
    });
    open("/weekly-notes/2025-10-13");

    expect(
      await screen.findByText("暑さのせいではありません。"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("比べたランの記録が見つかりません。"),
    ).toBeInTheDocument();
    expect(screen.getByText("「自信になりました」")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "次は10月25日" }),
    ).toBeInTheDocument();
  });

  it("test_text_note_is_shown_whole", async () => {
    stubFetch();
    const { container } = open("/weekly-notes/2025-10-13");

    expect(await screen.findByText("書き直した文章です。")).toBeInTheDocument();
    expect(screen.getByText(LONG)).toBeVisible();
    expect(screen.queryByText("続きを読む")).toBeNull();
    expect(screen.getByText("低い心拍で長く走れました。")).toBeInTheDocument();
    expect(screen.getByText("次の週は距離を減らします。")).toBeInTheDocument();
    // The week in numbers above it; the empty week before counts as one.
    await screen.findByText("前の週は0.0km");
    expect(
      [...container.querySelectorAll(".nx-lead")].map((lead) => lead.textContent),
    ).toEqual(["走った距離42.5km前の週は0.0km", "HRVが低かった朝1日10月15日"]);
  });

  it("test_mornings_keep_a_day_without_a_record", async () => {
    stubFetch();
    open("/weekly-notes/2025-10-13");

    const figure = await screen.findByRole("slider", {
      name: "7日間の朝の回復",
    });
    expect(figure).toHaveAttribute("aria-valuemax", "6");
    fireEvent.keyDown(figure, { key: "Home" });
    expect(figure).toHaveAttribute(
      "aria-valuetext",
      "10月13日 月曜 HRV 60ms、いつもは50–70、安静時心拍 47",
    );
    fireEvent.keyDown(figure, { key: "ArrowRight" });
    expect(figure).toHaveAttribute(
      "aria-valuetext",
      "10月14日 火曜 HRV 記録なし、安静時心拍 記録なし",
    );
    // What was run that day stands over its morning.
    await screen.findByText("20.0");
    fireEvent.keyDown(figure, { key: "End" });
    expect(figure).toHaveAttribute(
      "aria-valuetext",
      "10月19日 日曜 HRV 記録なし、安静時心拍 記録なし、このあと20.0km",
    );
    // Only the 45 is red: 49.6 prints as the band's own lowest.
    expect(
      [...figure.querySelectorAll("text.nx-t-out")].map((t) => t.textContent),
    ).toEqual(["45"]);
  });

  it("test_mornings_keep_the_runs_row_open", async () => {
    stubFetch();
    const answer = fetch;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.startsWith("/api/activities")) await held;
        return answer(url);
      }),
    );
    open("/weekly-notes/2025-10-13");

    // The distance row would push the page down if it came in later.
    const figure = await screen.findByRole("slider", {
      name: "7日間の朝の回復",
    });
    const height = figure.querySelector("svg")?.getAttribute("height");
    expect(height).toBeTruthy();
    expect(within(figure).getByText("走った距離 km")).toBeInTheDocument();
    expect(screen.queryByText("20.0")).toBeNull();
    release();
    await screen.findByText("20.0");
    expect(figure.querySelector("svg")?.getAttribute("height")).toBe(height);
  });

  it("test_mornings_are_drawn_when_the_runs_fail", async () => {
    stubFetch({ fail: "/api/activities" });
    open("/weekly-notes/2025-10-13");

    await screen.findByRole("slider", { name: "7日間の朝の回復" });
    await waitFor(() =>
      expect(screen.queryByText("走った距離 km")).toBeNull(),
    );
  });

  it("test_distance_ends_at_the_week", async () => {
    stubFetch();
    open("/weekly-notes/2025-10-13");

    const figure = await screen.findByRole("slider", { name: "週の距離" });
    // The week and the eight before it, however far back the runs go.
    expect(figure).toHaveAttribute("aria-valuemax", "8");
    expect(figure).toHaveAttribute(
      "aria-valuetext",
      "10月13日からの週 42.5km",
    );
  });

  it("opens the latest week when none is named", async () => {
    stubFetch();
    open("/weekly-notes");
    expect(await screen.findByText("最新の週の文章です。")).toBeInTheDocument();
  });

  it("test_week_links_skip_a_week_without_a_note", async () => {
    stubFetch();
    open("/weekly-notes/2025-10-13");

    const nav = await screen.findByRole("navigation", { name: "週の移動" });
    expect(within(nav).getByRole("link", { name: "次の週" })).toHaveAttribute(
      "href",
      "/weekly-notes/2025-10-20",
    );
    fireEvent.click(within(nav).getByRole("link", { name: "前の週" }));
    expect(await screen.findByText("9月の週の文章です。")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "前の週" })).toBeNull();

    fireEvent.change(screen.getByRole("combobox", { name: "ほかの週を選ぶ" }), {
      target: { value: "2025-10-20" },
    });
    expect(await screen.findByText("最新の週の文章です。")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "次の週" })).toBeNull();
  });

  it("test_version_picker_only_with_versions", async () => {
    stubFetch();
    open("/weekly-notes/2025-10-13");

    fireEvent.change(await screen.findByLabelText(/書いた日時/), {
      target: { value: "1" },
    });
    expect(screen.getByText("最初の文章です。")).toBeInTheDocument();
    expect(screen.getByText(/前に書いたもの/)).toBeInTheDocument();

    // The older version does not follow to the next week.
    fireEvent.click(screen.getByRole("link", { name: "次の週" }));
    expect(await screen.findByText("最新の週の文章です。")).toBeInTheDocument();
    expect(screen.queryByLabelText(/書いた日時|前に書いたもの/)).toBeNull();
  });

  it("test_an_earlier_text_version_opens_beside_a_page", async () => {
    stubFetch({
      versions: {
        "2025-10-13": [pageVersion(), ...VERSIONS["2025-10-13"]],
      },
    });
    open("/weekly-notes/2025-10-13");

    fireEvent.change(await screen.findByLabelText(/書いた日時/), {
      target: { value: "2" },
    });
    expect(screen.getByText("最初の文章です。")).toBeInTheDocument();
    expect(screen.queryByText("歩かずに走りきった週")).toBeNull();
  });

  it.each(["/api/trends/mornings", "/api/trends/volume", "/api/activities"])(
    "test_text_stays_when_a_figure_fails %s",
    async (fail) => {
      stubFetch({ fail });
      open("/weekly-notes/2025-10-13");

      expect(
        await screen.findByText("書き直した文章です。"),
      ).toBeInTheDocument();
      expect(
        await screen.findByRole("slider", {
          name: fail === "/api/trends/mornings" ? "週の距離" : "7日間の朝の回復",
        }),
      ).toBeInTheDocument();
    },
  );

  it("says so when the week has no note, and when there is none at all", async () => {
    stubFetch();
    const { unmount } = open("/weekly-notes/2025-10-06");
    expect(
      await screen.findByText(/この週の解説はありません/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "最新の週の解説" }),
    ).toHaveAttribute("href", "/weekly-notes");
    unmount();

    stubFetch({ weeks: [] });
    open("/weekly-notes");
    expect(
      await screen.findByText("週の解説はまだありません。"),
    ).toBeInTheDocument();
  });
});
