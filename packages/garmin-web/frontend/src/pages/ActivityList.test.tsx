import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "../test/utils";
import type { ActivitySummary } from "../types";
import ActivityList, { presetToRange } from "./ActivityList";

const FIXTURE_ACTIVITIES = [
  {
    activity_id: 9000000001,
    activity_date: "2025-10-09",
    activity_name: "Morning Run",
    total_distance_km: 5.66,
    total_time_seconds: 2186,
    avg_pace_seconds_per_km: 386.0,
    avg_heart_rate: 144,
    plan_label: "処方どおり",
    flag_labels: [],
    story_lead: "有酸素ベースとして安定しました。",
    location_name: null,
    session_type: null,
    purpose: null,
    race_name: null,
  },
  {
    activity_id: 9000000002,
    activity_date: "2025-10-07",
    activity_name: "Easy Run",
    total_distance_km: 8.01,
    total_time_seconds: 2900,
    avg_pace_seconds_per_km: 362.0,
    avg_heart_rate: 138,
    plan_label: null,
    flag_labels: [],
    story_lead: null,
    location_name: null,
    session_type: null,
    purpose: null,
    race_name: null,
  },
];

/** 10 rows whose names exercise the text filter: 2 contain 閾値走, 1 contains ロング. */
const NAMED_ACTIVITIES = [
  "イージーラン",
  "閾値走 6km",
  "ロング走 18km",
  "リカバリージョグ",
  "朝の閾値走",
  "ペース走 10km",
  "イージーラン",
  "ビルドアップ走",
  "インターバル 400m",
  "ジョグ",
].map((activity_name, index) => ({
  activity_id: 9100000000 + index,
  activity_date: `2026-06-${String(index + 1).padStart(2, "0")}`,
  activity_name,
  total_distance_km: 10.0,
  total_time_seconds: 3600,
  avg_pace_seconds_per_km: 360.0,
  avg_heart_rate: 140,
  plan_label: null,
  flag_labels: [],
  story_lead: null,
  location_name: null,
  session_type: null,
  purpose: null,
  race_name: null,
}));

/** What the server says each run was: a long run, reps, a race and an easy day. */
const KIND_ACTIVITIES = [
  {
    activity_name: "Example City - [MCP] ロング 99km（途中",
    session_type: "long",
    purpose: null,
    race_name: null,
  },
  {
    activity_name: "Example City - [MCP] 閾値 9本",
    session_type: "threshold",
    purpose: "intervals",
    race_name: null,
  },
  {
    activity_name: "Example City Running",
    session_type: "race",
    purpose: "race",
    race_name: "見本ハーフ",
  },
  {
    activity_name: "Example City - [MCP] イージー 99分（途中",
    session_type: "easy",
    purpose: null,
    race_name: null,
  },
].map((run, index) => ({
  ...NAMED_ACTIVITIES[index],
  ...run,
  location_name: "Example City",
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(activities: ActivitySummary[]) {
  const fetchMock = vi.fn().mockImplementation(
    () =>
      new Response(JSON.stringify(activities), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** Exposes the current query string so URL sync is assertable. */
function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location-search">{location.search}</span>;
}

function renderList(initialEntry = "/activities") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ActivityList />
      <LocationProbe />
    </MemoryRouter>,
  );
}

function currentSearch(): URLSearchParams {
  return new URLSearchParams(
    screen.getByTestId("location-search").textContent ?? "",
  );
}

function searchBox(): HTMLInputElement {
  return screen.getByLabelText("名前や場所で検索") as HTMLInputElement;
}

function lastFetchUrl(fetchMock: ReturnType<typeof vi.fn>): string {
  return String(fetchMock.mock.calls[fetchMock.mock.calls.length - 1][0]);
}

describe("ActivityList", () => {
  it("ActivityList shows the ラン一覧 heading", async () => {
    stubFetch(FIXTURE_ACTIVITIES);

    render(
      <MemoryRouter>
        <ActivityList />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "ラン一覧",
      }),
    ).toBeInTheDocument();
  });

  it("renders rows from API", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(FIXTURE_ACTIVITIES), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    render(
      <MemoryRouter>
        <ActivityList />
      </MemoryRouter>,
    );

    // Wait for the data rows to appear
    expect(await screen.findByText("10/09 THU")).toBeInTheDocument();
    expect(screen.getByText("10/07 TUE")).toBeInTheDocument();

    // 2 activity row cards in the single 2025-10 month group
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);

    // Month grouping heading now carries the month plus its run-count /
    // total-distance summary (Issue #214), so match on the month prefix.
    expect(
      screen.getByRole("heading", { level: 2, name: /2025-10/ }),
    ).toBeInTheDocument();
    // Month summary: 2 runs totalling 5.66 + 8.01 = 13.7 km
    expect(screen.getByText(/2本 · 合計 13\.7 km/)).toBeInTheDocument();

    // Distance and pace values are now rendered split from their units
    // (Issue #649): the numeric value and the unit live in separate elements.
    expect(screen.getByText("5.66")).toBeInTheDocument();
    expect(screen.getByText("6:26")).toBeInTheDocument();
    expect(screen.getByText("8.01")).toBeInTheDocument();
    expect(screen.getByText("6:02")).toBeInTheDocument();
  });

  it("renders distance with km unit suffix", async () => {
    stubFetch(FIXTURE_ACTIVITIES);

    render(
      <MemoryRouter>
        <ActivityList />
      </MemoryRouter>,
    );

    await screen.findByText("10/09 THU");

    // The numeric distance value and the "km" unit are distinct elements.
    const value = screen.getByText("5.66");
    const unit = screen.getAllByText("km")[0];
    expect(value).toBeInTheDocument();
    expect(unit).toBeInTheDocument();
    expect(value).not.toBe(unit);
    expect(value.textContent).toBe("5.66");
  });

  it("renders pace with /km unit suffix", async () => {
    stubFetch(FIXTURE_ACTIVITIES);

    render(
      <MemoryRouter>
        <ActivityList />
      </MemoryRouter>,
    );

    await screen.findByText("10/09 THU");

    // Pace value (without unit) and the "/km" unit are distinct elements.
    const value = screen.getByText("6:26");
    const unit = screen.getAllByText("/km")[0];
    expect(value).toBeInTheDocument();
    expect(unit).toBeInTheDocument();
    expect(value).not.toBe(unit);
  });

  it("renders heart rate with bpm unit suffix", async () => {
    stubFetch(FIXTURE_ACTIVITIES);

    render(
      <MemoryRouter>
        <ActivityList />
      </MemoryRouter>,
    );

    await screen.findByText("10/09 THU");

    // Heart-rate value and the "bpm" unit are distinct elements; one per row.
    const value = screen.getByText("144");
    const units = screen.getAllByText("bpm");
    expect(value).toBeInTheDocument();
    expect(units).toHaveLength(2);
    expect(value).not.toBe(units[0]);
  });

  it("metrics are visually separated (distinct elements)", async () => {
    stubFetch(FIXTURE_ACTIVITIES);

    render(
      <MemoryRouter>
        <ActivityList />
      </MemoryRouter>,
    );

    await screen.findByText("10/09 THU");

    // Distance, pace and heart-rate for a row are individually addressable
    // DOM nodes (not a single merged text run), enabling visual separation.
    const distance = screen.getByText("5.66");
    const pace = screen.getByText("6:26");
    const heartRate = screen.getByText("144");
    expect(distance).not.toBe(pace);
    expect(pace).not.toBe(heartRate);
    expect(distance).not.toBe(heartRate);
  });

  it("renders each row as an anchor with correct href", async () => {
    stubFetch(FIXTURE_ACTIVITIES);

    render(
      <MemoryRouter>
        <ActivityList />
      </MemoryRouter>,
    );

    await screen.findByText("10/09 THU");

    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute("href", "/activities/9000000001");
    expect(links[1]).toHaveAttribute("href", "/activities/9000000002");
  });

  it("row link is keyboard focusable", async () => {
    stubFetch(FIXTURE_ACTIVITIES);

    render(
      <MemoryRouter>
        <ActivityList />
      </MemoryRouter>,
    );

    await screen.findByText("10/09 THU");

    // Anchors with href are natively focusable; getByRole("link") only
    // matches elements exposed in the accessibility tree as links.
    const link = screen.getAllByRole("link")[0];
    link.focus();
    expect(link).toHaveFocus();
  });

  it("keeps month grouping and summary intact", async () => {
    stubFetch(FIXTURE_ACTIVITIES);

    render(
      <MemoryRouter>
        <ActivityList />
      </MemoryRouter>,
    );

    await screen.findByText("10/09 THU");

    // Month heading preserved
    expect(
      screen.getByRole("heading", { level: 2, name: /2025-10/ }),
    ).toBeInTheDocument();
    // Run-count / total-distance summary preserved (Issue #214)
    expect(screen.getByText(/2本 · 合計 13\.7 km/)).toBeInTheDocument();
    // Rows still rendered as list items
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });
});

describe("ActivityList filters (Issue #893)", () => {
  it("test_preset_to_range_starts_on_a_month", () => {
    const today = new Date(2026, 7, 9); // 2026-08-09, local time

    // This month and the ones before it, each from its first day.
    expect(presetToRange("3m", today)).toEqual({ from: "2026-06-01" });
    expect(presetToRange("1y", today)).toEqual({ from: "2025-09-01" });
    // 28 days, today included.
    expect(presetToRange("4w", today)).toEqual({ from: "2026-07-13" });
    // "全期間" keeps the request unbounded.
    expect(presetToRange("all", today)).toEqual({});
    // Over a year end, from a day the earlier month does not have.
    expect(presetToRange("3m", new Date(2026, 0, 31))).toEqual({
      from: "2025-11-01",
    });
  });

  it("test_range_preset_updates_url_and_query", async () => {
    const fetchMock = stubFetch(FIXTURE_ACTIVITIES);

    renderList();
    await screen.findByText("10/09 THU");

    fireEvent.click(screen.getByRole("button", { name: "全期間" }));

    await waitFor(() => {
      expect(currentSearch().get("range")).toBe("all");
    });
    await waitFor(() => {
      expect(lastFetchUrl(fetchMock)).toBe("/api/activities");
    });
    expect(
      screen.getByRole("button", { name: "全期間" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("test_list_starts_with_three_months", async () => {
    const fetchMock = stubFetch(FIXTURE_ACTIVITIES);

    renderList();
    await screen.findByText("10/09 THU");

    expect(lastFetchUrl(fetchMock)).toBe(
      `/api/activities?from=${presetToRange("3m").from}`,
    );
    expect(currentSearch().get("range")).toBeNull();
  });

  it.each([
    ["running", new Date(2026, 5, 10), "2026-06ここまで 10本"],
    ["finished", new Date(2026, 6, 1), "2026-0610本"],
  ])(
    "test_running_month_is_marked_so_far (%s)",
    async (_state, now, heading) => {
      vi.useFakeTimers({ toFake: ["Date"], now });
      try {
        stubFetch(NAMED_ACTIVITIES);

        renderList();

        expect(
          await screen.findByRole("heading", { level: 2 }),
        ).toHaveTextContent(heading);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("test_four_weeks_are_one_group", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 5, 10) });
    try {
      stubFetch([
        ...NAMED_ACTIVITIES,
        { ...NAMED_ACTIVITIES[0], activity_id: 1, activity_date: "2026-05-20" },
      ]);

      renderList("/activities?range=4w");

      // One total over both months: neither is there in full.
      expect(
        await screen.findByRole("heading", { level: 2 }),
      ).toHaveTextContent("5/14〜6/1011本 · 合計 110.0 km");
      expect(screen.getAllByRole("listitem")).toHaveLength(11);
    } finally {
      vi.useRealTimers();
    }
  });

  it("test_kind_filter_narrows_and_stays_in_url", async () => {
    stubFetch(KIND_ACTIVITIES);

    renderList();
    expect(await screen.findAllByRole("listitem")).toHaveLength(4);

    const kinds = within(screen.getByRole("group", { name: "種類" }));
    fireEvent.click(kinds.getByRole("button", { name: "ロング" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(currentSearch().get("kind")).toBe("long");

    // Reps are ポイント練 by what they are for, whatever the row is called.
    fireEvent.click(kinds.getByRole("button", { name: "ポイント練" }));
    expect(
      within(screen.getByRole("listitem")).getByText("インターバル"),
    ).toBeInTheDocument();

    fireEvent.click(kinds.getByRole("button", { name: "すべて" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    expect(currentSearch().get("kind")).toBeNull();
  });

  it("test_row_names_the_run_not_the_watch_workout", async () => {
    stubFetch(KIND_ACTIVITIES);

    renderList();
    const rows = await screen.findAllByRole("listitem");

    expect(document.body.textContent).not.toContain("[MCP]");
    expect(document.body.textContent).not.toContain("Running");
    expect(within(rows[3]).getByText("イージー")).toBeInTheDocument();
    expect(within(rows[3]).getByText("Example City")).toBeInTheDocument();
    expect(within(rows[2]).getByText("見本ハーフ")).toBeInTheDocument();
    // Only the race states its time.
    expect(screen.getAllByText("1:00:00")).toEqual([
      within(rows[2]).getByText("1:00:00"),
    ]);

    // The race is found by its own name, which Garmin never had.
    fireEvent.change(searchBox(), { target: { value: "見本" } });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });

  it("test_empty_period_offers_the_whole_one", async () => {
    const fetchMock = stubFetch([]);

    renderList();
    fireEvent.click(
      await screen.findByRole("button", { name: "全期間から探す" }),
    );

    await waitFor(() => {
      expect(lastFetchUrl(fetchMock)).toBe("/api/activities");
    });
  });

  it("test_search_filters_by_name", async () => {
    stubFetch(NAMED_ACTIVITIES);

    renderList();
    await screen.findByText("閾値走 6km");
    expect(screen.getAllByRole("listitem")).toHaveLength(10);

    fireEvent.change(searchBox(), { target: { value: "閾値" } });

    await waitFor(() => {
      expect(screen.getAllByRole("listitem")).toHaveLength(2);
    });
    expect(screen.getByText("閾値走 6km")).toBeInTheDocument();
    expect(screen.getByText("朝の閾値走")).toBeInTheDocument();
    expect(screen.queryByText("ロング走 18km")).not.toBeInTheDocument();
    // The query is mirrored into the URL so the filtered view is shareable.
    expect(currentSearch().get("q")).toBe("閾値");
  });

  it("test_url_params_restore_state", async () => {
    const fetchMock = stubFetch(NAMED_ACTIVITIES);

    renderList("/activities?range=1y&q=ロング");
    await screen.findByText("ロング走 18km");

    // Preset restored from the URL...
    expect(screen.getByRole("button", { name: "直近1年" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "全期間" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    // ...and applied to the request.
    expect(lastFetchUrl(fetchMock)).toBe(
      `/api/activities?from=${presetToRange("1y").from}`,
    );

    // Text query restored into the box and already applied to the rows.
    expect(searchBox().value).toBe("ロング");
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    expect(within(rows[0]).getByText("ロング走 18km")).toBeInTheDocument();
  });

  it("test_page_error_has_retry", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ detail: "db down" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    renderList();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("読み込みに失敗しました");

    // A failed load is recoverable in place: the retry re-runs the request
    // instead of leaving a browser reload as the only way forward.
    const attempts = fetchMock.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "再試行" }));

    await waitFor(() => {
      expect(fetchMock.mock.calls.length).toBeGreaterThan(attempts);
    });
  });

  it("test_empty_filter_result_shows_empty_state", async () => {
    stubFetch(NAMED_ACTIVITIES);

    renderList();
    await screen.findByText("閾値走 6km");

    fireEvent.change(searchBox(), { target: { value: "存在しない名前" } });

    await screen.findByText("条件に一致するランがありません");
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);

    // The escape hatch clears every filter and brings the full list back.
    fireEvent.click(screen.getByRole("button", { name: "絞り込みを解除" }));

    await waitFor(() => {
      expect(screen.getAllByRole("listitem")).toHaveLength(10);
    });
    expect(searchBox().value).toBe("");
    expect(currentSearch().get("q")).toBeNull();
  });

  it("test_activity_list_row_wraps_name_below_sm", async () => {
    stubFetch(FIXTURE_ACTIVITIES);

    renderList();
    const name = (await screen.findByText("Morning Run"))
      .parentElement as HTMLElement;

    // At 390px the date + metrics already fill the row, so the name takes a
    // full second line spanning both columns instead of being squeezed to 0px.
    const row = name.closest("a") as HTMLElement;
    expect(row).toHaveClass("grid", "grid-cols-[72px_auto]");
    expect(name).toHaveClass("col-span-2", "row-start-2");

    // From `sm` up the layout is unchanged: name back in the middle column.
    expect(row).toHaveClass("sm:grid-cols-[72px_minmax(0,1fr)_auto]");
    expect(name).toHaveClass(
      "sm:col-span-1",
      "sm:col-start-2",
      "sm:row-start-1",
    );
  });

  it("test_activity_list_row_is_a_rule_row_not_a_card", async () => {
    stubFetch(FIXTURE_ACTIVITIES);

    renderList();
    const name = await screen.findByText("Morning Run");
    const row = name.closest("a") as HTMLElement;

    // The row is separated by a hairline rule, not boxed as a card (#1185):
    // no radius, no surrounding border, no `bg-well` date chip.
    expect(row).toHaveClass("border-b", "border-hairline");
    expect(row.className).not.toMatch(/rounded/);
    expect(
      document.querySelector(".rounded-md, .bg-well, .divide-x"),
    ).toBeNull();
  });

  it("test_activity_list_month_heading_is_ruled", async () => {
    stubFetch(FIXTURE_ACTIVITIES);

    renderList();
    await screen.findByText("10/09 THU");

    // The month heading sits on an ink rule, with the month in mono and its
    // summary muted beside it — the separator is "·", not "・".
    const heading = screen.getByRole("heading", { level: 2, name: /2025-10/ });
    expect(heading).toHaveClass("border-b", "border-ink");
    expect(heading).toHaveTextContent("2本 · 合計 13.7 km");
    expect(heading.textContent).not.toContain("・");
  });

  it("test_activity_list_range_segment_marks_selection", async () => {
    stubFetch(FIXTURE_ACTIVITIES);

    renderList("/activities?range=3m");
    await screen.findByText("10/09 THU");

    // The shared Segment inverts the selected option to ink-on-paper and
    // states the choice through aria-pressed rather than the fill alone.
    const selected = screen.getByRole("button", { name: "直近3ヶ月" });
    expect(selected).toHaveAttribute("aria-pressed", "true");
    expect(selected).toHaveClass("bg-ink", "text-paper");

    const unselected = screen.getByRole("button", { name: "全期間" });
    expect(unselected).toHaveAttribute("aria-pressed", "false");
    expect(unselected).toHaveClass("text-ink-muted");
  });
});
