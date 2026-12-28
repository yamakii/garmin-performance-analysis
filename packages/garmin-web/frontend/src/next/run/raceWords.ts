import type { ActivitySummary } from "../../types";
import { timeDifference } from "../../utils/raceDay";
import { compareRaceTimes, type RaceTimes } from "../../utils/raceTime";

/** "より1分10秒速い" */
export function gapWords(seconds: number): string {
  const gap = Math.round(seconds);
  return gap === 0
    ? "と同じ"
    : `より${timeDifference(gap)}${gap < 0 ? "速い" : "遅い"}`;
}

/**
 * What the time is among the athlete's own: "記録にある同じ距離の中でいちばん
 * 速く、前回のレース（2025年3月30日）より2分10秒速いです。" Fastest is said only when
 * every earlier run at the distance can be compared and was slower.
 */
export function amongOwn(
  runs: ActivitySummary[],
  times: RaceTimes,
): string | null {
  const against = (run: ActivitySummary) =>
    compareRaceTimes(times, { official: run, watch: run.total_time_seconds });
  const fastest =
    runs.length > 0 && runs.every((run) => (against(run)?.gap ?? 0) < 0);
  const last = runs.find((run) => run.race_name != null);
  const compared = last == null ? null : against(last);
  const best = "記録にある同じ距離の中でいちばん速";
  if (last == null || compared == null) {
    return fastest ? `${best}いタイムです。` : null;
  }
  const [year, month, day] = last.activity_date.slice(0, 10).split("-");
  const date = `${year}年${Number(month)}月${Number(day)}日`;
  return [
    fastest ? `${best}く、` : "",
    `前回のレース（${date}）${gapWords(compared.gap)}です`,
    compared.byWatch ? "（時計どうし）" : "",
    "。",
  ].join("");
}
