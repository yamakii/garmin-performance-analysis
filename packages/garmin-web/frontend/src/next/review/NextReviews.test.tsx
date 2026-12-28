import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  expectNoPictographs,
  render,
  screen,
  within,
} from "../../test/utils";
import { addDays } from "../dates";
import NextReviews from "./NextReviews";

/** Every number here is made up. */
const MONDAY = "2026-04-13";

function review(start: string, overall: string | null, marks: string[] = []) {
  return {
    review_id: 1,
    week_start_date: start,
    week_end_date: addDays(start, 6),
    review_data: { overall, verdict: marks.map((rating) => ({ rating })) },
  };
}

const RUNS = [
  { activity_id: 1, activity_date: "2026-04-19", total_distance_km: 16.2 },
  { activity_id: 2, activity_date: "2026-04-14", total_distance_km: 6.1 },
  {
    activity_id: 3,
    activity_date: "2026-04-12",
    total_distance_km: 10,
    race_name: "川べり10K",
    total_time_seconds: 3030,
  },
];

function show(reviews: object[], { runsStatus = 200, runs = RUNS } = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation((input: RequestInfo | URL) =>
      Promise.resolve(
        String(input).includes("/api/weekly-reviews")
          ? new Response(JSON.stringify(reviews))
          : new Response(JSON.stringify(runs), { status: runsStatus }),
      ),
    ),
  );
  return render(
    <MemoryRouter>
      <NextReviews todayIso="2026-04-20" />
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("NextReviews", () => {
  it("test_review_list_latest_version_per_week", async () => {
    // The API gives the latest version of each week; each is one row here.
    const { container } = show([
      review(MONDAY, "距離を戻す週です。続きの文。", ["\u2705", "\u{1F7E1}"]),
      review("2026-04-06", "レースの週です。"),
    ]);
    const rows = await screen.findAllByRole("listitem");
    expect(rows).toHaveLength(2);
    const [latest, before] = rows;
    expect(within(latest).getByRole("link")).toHaveAttribute(
      "href",
      "/next/weekly-reviews/2026-04-13",
    );
    expect(latest).toHaveTextContent("4月13日〜19日");
    expect(latest).toHaveTextContent("22.3km");
    expect(latest).toHaveTextContent("2本、いちばん長いラン16.2km");
    // Marks on a plan already run would read as a grade of the week.
    expect(latest).not.toHaveTextContent("注意");
    expect(latest).not.toHaveTextContent("途中");
    expect(latest).toHaveTextContent("距離を戻す週です。");
    expect(latest).not.toHaveTextContent("続きの文");
    expect(before).toHaveTextContent("川べり10K 50:30（時計）");
    expectNoPictographs(container);
  });

  it("tells the week that is still open from the finished ones", async () => {
    show([review("2026-04-20", "週。", ["\u2705", "\u{1F7E1}"])]);
    const row = await screen.findByRole("listitem");
    expect(row).toHaveTextContent("途中");
    expect(row).toHaveTextContent("注意して走る日が1日");
  });

  it.each([
    ["not run yet", RUNS, "2日"],
    [
      "already run",
      [
        { activity_id: 9, activity_date: "2026-04-20", total_distance_km: 5 },
        ...RUNS,
      ],
      "1日",
    ],
  ])("counts the days for care still ahead, today %s", async (_, runs, days) => {
    const dates = ["2026-04-19", "2026-04-20", "2026-04-22"];
    const open = {
      ...review("2026-04-20", "週。"),
      review_data: {
        overall: "週。",
        verdict: dates.map((date) => ({ date, rating: "\u{1F7E1}" })),
      },
    };
    show([open], { runs });
    expect(await screen.findByRole("listitem")).toHaveTextContent(
      `注意して走る日が${days}`,
    );
  });

  it("folds the weeks beyond a season", async () => {
    show(
      Array.from({ length: 14 }, (_, index) =>
        review(addDays(MONDAY, -7 * index), "週。"),
      ),
    );
    const fold = (await screen.findByText("それより前の週")).closest("details")!;
    expect(within(fold).getByText("2週")).toBeInTheDocument();
    expect(fold.querySelectorAll("li")).toHaveLength(2);
  });

  it("says how to make the first one", async () => {
    show([]);
    expect(await screen.findByText("/weekly-review")).toBeInTheDocument();
  });

  it("keeps the text when the runs fail or a review has none", async () => {
    show([review(MONDAY, null)], { runsStatus: 500 });
    expect(
      await screen.findByText(/ランを読み込めませんでした/),
    ).toBeInTheDocument();
    expect(await screen.findByRole("listitem")).toHaveTextContent(
      "まとめの文は残っていません。",
    );
    expect(screen.queryByText(/km/)).toBeNull();
  });
});
