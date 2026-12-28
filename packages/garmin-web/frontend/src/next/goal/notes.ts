import type { FocusSection } from "../../utils/focusNotes";
import { sentences } from "../text";

/**
 * Reads the coach's saved notes into the shapes the page draws. A note that is
 * not written in one of them stays the prose it is: nothing is dropped, and no
 * word is added.
 */

export interface NumberedNote {
  intro: string;
  items: string[];
}

const NUMBER = /^\s*\d+[.．)）](?!\d)\s*/;

/** "1. …\n2. …" as a list; null when fewer than two lines are numbered. */
export function numberedNote(body: string): NumberedNote | null {
  const lines = body.split("\n").filter((line) => line.trim() !== "");
  const first = lines.findIndex((line) => NUMBER.test(line));
  if (lines.filter((line) => NUMBER.test(line)).length < 2) {
    return null;
  }
  const items: string[] = [];
  for (const line of lines.slice(first)) {
    if (NUMBER.test(line)) {
      items.push(line.replace(NUMBER, "").trim());
    } else {
      items[items.length - 1] += `\n${line.trim()}`;
    }
  }
  return { intro: lines.slice(0, first).join("\n"), items };
}

export interface PaceRow {
  label: string;
  pace: string;
  note: string;
}

export interface PaceNote {
  rows: PaceRow[];
  rest: string;
}

const PACE_LABELS: Record<string, string> = {
  MP: "本番ペース（MP）",
  T: "閾値（T）",
  I: "インターバル（I）",
};
const PACE = /(MP|T|I)\s*は?\s*(\d:\d{2}(?:\s*[-–〜~]\s*\d:\d{2})?)\s*\/km/g;
const BRACKETS = /（([^（）]*)）/g;

/**
 * "T 5:00/km、I 4:30/km（10kmから計算）。" as rows. A sentence that says more
 * than the paces and a bracketed note stays prose.
 */
export function paceNote(body: string): PaceNote | null {
  const rows: PaceRow[] = [];
  const rest: string[] = [];
  for (const sentence of sentences(body)) {
    const paces = [...sentence.matchAll(PACE)];
    const other = sentence
      .replace(PACE, "")
      .replace(BRACKETS, "")
      .replace(/[、。\s]/g, "");
    if (paces.length === 0 || other !== "") {
      rest.push(sentence);
      continue;
    }
    // One bracket at the end speaks for all paces before it; with more, each
    // belongs to the pace it follows.
    const notes = [...sentence.matchAll(BRACKETS)];
    const shared = notes.length === 1 && notes[0].index > (paces.at(-1)?.index ?? 0);
    rows.push(
      ...paces.map(([, kind, pace], index) => {
        const own = notes.filter(
          (note) =>
            shared ||
            (note.index > paces[index].index &&
              note.index < (paces[index + 1]?.index ?? sentence.length)),
        );
        return {
          label: PACE_LABELS[kind],
          pace: pace.replace(/\s*[-〜~]\s*/, "–"),
          note: own.map(([, text]) => text).join("、"),
        };
      }),
    );
  }
  return rows.length === 0 ? null : { rows, rest: rest.join("") };
}

const WEEK = "月火水木金土日";
const DAY = /([月火水木金土日])\s*[=＝]\s*([^／。\n]+)/g;
/** Longest text that fits a seventh of a phone in a few short lines. */
const DAY_LENGTH = 16;

export interface WeekNote {
  /** Seven days from Monday; empty where the note names none. */
  days: { day: string; text: string; hard: boolean }[];
  rest: string;
}

/** "火=質／水=ジョグ／…" as seven days; null for anything looser than that. */
export function weekNote(body: string): WeekNote | null {
  const all = sentences(body);
  const found = new Map(
    [...body.matchAll(DAY)].map(([, day, text]) => [day, text.trim()]),
  );
  const texts = [...found.values()];
  const inWeek = all.filter((sentence) => sentence.match(DAY) != null);
  // Words beside the days would be lost in the grid.
  const beside = inWeek.join("").replace(DAY, "").replace(/[／、。\s]/g, "");
  if (beside !== "" || found.size < 5 || texts.some((text) => text.length > DAY_LENGTH)) {
    return null;
  }
  return {
    days: [...WEEK].map((day) => {
      const text = found.get(day) ?? "";
      return { day, text, hard: /質|閾値|インターバル|ロング|レース/.test(text) };
    }),
    rest: all.filter((sentence) => !inWeek.includes(sentence)).join(""),
  };
}

/** Whether a section is drawn open: the rules, the paces, the week. */
export function isStructured({ body }: FocusSection): boolean {
  return (
    numberedNote(body) != null || paceNote(body) != null || weekNote(body) != null
  );
}
