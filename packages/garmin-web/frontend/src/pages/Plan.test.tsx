import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "../test/utils";
import { makeMonthPlan } from "../test/planFixture";
import Plan from "./Plan";

const REVIEW = {
  review_id: 42,
  user_id: "default",
  week_start_date: "2026-09-07",
  week_end_date: "2026-09-13",
  review_date: "2026-09-14",
  review_data: {
    recommendations: ["今週はロングを22kmに伸ばし、心拍150以下で通しましょう。"],
  },
  created_at: "2026-09-14T09:00:00",
  agent_name: "weekly-review",
  agent_version: "1",
};

const BLOCKS = [
  {
    block_id: 1,
    sequence: 1,
    phase: "build",
    title: "新潟マラソン ビルド",
    start_date: "2026-08-24",
    end_date: "2099-12-31",
    weight_mode: "微減",
    quality_sessions_per_week: 2,
    purpose: "ロングを刻んで新潟の後半を保つ土台を作る",
    long_run_ladder: [{ week_start: "2026-09-07", target_km: 22, kind: "build" }],
  },
];

function stubFetch(blocks: unknown[] = []): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input.toString();
    const body = url.includes("/api/weekly-reviews")
      ? [REVIEW]
      : url.includes("/api/plan/blocks")
        ? blocks
        : makeMonthPlan(/month=(\d{4}-\d{2})/.exec(url)?.[1] ?? "2026-09");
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

function renderPlan(path = "/plan?month=2026-09") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Plan />
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Plan", () => {
  it("test_plan_renders_month_grid", async () => {
    stubFetch();
    renderPlan();

    expect(
      screen.getByRole("heading", { level: 1, name: "2026年9月" }),
    ).toBeInTheDocument();
    // The grid arrives with the month payload.
    expect(
      await screen.findByRole("table", { name: "月間プラン" }),
    ).toBeInTheDocument();

    // Each row leads to that week's review.
    expect(screen.getByRole("link", { name: "9/7週" })).toHaveAttribute(
      "href",
      "/weekly-reviews/2026-09-07",
    );

    expect(screen.getByText("新潟マラソン ビルド")).toBeInTheDocument();
    // 21.4km run; four of the five settled runs happened.
    expect(screen.getByText("21.4km", { selector: "dd" })).toBeInTheDocument();
    expect(screen.getByText("4/5本")).toBeInTheDocument();
  });

  it("test_plan_month_nav_buttons", async () => {
    const fetchMock = stubFetch();
    renderPlan();

    expect(await screen.findByText("2026年9月")).toBeInTheDocument();
    const previous = screen.getByRole("button", { name: "前の月" });
    expect(previous.textContent).toBe("← 8月");
    expect(screen.getByRole("button", { name: "次の月" }).textContent).toBe(
      "10月 →",
    );

    fireEvent.click(previous);
    expect(await screen.findByText("2026年8月")).toBeInTheDocument();
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/plan/month?month=2026-08");
    });

    fireEvent.click(screen.getByRole("button", { name: "次の月" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/plan/month?month=2026-09");
    });
  });

  it("test_plan_coach_note_stays_with_its_week", async () => {
    stubFetch();
    const { unmount } = renderPlan();

    expect(
      await screen.findByText(/今週はロングを22kmに伸ばし/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "レビュー全文 →" })).toHaveAttribute(
      "href",
      "/weekly-reviews/2026-09-07",
    );
    unmount();

    // A month without the reviewed week does not quote it.
    renderPlan("/plan?month=2026-11");
    await screen.findByRole("table", { name: "月間プラン" });
    expect(screen.queryByText(/今週はロングを22kmに伸ばし/)).toBeNull();
  });

  it("test_plan_swaps_the_grid_for_the_small_month_on_a_phone", async () => {
    stubFetch();
    const { container } = renderPlan();

    const table = await screen.findByRole("table", { name: "月間プラン" });
    expect(table.closest(".hidden")).toHaveClass("md:flex");
    expect(
      screen.getByRole("heading", { level: 2, name: "9月" }).closest(".md\\:hidden"),
    ).not.toBeNull();
    // The page keeps the left edge every other page has.
    expect((container.firstElementChild as HTMLElement).className).not.toContain(
      "-mx-",
    );
  });

  it("falls back to the current month when the URL month is malformed", async () => {
    const fetchMock = stubFetch();
    renderPlan("/plan?month=2026-9");

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });
    const requested = fetchMock.mock.calls
      .map((call) => String(call[0]))
      .find((url) => url.startsWith("/api/plan/month"));
    expect(requested).not.toContain("2026-9&");
    expect(requested).toMatch(/^\/api\/plan\/month\?month=\d{4}-\d{2}$/);
  });

  it("test_plan_shows_the_season_blocks", async () => {
    stubFetch(BLOCKS);
    renderPlan();

    expect(
      await screen.findByRole("heading", { level: 2, name: "長期計画" }),
    ).toBeInTheDocument();
    const current = screen.getByRole("listitem", {
      name: "ビルド期 新潟マラソン ビルド",
    });
    expect(current).toHaveTextContent(
      "ロングを刻んで新潟の後半を保つ土台を作る",
    );
  });

  it("test_plan_leaves_out_the_season_without_blocks", async () => {
    stubFetch();
    renderPlan();

    expect(
      await screen.findByRole("table", { name: "月間プラン" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "長期計画" }),
    ).not.toBeInTheDocument();
  });
});
