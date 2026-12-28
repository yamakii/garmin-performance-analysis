import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { presetToRange } from "../../pages/ActivityList";
import { fireEvent, render, screen, waitFor, within } from "../../test/utils";
import type { ActivitySummary } from "../../types";
import NextRuns from "./NextRuns";
import { periodStart, type Period } from "./runs";

/** 2030-06-10, a Monday. */
const NOW = new Date(2030, 5, 10, 12);

function run(over: Partial<ActivitySummary>): ActivitySummary {
  return {
    activity_id: 1,
    activity_date: "2030-06-09",
    activity_name: "Example City Running",
    location_name: "Example City",
    total_distance_km: 10,
    total_time_seconds: 3600,
    avg_pace_seconds_per_km: 360,
    avg_heart_rate: 140,
    plan_label: null,
    flag_labels: [],
    story_lead: null,
    session_type: "easy",
    purpose: null,
    race_name: null,
    ...over,
  } as ActivitySummary;
}

const RUNS = [
  run({ activity_id: 5, activity_date: "2030-06-09", session_type: "long", total_distance_km: 20 }),
  run({ activity_id: 4, activity_date: "2030-06-02", activity_name: "Example City - 朝ラン" }),
  run({ activity_id: 3, activity_date: "2030-05-20", session_type: "threshold", purpose: "intervals", location_name: "Sample Town", activity_name: "Sample Town Running" }),
  run({
    activity_id: 2,
    activity_date: "2030-05-12",
    session_type: "race",
    purpose: "race",
    race_name: "見本ハーフ（春）",
    total_distance_km: 21.1,
    official_net_seconds: 7200,
    official_status: "final",
  }),
];

function stub(runs: ActivitySummary[], status = 200) {
  const fetchMock = vi
    .fn()
    .mockImplementation(
      () => Promise.resolve(new Response(JSON.stringify(runs), { status })),
    );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function Address() {
  return <output data-testid="address">{useLocation().search}</output>;
}

function open(search = "") {
  return render(
    <MemoryRouter initialEntries={[`/next/activities${search}`]}>
      <NextRuns now={NOW} />
      <Address />
    </MemoryRouter>,
  );
}

const address = () =>
  new URLSearchParams(screen.getByTestId("address").textContent ?? "");
const rows = () =>
  screen
    .queryAllByRole("link")
    .map((link) => link.getAttribute("aria-label") ?? "");
const press = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));

describe("NextRuns", () => {
  it("test_runs_are_grouped_by_month", async () => {
    stub(RUNS);
    open();
    const june = (await screen.findByRole("heading", { name: "6月" }))
      .closest("section") as HTMLElement;
    const may = screen
      .getByRole("heading", { name: "5月" })
      .closest("section") as HTMLElement;
    expect(within(june).getAllByRole("link")).toHaveLength(2);
    expect(june).toHaveTextContent(/ここまで\s2本30.0km/);
    expect(may).toHaveTextContent("2本31.1km");
    expect(may).not.toHaveTextContent("ここまで");
    // Kind and place; the name someone gave, not the one Garmin made up.
    expect(rows()).toEqual([
      "6月9日 日曜 ロング Example City 20.0km 1kmあたり6:00 心拍140",
      "6月2日 日曜 イージー Example City　朝ラン 10.0km 1kmあたり6:00 心拍140",
      "5月20日 月曜 インターバル Sample Town 10.0km 1kmあたり6:00 心拍140",
      "5月12日 日曜 見本ハーフ（春） レース 2:00:00 Example City 21.1km 1kmあたり6:00 心拍140",
    ]);
    expect(within(june).getAllByRole("link")[0]).toHaveAttribute(
      "href",
      "/next/activities/5",
    );
  });

  it("test_filters_live_in_the_url", async () => {
    const fetchMock = stub(RUNS);
    open();
    await screen.findByRole("heading", { name: "6月" });
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "/api/activities?from=2030-04-01",
    );

    press(/^ロング/);
    expect(address().get("kind")).toBe("long");
    expect(rows()).toHaveLength(1);

    press(/^すべて/);
    expect(address().get("kind")).toBeNull();

    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "見本" },
    });
    expect(address().get("q")).toBe("見本");
    expect(rows()).toHaveLength(1);

    press("全期間");
    expect(address().get("range")).toBe("all");
    await waitFor(() =>
      expect(String(fetchMock.mock.calls.at(-1)?.[0])).toBe("/api/activities"),
    );
  });

  it("test_search_lists_a_place_in_both_spellings", async () => {
    stub([
      run({ activity_id: 3, location_name: "戸田市", activity_name: "戸田市 ラン" }),
      run({ activity_id: 2, location_name: "Toda City", activity_name: "Toda City Running" }),
      run({ activity_id: 1 }),
    ]);
    open("?q=戸田");
    await waitFor(() => expect(rows()).toHaveLength(2));
  });

  it("test_address_restores_the_filters", async () => {
    stub(RUNS);
    open("?range=1y&kind=race&q=見本");
    await waitFor(() => expect(rows()).toHaveLength(1));
    const pressed = screen
      .getAllByRole("button", { pressed: true })
      .map((button) => button.textContent);
    expect(pressed).toEqual(["1年", "レース1"]);
    expect(screen.getByRole("searchbox")).toHaveValue("見本");
  });

  it("test_empty_result_says_what_to_change", async () => {
    stub(RUNS);
    open("?kind=long&q=Sample");
    expect(
      await screen.findByText("この3ヶ月に「Sample」のロングはありません。"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "全期間から探す" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "種類をすべてにする（1本）" }),
    ).toBeInTheDocument();
    press("「Sample」を消す（1本）");
    expect(address().toString()).toBe("kind=long");
    expect(rows()).toHaveLength(1);
  });

  it("test_no_runs_at_all", async () => {
    stub([]);
    open("?range=all");
    expect(
      await screen.findByText("ランの記録はまだありません。"),
    ).toBeInTheDocument();
  });

  it("test_four_weeks_are_one_block", async () => {
    stub(RUNS);
    const { container } = open("?range=4w");
    await waitFor(() => expect(rows()).toHaveLength(4));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "5/14–6/10",
    );
    expect(container.querySelectorAll("section")).toHaveLength(1);
    expect(screen.queryByRole("heading", { name: "6月" })).toBeNull();
  });

  it("test_months_of_a_year_open_in_place_and_stay_open", async () => {
    stub(RUNS);
    open("?range=1y");
    const may = await screen.findByRole("heading", { name: "5月" });
    // The latest month stands open, the others state their total.
    expect(rows()).toHaveLength(2);
    fireEvent.click(may);
    expect(rows()).toHaveLength(4);
    expect(address().get("open")).toBe("2030-06,2030-05");
    // A filter leaves few enough to show them all.
    press(/^レース/);
    expect(rows()).toHaveLength(1);
  });

  it("test_all_years_state_their_totals", async () => {
    stub([...RUNS, run({ activity_id: 1, activity_date: "2028-03-05", total_distance_km: 42 })]);
    open("?range=all");
    await screen.findByRole("heading", { level: 2, name: "2030年" });
    const old = screen
      .getByRole("heading", { level: 2, name: "2028年" })
      .closest("section") as HTMLElement;
    expect(old).toHaveTextContent("2028年1本42.0km3月1本42.0km");
    expect(
      screen.getByText("いちばん長いのは2028年3月5日の42.0km"),
    ).toBeInTheDocument();
  });

  it("test_same_day_keeps_the_later_run_first", async () => {
    stub([
      run({ activity_id: 8, total_distance_km: 3 }),
      run({ activity_id: 7, total_distance_km: 5 }),
    ]);
    open();
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(rows()[0]).toContain("3.0km");
    // One bar for the day, read with both runs.
    expect(screen.getByRole("slider")).toHaveAttribute(
      "aria-valuetext",
      "6月9日 日曜 イージーとイージー 8.0km",
    );
  });

  it("test_figure_reads_the_pressed_day", async () => {
    stub(RUNS);
    open();
    const figure = await screen.findByRole("slider", { name: "走った距離" });
    fireEvent.keyDown(figure, { key: "Home" });
    expect(screen.getByText("5月12日 日曜")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "見本ハーフ" })).toHaveAttribute(
      "href",
      "/next/activities/2",
    );
    expect(figure).toHaveAttribute(
      "aria-valuetext",
      "5月12日 日曜 見本ハーフ 21.1km 2:00:00　6:00/km",
    );
  });

  it("test_a_mouse_press_stays_until_the_next", async () => {
    stub(RUNS);
    open();
    const figure = await screen.findByRole("slider", { name: "走った距離" });
    const links = () => screen.getAllByRole("link").length;
    fireEvent.pointerMove(figure, { pointerType: "mouse", clientX: 1 });
    expect(links()).toBe(5);
    fireEvent.pointerLeave(figure, { pointerType: "mouse" });
    expect(links()).toBe(4);
    fireEvent.pointerDown(figure, { pointerType: "mouse", clientX: 1 });
    fireEvent.pointerMove(figure, { pointerType: "mouse", clientX: 340 });
    fireEvent.pointerLeave(figure, { pointerType: "mouse" });
    expect(screen.getByText("5月12日 日曜")).toBeInTheDocument();
    // Let go, it reads by hovering again.
    press("最新に戻す");
    fireEvent.pointerMove(figure, { pointerType: "mouse", clientX: 1 });
    fireEvent.pointerLeave(figure, { pointerType: "mouse" });
    expect(screen.queryByText("5月12日 日曜")).toBeNull();
  });

  it("test_a_search_drops_the_pick", async () => {
    stub(RUNS);
    open();
    const figure = await screen.findByRole("slider", { name: "走った距離" });
    fireEvent.keyDown(figure, { key: "Home" });
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "朝ラン" },
    });
    expect(rows()).toHaveLength(1);
    expect(screen.queryByText("6月2日 日曜")).toBeNull();
    expect(screen.getByText("押すとその日のランが出ます")).toBeInTheDocument();
  });

  it("test_run_without_readings_is_still_listed", async () => {
    stub([
      run({
        total_distance_km: null,
        avg_pace_seconds_per_km: null,
        avg_heart_rate: null,
        location_name: null,
        activity_name: null,
        session_type: null,
      }),
    ]);
    open();
    await waitFor(() => expect(rows()).toEqual(["6月9日 日曜 ラン"]));
  });

  it("test_weeks_are_told_apart", async () => {
    // Monday the 10th, Sunday the 9th and Monday the 3rd.
    stub(
      ["2030-06-10", "2030-06-09", "2030-06-03"].map((day, index) =>
        run({ activity_id: 9 - index, activity_date: day }),
      ),
    );
    const { container } = open();
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(
      [...container.querySelectorAll("li")].map((row) => row.className),
    ).toEqual(["nx-run-week", "", ""]);
  });

  it("test_failed_load_can_be_retried", async () => {
    const fetchMock = stub([], 500);
    open();
    const before = await screen
      .findByRole("alert")
      .then(() => fetchMock.mock.calls.length);
    press("もう一度読み込む");
    await waitFor(() =>
      expect(fetchMock.mock.calls.length).toBeGreaterThan(before),
    );
  });

  it("test_periods_match_the_current_page", () => {
    for (const day of [NOW, new Date(2030, 0, 31), new Date(2032, 1, 29)]) {
      for (const period of ["4w", "3m", "1y", "all"] as Period[]) {
        expect(periodStart(period, day)).toBe(
          presetToRange(period, day).from ?? null,
        );
      }
    }
  });
});
