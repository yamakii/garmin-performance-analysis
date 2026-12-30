import { MemoryRouter, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "../test/utils";
import { STUCK_AFTER_MS } from "./arrival";
import NextShell from "./NextShell";
import { Waiting } from "./parts";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function Page({ waiting }: { waiting: string[] }) {
  const navigate = useNavigate();
  return (
    <>
      {waiting.map((part) => (
        <Waiting key={part} />
      ))}
      <button type="button" onClick={() => navigate("/goal")}>
        go
      </button>
    </>
  );
}

function open(waiting: string[]) {
  const page = (parts: string[]) => (
    <MemoryRouter initialEntries={["/"]}>
      <NextShell>
        <Page waiting={parts} />
      </NextShell>
    </MemoryRouter>
  );
  const { container, rerender } = render(page(waiting));
  return {
    show: (parts: string[]) => rerender(page(parts)),
    isArriving: () => container.querySelector(".nx-arriving") != null,
  };
}

const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe("a page's arrival", () => {
  it("test_only_the_first_waiting_line_is_shown_until_it_arrives", () => {
    const { show, isArriving } = open(["a", "b"]);
    expect(isArriving()).toBe(true);

    show(["b"]);
    pass(100);
    expect(isArriving()).toBe(true);

    // One line gives way to the next without a moment in between.
    show(["c"]);
    pass(100);
    expect(isArriving()).toBe(true);

    show([]);
    pass(0);
    expect(isArriving()).toBe(false);
  });

  it("test_a_slow_part_stops_holding_the_page_back", () => {
    const { show, isArriving } = open(["a", "b"]);
    pass(STUCK_AFTER_MS - 1);
    expect(isArriving()).toBe(true);

    // Something came, so the page is not stuck yet.
    show(["b"]);
    pass(STUCK_AFTER_MS - 1);
    expect(isArriving()).toBe(true);
    pass(1);
    expect(isArriving()).toBe(false);
  });

  it("test_a_new_page_arrives_in_order_again", () => {
    const { isArriving } = open(["a"]);
    pass(STUCK_AFTER_MS);
    expect(isArriving()).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "go" }));
    expect(isArriving()).toBe(true);
  });

  it("test_a_wait_after_the_page_has_arrived_hides_nothing", () => {
    const { show, isArriving } = open([]);
    pass(0);
    expect(isArriving()).toBe(false);

    show(["fold"]);
    expect(isArriving()).toBe(false);
  });
});
