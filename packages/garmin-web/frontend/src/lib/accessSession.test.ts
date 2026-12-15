import { describe, expect, it } from "vitest";
import { shouldReloadForAccess } from "./accessSession";

const NOW = 1_000_000;

describe("shouldReloadForAccess", () => {
  it("reloads on a network TypeError on the remote host", () => {
    const err = new TypeError("Failed to fetch");
    expect(shouldReloadForAccess(err, "web.example.test", null, NOW)).toBe(true);
  });

  it("does nothing on a loopback host", () => {
    const err = new TypeError("Failed to fetch");
    expect(shouldReloadForAccess(err, "localhost", null, NOW)).toBe(false);
    expect(shouldReloadForAccess(err, "127.0.0.1", null, NOW)).toBe(false);
  });

  it("does nothing on an HTTP error", () => {
    const err = new Error("HTTP 500");
    expect(shouldReloadForAccess(err, "web.example.test", null, NOW)).toBe(false);
  });

  it("does not reload again within the guard window", () => {
    const err = new TypeError("Failed to fetch");
    expect(
      shouldReloadForAccess(err, "web.example.test", NOW - 10_000, NOW),
    ).toBe(false);
    expect(
      shouldReloadForAccess(err, "web.example.test", NOW - 60_000, NOW),
    ).toBe(true);
  });
});
