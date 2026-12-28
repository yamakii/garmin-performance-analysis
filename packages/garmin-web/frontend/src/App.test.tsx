import { MemoryRouter, useNavigate } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "./test/utils";
import App, { ScrollToTop } from "./App";

// echarts requires a real canvas; mock the modular wrapper out for jsdom
vi.mock("./lib/echarts", () => ({
  echarts: {
    init: () => ({
      setOption: vi.fn(),
      resize: vi.fn(),
      dispose: vi.fn(),
    }),
  },
}));

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.pushState({}, "", "/");
});

/**
 * Fail every API call: routing is what is under test here, and each card
 * degrades to its own in-card alert instead of blanking the page, so the page
 * shell still renders.
 */
function stubFailingApi(): void {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ detail: "unavailable" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }),
    ),
  );
}

/** Two navigations to drive `ScrollToTop`: a plain one and an anchor one. */
function Navigator() {
  const navigate = useNavigate();
  return (
    <>
      <button type="button" onClick={() => navigate("/condition")}>
        go
      </button>
      <button type="button" onClick={() => navigate("/performance#form")}>
        go-anchor
      </button>
    </>
  );
}

describe("ScrollToTop", () => {
  it("test_scroll_to_top_on_navigation", () => {
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);

    render(
      <MemoryRouter initialEntries={["/activities"]}>
        <ScrollToTop />
        <Navigator />
      </MemoryRouter>,
    );

    // Only the navigation is under test, not the initial mount.
    scrollTo.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "go" }));

    expect(scrollTo).toHaveBeenCalledWith(0, 0);

    // An in-page anchor owns the scroll position: jumping to the top here
    // would undo the jump to the linked section.
    scrollTo.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "go-anchor" }));

    expect(scrollTo).not.toHaveBeenCalled();
  });
});

function open(path: string) {
  window.history.pushState({}, "", path);
  return render(<App />);
}

const here = () =>
  window.location.pathname + window.location.search + window.location.hash;

describe("App routing", () => {
  it.each([
    ["/", "ホーム"],
    ["/activities", "ラン"],
    ["/activities/7", "ラン"],
    ["/condition", "体調"],
    ["/performance", "走力"],
    ["/goal", "目標"],
    ["/plan", "計画"],
    ["/weekly-reviews", "計画"],
    ["/weekly-reviews/2026-04-13", "計画"],
    ["/weekly-notes", "走力"],
    ["/weekly-notes/2026-04-13", "走力"],
  ])("test_everyday_addresses_open_the_new_look %s", async (path, name) => {
    stubFailingApi();
    const { container } = open(path);

    expect(container.querySelector(".nx")).not.toBeNull();
    const nav = screen.getByRole("navigation", { name: "メインナビゲーション" });
    expect(
      within(nav)
        .getAllByRole("link")
        .filter((link) => link.getAttribute("aria-current") === "page")
        .map((link) => link.textContent),
    ).toEqual([name]);
    // The page itself, not the 404, once its chunk is there.
    await waitFor(() => expect(screen.queryByText("読み込んでいます")).toBeNull());
    expect(screen.queryByText("ページが見つかりません")).toBeNull();
    expect(here()).toBe(path);
    // The same page in the old look, by a full load.
    expect(
      screen.getByRole("link", { name: "このページを前の画面で見る" }),
    ).toHaveAttribute("href", `/old${path}`);
  });

  it("test_old_look_stays_under_old", async () => {
    stubFailingApi();
    const { container } = open("/old/condition");

    expect(
      await screen.findByRole("heading", { level: 2, name: "回復の推移" }),
    ).toBeInTheDocument();
    expect(container.querySelector(".nx")).toBeNull();
    expect(
      screen.getByRole("link", { name: "このページを新しい画面で見る" }),
    ).toHaveAttribute("href", "/condition");

    // Its own links keep to it.
    const nav = screen.getByRole("navigation", { name: "メインナビゲーション" });
    expect(
      within(nav)
        .getAllByRole("link")
        .every((link) => link.getAttribute("href")?.startsWith("/old")),
    ).toBe(true);
    fireEvent.click(within(nav).getByRole("link", { name: "ラン" }));
    await waitFor(() => expect(document.title).toContain("ラン"));
    expect(window.location.pathname).toBe("/old/activities");
    expect(container.querySelector(".nx")).toBeNull();
  });

  it("test_each_look_links_to_the_other", async () => {
    stubFailingApi();
    // The same page as it stands, with the month or the search in its address.
    const { unmount } = open("/plan?month=2026-02");
    expect(
      screen.getByRole("link", { name: "このページを前の画面で見る" }),
    ).toHaveAttribute("href", "/old/plan?month=2026-02");
    unmount();

    open("/old/plan?month=2026-02");
    expect(
      await screen.findByRole("link", { name: "このページを新しい画面で見る" }),
    ).toHaveAttribute("href", "/plan?month=2026-02");
  });

  it.each([
    ["/next", "/"],
    ["/next/", "/"],
    ["/next/performance#form", "/performance#form"],
    ["/next/plan?month=2026-04", "/plan?month=2026-04"],
    ["/next/activities/7", "/activities/7"],
  ])("test_next_addresses_are_sent_on %s", async (from, to) => {
    stubFailingApi();
    open(from);
    await waitFor(() => expect(here()).toBe(to));
  });

  it.each([
    ["/trends#recovery", "/condition#recovery"],
    ["/old/trends#recovery", "/old/condition#recovery"],
  ])("test_trends_redirects_to_condition %s", async (from, to) => {
    stubFailingApi();
    // A stale bookmark into the retired page.
    open(from);
    await waitFor(() => expect(here()).toBe(to));
  });

  it("test_unknown_route_renders_not_found", async () => {
    open("/no-such-page");

    expect(
      await screen.findByRole("heading", { name: "ページが見つかりません" }),
    ).toBeInTheDocument();
    // The frame and its nav still stand around it.
    expect(
      screen.getByRole("navigation", { name: "メインナビゲーション" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ホームへ戻る" })).toHaveAttribute(
      "href",
      "/",
    );
  });

  it("test_page_titles_per_route", async () => {
    stubFailingApi();
    // An SPA never reloads the document, so each route has to name the tab
    // itself — otherwise every page shares one meaningless title (#912).
    const { unmount } = open("/activities");
    await waitFor(() => expect(document.title).toContain("ラン"));
    expect(document.title).toContain("Garmin Performance");
    unmount();

    // A second route proves the title tracks navigation, not just first paint.
    open("/condition");
    await waitFor(() => expect(document.title).toContain("体調"));
  });
});
