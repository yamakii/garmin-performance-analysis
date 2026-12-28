import type { ActivitySummary } from "../../types";
import { runKind } from "../../utils/runKind";
import { addDays, daysBetween, shortDate } from "../dates";
import { round, textWidth, type Scale } from "../figure/scale";
import { wholeKm } from "../km";

/** The bars of the distance figure and where their labels fit. */

export type Tone = "race" | "hard" | "soft";

/** The marks of the plan: a race, a long run or hard session, the rest. */
export function toneOf(run: ActivitySummary): Tone {
  const kind = runKind(run);
  return kind === "race" ? "race" : kind === "easy" || kind === "other" ? "soft" : "hard";
}

/** One day, or one month, that was run. */
export interface Bar {
  /** YYYY-MM-DD or YYYY-MM. */
  key: string;
  /** Its place on the axis, counted in days or months. */
  slot: number;
  km: number;
  runs: ActivitySummary[];
}

export function slotOf(key: string, from: string, byMonth: boolean): number {
  if (!byMonth) {
    return daysBetween(from, key);
  }
  const months = (iso: string) =>
    Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7));
  return months(key) - months(from);
}

/** Bars from the oldest to the latest; `runs` come latest first. */
export function barsOf(
  runs: ActivitySummary[],
  from: string,
  byMonth: boolean,
): Bar[] {
  const bars = new Map<string, Bar>();
  for (const run of [...runs].reverse()) {
    const key = run.activity_date.slice(0, byMonth ? 7 : 10);
    const bar = bars.get(key) ?? {
      key,
      slot: slotOf(key, from, byMonth),
      km: 0,
      runs: [],
    };
    bar.km += run.total_distance_km ?? 0;
    bar.runs.push(run);
    bars.set(key, bar);
  }
  return [...bars.values()];
}

/** Distance per tone, from the axis up: what the bar is stacked from. */
export function stackOf(bar: Bar): { tone: Tone; from: number; to: number }[] {
  let from = 0;
  return (["race", "hard", "soft"] as const).flatMap((tone) => {
    const km = bar.runs
      .filter((run) => toneOf(run) === tone)
      .reduce((sum, run) => sum + (run.total_distance_km ?? 0), 0);
    const part = { tone, from, to: from + km };
    from += km;
    return km > 0 ? [part] : [];
  });
}

/**
 * The bars worth a number: all of them while they are few, over months of days
 * the ones that were a race or hard, over years the best month of each.
 */
export function worthLabel(bars: Bar[], byMonth: boolean, slots: number) {
  return (bar: Bar): boolean => {
    if (slots <= (byMonth ? 12 : 28)) {
      return true;
    }
    return byMonth
      ? bars.every(
          (other) =>
            other.key.slice(0, 4) !== bar.key.slice(0, 4) || other.km <= bar.km,
        )
      : bar.runs.some((run) => toneOf(run) !== "soft");
  };
}

export interface BarLabel {
  key: string;
  text: string;
  x: number;
  y: number;
}

const LABEL_SIZE = 12;

/** "見本ハーフ" of "見本ハーフ（春）". */
export function shortName(name: string): string {
  return name.replace(/（.*$/, "");
}

/**
 * The numbers that fit above their bars: races first, then the longest. One
 * that would touch another number or a taller bar is left to the press.
 */
export function labelsOf(
  bars: Bar[],
  {
    x,
    y,
    barWidth,
    width,
    wants,
  }: {
    x: (slot: number) => number;
    y: Scale;
    barWidth: number;
    width: number;
    /** Which bars ask for a number. */
    wants: (bar: Bar) => boolean;
  },
): BarLabel[] {
  const boxes = bars.map((bar) => ({
    key: bar.key,
    left: x(bar.slot) - barWidth / 2,
    right: x(bar.slot) + barWidth / 2,
    top: y(bar.km),
    bottom: Infinity,
  }));
  const raceOf = (bar: Bar) => bar.runs.find((run) => run.race_name != null);
  const labels: BarLabel[] = [];
  const candidates = bars
    .filter(wants)
    .sort(
      (a, b) =>
        Number(raceOf(b) != null) - Number(raceOf(a) != null) || b.km - a.km,
    );
  for (const bar of candidates) {
    const number = String(wholeKm(bar.km));
    const race = bar.key.length === 10 ? raceOf(bar)?.race_name : null;
    const texts = [
      ...(race != null ? [`${shortName(race)} ${number}`] : []),
      number,
    ];
    for (const text of texts) {
      const half = textWidth(text, LABEL_SIZE) / 2;
      const centre = Math.min(width - half, Math.max(half, x(bar.slot)));
      const base = y(bar.km) - 5;
      const box = {
        key: bar.key,
        left: centre - half,
        right: centre + half,
        top: base - LABEL_SIZE + 2,
        bottom: base,
      };
      const hit = boxes.some(
        (other) =>
          other.key !== bar.key &&
          other.left < box.right + 1 &&
          other.right > box.left - 1 &&
          other.top < box.bottom &&
          other.bottom > box.top,
      );
      if (!hit) {
        boxes.push(box);
        labels.push({ key: bar.key, text, x: round(centre), y: round(base) });
        break;
      }
    }
  }
  return labels;
}

/** Marks under the axis: weeks, months or years, as many as have room. */
export function ticksOf(
  from: string,
  slots: number,
  byMonth: boolean,
  slotWidth: number,
): { slot: number; label: string }[] {
  const all = Array.from({ length: slots }, (_, slot) => {
    if (!byMonth) {
      const day = addDays(from, slot);
      return slots <= 28
        ? slot % 7 === 0
          ? { slot, label: shortDate(day) }
          : null
        : day.endsWith("-01")
          ? { slot, label: `${Number(day.slice(5, 7))}月` }
          : null;
    }
    const month = Number(from.slice(5, 7)) - 1 + slot;
    const year = Number(from.slice(0, 4)) + Math.floor(month / 12);
    if (slots <= 12) {
      return { slot, label: `${(month % 12) + 1}月` };
    }
    return month % 12 === 0 || slot === 0 ? { slot, label: String(year) } : null;
  }).filter((tick) => tick != null);
  const room = (label: string) => textWidth(label, 12) + 3;
  let free = -Infinity;
  return all.filter(({ slot, label }, index) => {
    const left = slot * slotWidth;
    // A first year or month cut short gives its place to the whole one.
    const cutShort =
      index === 0 &&
      all.length > 1 &&
      all[1].slot * slotWidth < left + room(label);
    if (left < free || cutShort) {
      return false;
    }
    free = left + room(label);
    return true;
  });
}
