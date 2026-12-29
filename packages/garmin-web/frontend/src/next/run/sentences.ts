import type {
  NextSession,
  Prescription,
  RunConditions,
  RunFlowStep,
  RunNote,
  RunSignal,
  SimilarRun,
} from "../../types";
import { splitLead } from "../../utils/leadSentence";
import { similarRunParts } from "../../utils/runHeader";
import { longDate, weekdayName } from "../dates";
import { sessionText } from "../week/sessions";
import { kmText, paceText, wholeText } from "./words";

/** The run page's own sentences, made from the numbers. They name no cause. */

const TERRAIN: Record<string, string> = {
  flat: "平坦なコース",
  undulating: "起伏のあるコース",
  hilly: "坂の多いコース",
  mountainous: "山のコース",
};

/** "気温10.0℃、湿度50%、風1.0m/s。平坦なコースで、上りは合わせて20m。" */
export function conditionsText(conditions: RunConditions): string {
  const air = [
    conditions.temp_c != null ? `気温${conditions.temp_c.toFixed(1)}℃` : null,
    conditions.humidity_pct != null
      ? `湿度${Math.round(conditions.humidity_pct)}%`
      : null,
    conditions.wind_mps != null
      ? `風${conditions.wind_mps.toFixed(1)}m/s`
      : null,
  ].filter((part) => part != null);
  const ground = [
    conditions.terrain != null ? TERRAIN[conditions.terrain] : null,
    conditions.elevation_gain_m != null
      ? `上りは合わせて${Math.round(conditions.elevation_gain_m)}m`
      : null,
  ].filter((part) => part != null);
  return [air.join("、"), ground.join("で、")]
    .filter((part) => part !== "")
    .map((part) => `${part}。`)
    .join("");
}

/** What follows the link to the earlier run: "より、心拍は…、…速い…" */
export function againstSimilar(similar: SimilarRun): string | null {
  const parts = similarRunParts(similar);
  if (parts == null) {
    return null;
  }
  const words = [parts.hr, parts.pace]
    .filter((part) => part != null)
    .join("、");
  const temp = parts.temp == null ? "" : `（${parts.temp}）`;
  return `と比べると、${words}${words.endsWith("ほぼ同じ") ? "です" : "走りです"}${temp}。`.replace(
    /(高く|低く)、/,
    "$1、",
  );
}

/** "3本の平均は4:00、心拍170。いちばん速い2本目と遅い3本目の差は…" */
export function setText(reps: RunFlowStep[]): string {
  const paced = reps.filter((rep) => rep.pace_s_per_km != null);
  const km = paced.reduce((sum, rep) => sum + rep.distance_km, 0);
  if (paced.length < 2 || km === 0) {
    return "";
  }
  const pace =
    paced.reduce(
      (sum, rep) => sum + (rep.pace_s_per_km ?? 0) * rep.distance_km,
      0,
    ) / km;
  const beats = paced.filter((rep) => rep.avg_hr != null);
  const seconds = beats.reduce((sum, rep) => sum + rep.duration_s, 0);
  const hr =
    seconds === 0
      ? null
      : beats.reduce(
          (sum, rep) => sum + (rep.avg_hr ?? 0) * rep.duration_s,
          0,
        ) / seconds;
  const sorted = [...paced].sort(
    (a, b) => (a.pace_s_per_km ?? 0) - (b.pace_s_per_km ?? 0),
  );
  const [fast, slow] = [sorted[0], sorted[sorted.length - 1]];
  const gap =
    Math.round(slow.pace_s_per_km ?? 0) - Math.round(fast.pace_s_per_km ?? 0);
  return [
    `${paced.length}本の平均は${paceText(pace)}${hr == null ? "" : `、心拍${wholeText(hr)}`}。`,
    gap === 0
      ? "どれも同じペースです。"
      : `いちばん速い${fast.label_ja}と遅い${slow.label_ja}の差は、1kmあたり${gap}秒です。`,
  ].join("");
}

/**
 * "3月30日 月曜、イージー 5km、心拍140まで。" in the words of the plan's own row,
 * or "イージー5km。心拍は140まで。" from the report when there is no row.
 */
export function nextText(
  next: NextSession,
  planned: Prescription | null = null,
): string {
  const day =
    next.date == null
      ? ""
      : `${longDate(next.date)} ${weekdayName(next.date)}曜、`;
  if (planned != null) {
    return `${day}${sessionText(planned)}。`;
  }
  const amount =
    next.target_km != null
      ? `${kmText(next.target_km)}km`
      : next.target_minutes != null
        ? `${next.target_minutes}分`
        : "";
  const cap = next.hr_high == null ? "" : `心拍は${next.hr_high}まで。`;
  return `${day}${next.session_label_ja}${amount}。${cap}`;
}

/** Whether the coach wrote more than what opens the page. */
export function hasMore(note: RunNote, storyTold: boolean): boolean {
  return (
    (!storyTold && splitLead(note.story).body !== "") ||
    note.good_points.length > 0 ||
    note.growth_points.length > 0 ||
    note.next_challenge !== "" ||
    (note.question ?? "") !== ""
  );
}

const names = (signals: RunSignal[]) =>
  signals.map(({ label_ja: label }) => label).join("、");

/** Outside by less than the printed digits show. */
function looksInside({ today, normal_low: low, normal_high: high }: RunSignal) {
  return (
    today != null && low != null && high != null && today >= low && today <= high
  );
}

/** "ケイデンスは範囲の外で、良い側です。" */
export function usualText(signals: RunSignal[]): string {
  const judged = signals.filter(({ status }) => status !== "insufficient");
  const outside = judged.filter(({ status }) => status === "outside");
  const bad = outside.filter(({ adverse }) => adverse);
  const good = outside.filter(({ adverse }) => !adverse);
  if (judged.length === 0) {
    return "";
  }
  const lead = "灰色の帯がいつもの範囲、点がこの日です。";
  if (outside.length === 0 && judged.length === 1) {
    return `${lead}比べられたのは${names(judged)}だけで、範囲の中です。`;
  }
  if (outside.length === 0) {
    return `${lead}比べられた${judged.length}項目は、すべて範囲の中です。`;
  }
  return [
    lead,
    bad.length > 0 ? `${names(bad)}は範囲の外で、悪い側です。` : "",
    good.length > 0 ? `${names(good)}は範囲の外で、良い側です。` : "",
    outside.some(looksInside)
      ? "数字は四捨五入しているので、範囲の端と同じに見えることがあります。"
      : "",
  ].join("");
}

/** The metrics nothing could be said about, once per reason. */
export function unjudgedText(signals: RunSignal[]): string {
  const byReason = new Map<string, RunSignal[]>();
  for (const signal of signals) {
    if (signal.status === "insufficient") {
      const reason = signal.reason ?? "比べる記録が足りない";
      byReason.set(reason, [...(byReason.get(reason) ?? []), signal]);
    }
  }
  return [...byReason]
    .map(([reason, group]) => `${names(group)}は比べていません（${reason}）。`)
    .join("");
}
