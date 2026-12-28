import type { AcwrCurrent } from "../../types";
import { longDate } from "../dates";
import {
  daysOutAt,
  STREAK_DAYS,
  streaks, 
  type MetricReading,
} from "./reading";

/**
 * The paragraph under the large numbers, made from the records alone (#1895).
 *
 * It answers what the numbers cannot: is this only today, or has it been going
 * on. It names no cause; that is the coach's to say.
 */

/** ACWR range the load is meant to stay in, and where it becomes high risk. */
export const LOAD_BAND: [number, number] = [0.8, 1.3];
const LOAD_HIGH_RISK = 1.5;

/** "安静時心拍と準備度" / "安静時心拍、HRV、準備度" */
function list(readings: MetricReading[]): string {
  return readings
    .map((reading) => reading.label)
    .join(readings.length > 2 ? "、" : "と");
}

interface Input {
  dates: string[];
  readings: MetricReading[];
  load: AcwrCurrent | null;
  /** What was run the day before, in km. */
  kmDayBefore: number;
  /** Days in a row under Garmin's own HRV range, which differs from ours. */
  garminHrvDays: number;
  bodyBattery: number | null;
  /** False when this morning's record has not arrived yet. */
  isToday: boolean;
}

export interface ConditionText {
  /** The readings of the morning, and since when. */
  body: string;
  /** The load, when it is above its limit; empty otherwise. */
  load: string;
}

export function conditionSentences({
  dates,
  readings,
  load,
  kmDayBefore,
  garminHrvDays,
  bodyBattery,
  isToday,
}: Input): ConditionText {
  const morning = isToday ? "今朝" : "この朝";
  const day = isToday ? "今日" : "この日";
  const dayBefore = isToday ? "昨日" : "前の日";
  const last = dates.length - 1;

  const missing = readings.filter((reading) => reading.latest == null);
  const judged = readings.filter(
    (reading) => reading.latest != null && reading.band != null,
  );
  const out = judged.filter((reading) => reading.out[last]);
  const usual = judged.filter((reading) => !reading.out[last]);
  const text: string[] = [];

  if (!isToday) {
    text.push("今朝の記録はまだ届いていません。");
  }
  if (kmDayBefore > 0) {
    text.push(`${dayBefore}は${kmDayBefore.toFixed(1)}km走りました。`);
  }

  if (out.length > 0) {
    text.push(`${morning}は${list(out)}が、いつもの範囲を外れています。`);
    text.push(...durations(out, last, day, dayBefore));
    text.push(...earlierStreak(out, dates));
  } else if (judged.length > 0) {
    text.push(
      judged.length > 1
        ? `${morning}は${list(judged)}が、${judged.length > 2 ? "どれも" : "どちらも"}いつもの範囲です。`
        : `${morning}の${judged[0].label}は、いつもの範囲です。`,
    );
    text.push(...endedStreaks(judged, last, dayBefore));
  }
  if (missing.length > 0) {
    text.push(`${list(missing)}は${morning}の記録がありません。`);
  }

  // Said only when our own range calls the HRV usual: otherwise two counts of
  // the same thing stand side by side.
  if (garminHrvDays > 0 && usual.some((reading) => reading.key === "hrv")) {
    text.push(
      `HRVはGarminの出す範囲で見ると、${garminHrvDays}日続けて低めです。`,
    );
  }
  if (bodyBattery != null) {
    text.push(`ボディバッテリーは${bodyBattery}まで戻りました。`);
  }

  let loadText = "";
  if (load?.acwr != null && load.acwr > LOAD_BAND[1]) {
    const limit =
      load.acwr >= LOAD_HIGH_RISK
        ? `けがの危険が高まる目安の${LOAD_HIGH_RISK}`
        : `目安の上限の${LOAD_BAND[1]}`;
    loadText = `負荷（ACWR）は${load.acwr.toFixed(2)}で、${limit}を超えています。`;
  }
  return { body: text.join(""), load: loadText };
}

function durations(
  out: MetricReading[],
  last: number,
  day: string,
  dayBefore: string,
): string[] {
  const lengths = out.map((reading) => daysOutAt(reading.out, last));
  // A first day after a day nobody recorded may not be the first.
  const unknown = out.filter(
    (reading, index) =>
      lengths[index] === 1 && last > 0 && reading.values[last - 1] == null,
  );
  const first = out.filter(
    (reading, index) => lengths[index] === 1 && !unknown.includes(reading),
  );
  const text = [...new Set(lengths)]
    .filter((length) => length > 1)
    .map(
      (length) =>
        `${list(out.filter((_, index) => lengths[index] === length))}は${length}日続けて外れています。`,
    );
  if (first.length > 0) {
    const who =
      first.length < out.length
        ? `${list(first)}は`
        : first.length === 1
          ? ""
          : first.length === 2
            ? "どちらも"
            : "どれも";
    text.push(`${who}${day}が1日目です。`);
  }
  if (unknown.length > 0) {
    text.push(
      `${list(unknown)}は${dayBefore}の記録が無く、続いているかは分かりません。`,
    );
  }
  return text;
}

/**
 * The last time one of them stayed out for days, for comparison. Only while
 * this one is short: a streak that is already long speaks for itself.
 */
function earlierStreak(out: MetricReading[], dates: string[]): string[] {
  const last = dates.length - 1;
  const before = out
    .filter((reading) => daysOutAt(reading.out, last) < STREAK_DAYS)
    .flatMap((reading) =>
      streaks(reading.out)
        .filter(
          ({ start, days }) => days >= STREAK_DAYS && start + days <= last,
        )
        .map((streak) => ({ ...streak, label: reading.label })),
    )
    .sort((a, b) => b.start + b.days - (a.start + a.days))[0];
  return before == null
    ? []
    : [
        `前に${before.label}が${STREAK_DAYS}日以上続けて外れたのは、${longDate(dates[before.start])}からの${before.days}日間です。`,
      ];
}

/** A morning back in range says so when the days before it were not. */
function endedStreaks(
  usual: MetricReading[],
  last: number,
  dayBefore: string,
): string[] {
  return usual.flatMap((reading) => {
    const days = last > 0 ? daysOutAt(reading.out, last - 1) : 0;
    return days >= STREAK_DAYS
      ? [`${reading.label}は${dayBefore}まで${days}日続けて外れていました。`]
      : [];
  });
}
