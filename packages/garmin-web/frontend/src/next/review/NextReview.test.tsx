import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { row, run, week } from "../../test/planBuilders";
import {
  expectNoPictographs,
  fireEvent,
  render,
  screen,
  within,
} from "../../test/utils";
import NextReview from "./NextReview";

/** A finished week, Monday first. Every number here is made up. */
const MONDAY = "2026-04-13";
const TODAY = "2026-04-20";

const WEEK = week(MONDAY, {
  "2026-04-13": {
    prescriptions: [
      row({
        prescription_id: 1,
        status: "done",
        rationale: "脚をほぐす",
        rating: "\u{1F7E1}",
      }),
    ],
    activities: [run({ activity_id: 11, avg_heart_rate: 151 })],
  },
  "2026-04-15": {
    prescriptions: [
      row({ prescription_id: 2, status: "skipped", rationale: "無理はしない" }),
    ],
  },
  "2026-04-19": {
    prescriptions: [
      row({
        prescription_id: 3,
        session_type: "long",
        target_km: 18,
        status: "done",
      }),
    ],
    activities: [
      run({ activity_id: 12, total_distance_km: 18.3, avg_heart_rate: 140 }),
    ],
  },
});

const REVIEW = {
  review_id: 2,
  week_start_date: MONDAY,
  created_at: "2026-04-14T08:30:00",
  review_date: "2026-04-14",
  review_data: {
    overall: "**日曜のロング**を軸にした週です。",
    revision_note: "水曜を短くした",
    verdict: [],
    recommendations: ["一つめ", "二つめ", "三つめ", "四つめ", "五つめ"],
    actuals_week_start: "2026-04-06",
    this_week: {
      volume_km: 33.33,
      run_count: 3,
      intensity_distribution: { aerobic_base: 0.8 },
      highlights: ["坂を入れた"],
    },
    weight_tracking: {
      recent_median_kg: 61.2,
      energy: { mean_balance_kcal: -120, paired_days: 6 },
    },
    recovery: { load_recovery_verdict: "回復は追いついています。", rhr: 50 },
    goal_alignment: "秋のレースに合っています。",
    periodization: { a_race: "みなとマラソン", weeks_to_a_race: 20 },
    garmin_conflicts: [
      { date: "2026-04-17", garmin_title: "スプリント", reason: "計画にない" },
    ],
    continuity_note: "前回の宿題は済みました。",
  },
};

const EARLIER = {
  ...REVIEW,
  review_id: 1,
  created_at: "2026-04-12T20:00:00",
  review_data: {
    overall: "はじめの案です。",
    verdict: [
      { date: MONDAY, session: "ジョグ 10km", rating: "", comment: "長めに" },
    ],
  },
};

function show({
  versions = [REVIEW] as object[],
  weeks = [WEEK] as object[],
  runs = [] as object[],
  planStatus = 200,
  reviewStatus = 200,
  at = MONDAY,
} = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      const [body, status] = url.includes("/api/plan/month")
        ? [
            {
              month: "2026-04",
              weeks,
              blocks: [
                {
                  phase: "build",
                  start_date: "2026-04-06",
                  end_date: "2026-05-03",
                },
              ],
            },
            planStatus,
          ]
        : url.includes("/versions")
          ? [versions, reviewStatus]
          : [runs, 200];
      return Promise.resolve(new Response(JSON.stringify(body), { status }));
    }),
  );
  return render(
    <MemoryRouter initialEntries={[`/next/weekly-reviews/${at}`]}>
      <Routes>
        <Route
          path="/next/weekly-reviews/:weekStart"
          element={<NextReview todayIso={TODAY} />}
        />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("NextReview", () => {
  it("test_review_shows_seven_days", async () => {
    const { container } = show();
    const table = within(await screen.findByRole("table", { name: "7日間" }));
    expect(
      table.getAllByRole("rowheader").map((cell) => cell.textContent),
    ).toEqual(["13 月", "14 火", "15 水", "16 木", "17 金", "18 土", "19 日"]);

    const monday = within(
      table.getByRole("rowheader", { name: "13 月" }).closest("tbody")!,
    );
    expect(monday.getByRole("link", { name: "イージー" })).toHaveAttribute(
      "href",
      expect.stringMatching(/\/activities\/11$/),
    );
    expect(monday.getByText("平均151")).toHaveClass("nx-out");
    expect(monday.getByText(/予定は8km、心拍145まで/)).toBeInTheDocument();
    // The coach's comment stays once the day was run; the mark does not.
    expect(monday.getByText("脚をほぐす。")).toBeInTheDocument();
    expect(monday.queryByText("注意")).toBeNull();

    expect(
      screen.getByText("予定した3本のランのうち、2本を走りました。"),
    ).toBeInTheDocument();
    expect(screen.getByText("26.5")).toBeInTheDocument();
    expectNoPictographs(container);
  });

  it("reads a pressed day in place", async () => {
    show();
    const figure = await screen.findByRole("slider");
    fireEvent.keyDown(figure, { key: "Home" });
    expect(screen.getByText("4月13日 月曜")).toBeInTheDocument();
    expect(figure).toHaveAttribute(
      "aria-valuetext",
      expect.stringContaining("イージー 8.2km、平均心拍151"),
    );
    fireEvent.keyDown(figure, { key: "ArrowRight" });
    expect(figure).toHaveAttribute("aria-valuetext", "4月14日 火曜 予定なし");
  });

  it("keeps the coach's words, the advice and every part of the material", async () => {
    show();
    expect(
      await screen.findByText("日曜のロングを軸にした週です。"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /コーチの見立て.4月14日/ }),
    ).toBeInTheDocument();
    expect(screen.getByText("残りの2件").closest("details")).toHaveTextContent(
      "五つめ",
    );
    const material = screen
      .getByRole("heading", { name: "レビューの材料" })
      .closest("section")!;
    for (const text of [
      "33.3",
      "有酸素ベース 80%",
      "坂を入れた",
      "61.2",
      "6日分の平均",
      "回復は追いついています。",
      "秋のレースに合っています。",
      "みなとマラソンまで20週",
      "スプリント",
      "計画にない",
      "前回の宿題は済みました。",
    ]) {
      expect(material).toHaveTextContent(text);
    }
  });

  it("test_review_version_picker", async () => {
    show({ versions: [REVIEW, EARLIER] });
    const picker = await screen.findByRole("combobox", { name: /書いた日時/ });
    fireEvent.change(picker, { target: { value: "1" } });

    expect(screen.getByText("はじめの案です。")).toBeInTheDocument();
    expect(screen.getByLabelText(/前に書いたもの/)).toBeInTheDocument();
    expect(screen.getByText("ランは2本でした。")).toBeInTheDocument();
    // That version's own plan, with the run beside it and nothing in red.
    const table = screen.getByRole("table", { name: "7日間" });
    expect(table).toHaveTextContent("ジョグ 10km");
    expect(table).toHaveTextContent("長めに。");
    expect(
      within(table).getAllByRole("link", { name: "走ったラン" }),
    ).toHaveLength(2);
    expect(table.querySelector(".nx-out")).toBeNull();

    // The pressed day keeps to the runs too.
    const figure = screen.getByRole("slider");
    fireEvent.keyDown(figure, { key: "Home" });
    expect(figure).toHaveAttribute(
      "aria-valuetext",
      "4月13日 月曜 ラン 8.2km、平均心拍151、6:19/km",
    );

    fireEvent.click(screen.getByRole("button", { name: "最新の版に戻る" }));
    expect(screen.queryByText("はじめの案です。")).toBeNull();
  });

  it("shows only the runs for an earlier version without a plan", async () => {
    const bare = { ...EARLIER, review_data: { overall: "文だけの版です。" } };
    show({ versions: [REVIEW, bare] });
    fireEvent.change(await screen.findByRole("combobox"), {
      target: { value: "1" },
    });
    expect(screen.getByText(/この版には予定が残っていない/)).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "7日間" });
    expect(table).toHaveTextContent("走ったラン");
    expect(table).not.toHaveTextContent("イージー");
    expect(table.querySelector(".nx-out")).toBeNull();
  });

  it("says what the race of the week came to", async () => {
    const race = (id: number, date: string, name: string, seconds: number) => ({
      activity_id: id,
      activity_date: date,
      race_name: name,
      total_distance_km: 10.02,
      total_time_seconds: seconds,
      official_net_seconds: seconds,
      official_status: "final",
    });
    show({
      runs: [
        race(12, "2026-04-19", "みなと10K", 2900),
        race(5, "2025-04-20", "川べり10K", 3030),
      ],
    });
    const link = await screen.findByRole("link", { name: "みなと10K" });
    expect(link).toHaveAttribute("href", "/next/activities/12");
    expect(link.closest("p")).toHaveTextContent(
      "みなと10Kは48:20でした。記録にある同じ距離の中でいちばん速く、" +
        "前回のレース（2025年4月20日）より2分10秒速いです。",
    );
  });

  it("shows the days of a week nobody reviewed", async () => {
    show({ versions: [] });
    expect(
      await screen.findByText(/この週のレビューはまだありません/),
    ).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "7日間" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("stands on either half when the other fails", async () => {
    const { unmount } = show({ planStatus: 500, versions: [EARLIER] });
    expect(
      await screen.findByText(/予定と記録を読み込めませんでした/),
    ).toBeInTheDocument();
    expect(screen.getByText("はじめの案です。")).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "7日間" })).toHaveTextContent(
      "ジョグ 10km",
    );
    unmount();

    show({ reviewStatus: 500 });
    expect(
      await screen.findByText(/レビューを読み込めませんでした/),
    ).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "7日間" })).toBeInTheDocument();
  });

  it("does not break on an address that is no date", () => {
    show({ at: "latest" });
    expect(screen.getByText(/この日付の週は開けません/)).toBeInTheDocument();
  });
});
