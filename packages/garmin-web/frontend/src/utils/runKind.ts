import type { ActivitySummary } from "../types";
import { otherSpelling } from "./placeNames";
import { sessionKind, type SessionKind } from "./planDay";
import { purposeLabel } from "./planLabels";
import { ownName } from "./runHeader";

/** What a recorded run was, in the words and colours of the plan (#1845). */

export function runKind(run: ActivitySummary): SessionKind {
  return run.session_type == null
    ? "easy"
    : sessionKind({ session_type: run.session_type, purpose: run.purpose });
}

/** "ロング" / "インターバル"; "ラン" when nothing says what it was. */
export function runLabel(run: ActivitySummary): string {
  return run.session_type == null
    ? "ラン"
    : purposeLabel({ session_type: run.session_type, purpose: run.purpose });
}

/** The names Garmin gives a run nobody named: "{place} Running". */
const UNNAMED = /^(?:Running|ランニング)$/;

/**
 * "Example City · 朝ラン" — where, and the name someone gave the run.
 *
 * A workout sent to the watch names the session, which the label already says
 * and Garmin cuts short, so it is left out.
 */
export function runNote(run: ActivitySummary): string {
  const place = run.location_name ?? "";
  const full = run.activity_name ?? "";
  let name = full.includes("[MCP]") ? "" : ownName(run);
  if (place !== "" && name.startsWith(place)) {
    name = name.slice(place.length).trim();
  }
  return [place, UNNAMED.test(name) ? "" : name]
    .filter((part) => part !== "")
    .join(" · ");
}

/**
 * Whether the search text is in anything the run is called; its place counts
 * in Japanese and in Roman letters, whichever of the two Garmin wrote.
 */
export function matchesText(run: ActivitySummary, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return [
    run.activity_name,
    run.location_name,
    otherSpelling(run.location_name),
    run.race_name,
    runLabel(run),
  ].some((text) => text?.toLowerCase().includes(needle));
}
