import type { ActivityDetailResponse, RunReport, SimilarRun } from "../types";
import { formatTimeOfDay } from "./format";

type ActivityRow = ActivityDetailResponse["activity"];

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

/** "16" / "16.7" — a distance in a name, without the trailing ".0". */
function shortKm(km: number): string {
  return String(Math.round(km * 10) / 10);
}

/**
 * The activity's own name without what Garmin and the scheduler put before it:
 * "Toda City - [MCP] 朝ラン" → "朝ラン". The place is in the line above.
 */
export function ownName(activity: {
  activity_name?: string | null;
  location_name?: unknown;
}): string {
  let name = String(activity.activity_name ?? "").trim();
  const place = activity.location_name;
  if (typeof place === "string" && name.startsWith(`${place} - `)) {
    name = name.slice(place.length + 3);
  }
  return name.replace(/^(?:.* - )?\[MCP\]\s*/, "").trim();
}

/**
 * "ロング 16km" — what the run was, in the words the plan uses (#1766).
 *
 * A race keeps its name, and so does a run whose purpose nobody knows.
 */
export function runTitle(
  activity: ActivityRow,
  report: RunReport | null,
): string {
  const purpose = report?.purpose;
  const kind = purpose?.label_ja.replace(/（.*）$/, "") ?? "";
  const km = activity.total_distance_km;
  if (
    purpose == null ||
    purpose.id === "unknown" ||
    purpose.id === "race" ||
    kind === "" ||
    typeof km !== "number"
  ) {
    return ownName(activity) || "アクティビティ";
  }
  return `${kind} ${shortKm(km)}km`;
}

/** "2025年10月9日（木） 06:12 · Toda City" — when and where. */
export function runWhen(activity: ActivityRow): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(activity.activity_date);
  const parts: string[] = [];
  if (match != null) {
    const [year, month, day] = match.slice(1).map(Number);
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    parts.push(`${year}年${month}月${day}日（${WEEKDAYS[weekday]}）`);
  } else {
    parts.push(activity.activity_date);
  }
  const started = activity.start_time_local;
  const clock = formatTimeOfDay(typeof started === "string" ? started : null);
  const when = clock != null ? `${parts[0]} ${clock}` : parts[0];
  const place = activity.location_name;
  return typeof place === "string" && place !== "" ? `${when} · ${place}` : when;
}

/** Differences smaller than these are the same reading for a runner. */
const SAME_PACE_S = 3;
const SAME_HR_BPM = 2;
const SAME_TEMP_C = 3;

/**
 * The comparison as a sentence's parts (#1766): what the heart rate did, what
 * the pace did, and the temperature when it explains something.
 *
 * Heart rate comes first because the pace is read through it: 25 s/km faster
 * at the same heart rate is fitness, at 15 bpm more it is effort. Null when
 * there is no pace to compare.
 */
export function similarRunParts(
  similar: SimilarRun,
): { hr: string | null; pace: string; temp: string | null } | null {
  const {
    pace_delta_s_per_km: pace,
    hr_delta_bpm: hr,
    temp_delta_c: temp,
  } = similar;
  if (pace == null) {
    return null;
  }
  const bpm = hr == null ? null : Math.round(hr);
  const seconds = Math.round(Math.abs(pace));
  const samePace = seconds < SAME_PACE_S;
  const sameHr = bpm != null && Math.abs(bpm) <= SAME_HR_BPM;
  return {
    hr:
      bpm == null || (sameHr && samePace)
        ? null
        : sameHr
          ? "心拍はほぼ同じ"
          : `心拍は${Math.abs(bpm)}bpm${bpm > 0 ? "高く" : "低く"}`,
    pace:
      samePace
        ? sameHr
          ? "心拍もペースもほぼ同じ"
          : "ペースはほぼ同じ"
        : `1kmあたり${seconds}秒${pace < 0 ? "速い" : "遅い"}`,
    temp:
      temp == null || Math.abs(temp) < SAME_TEMP_C
        ? null
        : `気温は${Math.round(Math.abs(temp))}℃${temp > 0 ? "高い" : "低い"}`,
  };
}
