import type { EasyPacePoint } from "../../api/trends";
import type { Change, IntensityBar, VolumeWeek } from "../../pages/trends/performanceSeries";
import {
  monthlyPaces,
  paceMonthsBefore,
} from "../../pages/trends/performanceSeries";
import type {
  ActivitySummary,
  DurabilityActivity,
  WeightEconomyCoupling,
} from "../../types";
import { formatDuration, formatPaceValue } from "../../utils/format";
import { formatSigned } from "../../utils/formatNumber";
import { compareRaceTimes, raceTime } from "../../utils/raceTime";
import { EASY_PACE_MOVE_PCT, VDOT_MOVE } from "../../utils/verdict";
import { longDate } from "../dates";
import { columnName, type MonthAxis } from "./axis";
import { FADE_LINE_PCT, hasFaded, isReference } from "./series";

/**
 * The paragraphs of the page, made from the records alone (#1899). They say
 * what moved and against when, and name no cause.
 */

/** Did the pace at one heart rate move by more than two months wander? */
function paceMoved(from: number, to: number): boolean {
  return Math.abs(from / to - 1) * 100 > EASY_PACE_MOVE_PCT;
}

/** This month's pace against half a year and a year ago. */
export function paceSentence(points: EasyPacePoint[]): string {
  const months = monthlyPaces(points);
  const now = months[months.length - 1];
  if (now == null) {
    return "";
  }
  const month = columnName(now.month);
  const earlier = [
    { word: "半年前", then: paceMonthsBefore(months, now.month, 6) },
    { word: "1年前", then: paceMonthsBefore(months, now.month, 12) },
  ].flatMap(({ word, then }) => {
    if (then == null) {
      return [];
    }
    const seconds = Math.round(Math.abs(then.pace - now.pace));
    const name = `${word}の${columnName(then.month)}（${formatPaceValue(then.pace)}）`;
    return [
      paceMoved(then.pace, now.pace)
        ? `${name}より1kmあたり${seconds}秒${now.pace < then.pace ? "速く" : "遅く"}なっています。`
        : `${name}とほぼ同じです。`,
    ];
  });
  return earlier.length === 0
    ? ""
    : `同じ心拍で走ったペースは、${month}は${earlier.join("")}`;
}

/** The fastest month on record: what "now" stands against over all years. */
export function fastestMonthSentence(points: EasyPacePoint[]): string {
  const months = monthlyPaces(points);
  if (months.length < 2) {
    return "";
  }
  const { month, pace } = months.reduce((a, b) => (b.pace < a.pace ? b : a));
  return `記録の中でいちばん速かった月は、${month.slice(0, 4)}年${columnName(month)}の${formatPaceValue(pace)}です。`;
}

/** What the last four weeks did to both measures. */
export function fourWeekSentence(vdot: Change | null, pace: Change | null): string {
  const parts: string[] = [];
  if (vdot != null) {
    const to = vdot.to.toFixed(1);
    parts.push(
      Math.abs(vdot.to - vdot.from) <= VDOT_MOVE
        ? `VDOTは${to}でほぼ同じ`
        : `VDOTが${vdot.from.toFixed(1)}から${to}に${vdot.to > vdot.from ? "上がり" : "下がり"}`,
    );
  }
  if (pace != null) {
    const seconds = Math.round(Math.abs(pace.to - pace.from));
    parts.push(
      paceMoved(pace.from, pace.to)
        ? `心拍140のペースは${seconds}秒${pace.to < pace.from ? "速く" : "遅く"}なりました`
        : "心拍140のペースはほぼ同じです",
    );
  }
  if (parts.length === 0) {
    return "";
  }
  const text = `直近の4週では、${parts.join("、")}`;
  return pace != null
    ? `${text}。`
    : `${text.replace(/り$/, "りました").replace(/同じ$/, "同じです")}。`;
}

/** "19分13秒" */
function secondsText(total: number): string {
  const minutes = Math.floor(total / 60);
  const seconds = Math.round(total % 60);
  return `${minutes > 0 ? `${minutes}分` : ""}${seconds > 0 ? `${seconds}秒` : ""}`;
}

/**
 * The latest race that was also run before, by name and distance: the same
 * course answers "faster?" more directly than any estimate.
 */
export function raceSentence(runs: ActivitySummary[]): string {
  const races = runs
    .filter((run) => run.race_name != null)
    .sort((a, b) => b.activity_date.localeCompare(a.activity_date));
  for (const [index, race] of races.entries()) {
    const before = races.slice(index + 1).find(
      (other) =>
        other.race_name === race.race_name &&
        Math.abs((other.total_distance_km ?? 0) - (race.total_distance_km ?? 0)) < 1,
    );
    if (before == null) {
      continue;
    }
    const times = [before, race].map((run) => ({
      official: run,
      watch: run.total_time_seconds,
    }));
    const gap = compareRaceTimes(times[1], times[0]);
    if (gap == null) {
      continue;
    }
    // Both times of the one kind the comparison took, or they are not one.
    const [then, now] = times.map(({ official, watch }) =>
      gap.byWatch ? raceTime({}, watch) : raceTime(official, watch),
    );
    if (then == null || now == null) {
      continue;
    }
    const date = (run: ActivitySummary) =>
      `${run.activity_date.slice(0, 4)}年${Number(run.activity_date.slice(5, 7))}月`;
    const marked = ({ seconds, mark }: typeof now) =>
      `${formatDuration(seconds)}${mark == null ? "" : `（${mark}）`}`;
    const moved =
      gap.gap === 0
        ? "と同じ"
        : `より${secondsText(Math.abs(gap.gap))}${gap.gap < 0 ? "速い" : "遅い"}`;
    return `${date(race)}の${race.race_name}は、${date(before)}の${marked(then)}${moved}${marked(now)}でした。`;
  }
  return "";
}

/** How much, and how much of it easily. */
export function trainingSentence({
  axis,
  weeks,
  km,
  bars,
}: {
  axis: MonthAxis;
  weeks: VolumeWeek[];
  /** Kilometres of every column. */
  km: number[];
  bars: IntensityBar[];
}): string {
  const text: string[] = [];
  const mean = weeks.filter((week) => week.mean != null).at(-1)?.mean;
  const current = weeks[weeks.length - 1];
  if (mean != null) {
    text.push(
      `終わった4週は、週に平均${mean.toFixed(1)}km走りました。今週はここまで${current.km.toFixed(1)}kmです。`,
    );
  }
  const most = km.indexOf(Math.max(...km));
  if (km.length > 0 && km[most] > 0) {
    text.push(
      `この期間でいちばん走ったのは${columnName(axis.columns[most].key)}で、${km[most].toFixed(0)}kmです。`,
    );
  }
  const run = bars.filter((bar) => bar.easyPct != null);
  const latest = run[run.length - 1];
  const before = run[run.length - 2];
  if (latest != null) {
    const ongoing = axis.today.startsWith(latest.key);
    text.push(
      `ゆっくり走った時間（Z2まで）は、${columnName(latest.key)}は${ongoing ? "ここまで" : ""}${latest.easyPct?.toFixed(0)}%${
        before == null
          ? ""
          : `、${columnName(before.key)}は${before.easyPct?.toFixed(0)}%`
      }です。`,
    );
  }
  return text.join("");
}

/** How the long runs held, and how the longest and the latest did. */
export function fadeSentence(
  runs: DurabilityActivity[],
  names: Map<string, string>,
): string {
  const judged = runs.filter((run) => !isReference(run));
  if (judged.length === 0) {
    return "";
  }
  const faded = judged.filter(hasFaded).length;
  const longest = judged.reduce((a, b) => (b.distance_km > a.distance_km ? b : a));
  const latest = judged[judged.length - 1];
  const name = (run: DurabilityActivity) =>
    `${longDate(run.activity_date)}の${names.get(run.activity_date.slice(0, 10)) ?? ""}${run.distance_km.toFixed(1)}km`;
  return [
    `10km以上走った${judged.length}本のうち、後半の落ちが${FADE_LINE_PCT}%を超えたのは${faded}本です。`,
    `いちばん長い${name(longest)}は${formatSigned(longest.decoupling_pct)}%`,
    latest === longest
      ? "でした。"
      : `、直近の${name(latest)}は${formatSigned(latest.decoupling_pct)}%でした。`,
  ].join("");
}

/** p-value under which the weight association is worth naming. */
const WEIGHT_P = 0.05;

/** What the fitted model says about weight; empty when there is no model. */
export function weightSentence(data: WeightEconomyCoupling | null): string {
  const model = data?.model;
  if (model == null) {
    return "";
  }
  if (model.weight.p_value >= WEIGHT_P || model.collinearity_flag) {
    return "体重と心拍140のペースの関係は、この1年の記録でははっきりしません。";
  }
  return model.weight.coef < 0
    ? "この1年は、体重が軽い時期ほど同じ心拍で速く走れています。体重だけの効果とは限りません。"
    : "この1年は、体重が軽い時期に速くなる関係は見られません。";
}
