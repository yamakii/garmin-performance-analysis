import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "../test/utils";
import NarrationNotice from "./NarrationNotice";

function stubNotice(payload: unknown): void {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response(JSON.stringify(payload))),
  );
}

const notice = (reason: string | null) => ({
  period_start: "2026-12-21",
  period_end: "2026-12-27",
  reason,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("NarrationNotice", () => {
  it.each([
    ["sign_in", "Claude のサインインが切れています。"],
    ["usage_limit", "Claude の使用量が上限に達しました。"],
    ["sync", "データの同期ができていません。"],
    ["prose", "文章が保存前の確認に通りませんでした。"],
    ["permission", "許可していない操作が必要になり、止まりました。"],
    ["other", ""],
    [null, ""],
  ])("test_notice_names_the_week_and_reason %s", async (reason, text) => {
    stubNotice(notice(reason));
    render(<NarrationNotice />);

    expect(await screen.findByRole("status")).toHaveTextContent(
      new RegExp(`^12/21〜12/27 の解説を作れていません。${text}$`),
    );
  });

  it("test_nothing_to_say_renders_nothing", async () => {
    stubNotice(null);
    const { container } = render(<NarrationNotice />);

    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
