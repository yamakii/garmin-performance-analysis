import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { nextPath } from "./links";
import { render, screen, within } from "../test/utils";

vi.mock("../lib/echarts", () => ({
  echarts: {
    init: () => ({ setOption: vi.fn(), resize: vi.fn(), dispose: vi.fn() }),
  },
}));

beforeEach(() => {
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(() =>
      Promise.resolve(new Response("{}", { status: 500 })),
    ),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.pushState({}, "", "/");
});

function open(path: string) {
  window.history.pushState({}, "", path);
  return render(<App />);
}

describe("NextApp", () => {
  it("test_next_root_opens_home", async () => {
    const { container } = open("/next");
    await screen.findByRole("heading", { name: "走る距離と体調" });
    expect(window.location.pathname).toBe("/next");
    expect(screen.getByRole("link", { name: "ホーム" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "今の画面で見る" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(container.querySelector(".nx")).not.toBeNull();
  });

  it("test_next_links_open_the_current_page_until_built", async () => {
    open("/next/condition");
    const nav = await screen.findByRole("navigation");
    const href = (name: string) =>
      within(nav).getByRole("link", { name }).getAttribute("href");
    expect(href("体調")).toBe("/next/condition");
    expect(href("ホーム")).toBe("/next");
    expect(href("ラン")).toBe("/next/activities");
    // No page of the new look has this address.
    expect(nextPath("/trends")).toBe("/trends");
    expect(within(nav).getByRole("link", { name: "体調" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(
      await screen.findByRole("link", { name: "フォームの推移" }),
    ).toHaveAttribute("href", "/next/performance#form");
    expect(screen.getByRole("link", { name: "今の画面で見る" })).toHaveAttribute(
      "href",
      "/condition",
    );
  });

  it("test_next_opens_a_run_under_its_own_address", async () => {
    const { container } = open("/next/activities/7");
    await screen.findByText(/ランを読み込めませんでした/, {}, { timeout: 5000 });
    expect(container.querySelector(".nx")).not.toBeNull();
    expect(
      screen.getByRole("link", { name: "今の画面で見る" }),
    ).toHaveAttribute("href", "/activities/7");
  }, 10000);

  it("test_current_pages_keep_their_frame", async () => {
    const { container } = open("/condition");
    await screen.findByText("Garmin Performance");
    expect(container.querySelector(".nx")).toBeNull();
    expect(
      [...container.querySelectorAll("a")].filter((link) =>
        link.getAttribute("href")?.startsWith("/next"),
      ),
    ).toEqual([]);
  });
});
