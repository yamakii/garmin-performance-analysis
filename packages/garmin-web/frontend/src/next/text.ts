/** Cuts saved prose at its sentences; the words stay as they are. */

/** Sentences of a text; a full stop inside brackets does not end one. */
export function sentences(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  [...text].reduce((at, char) => {
    const next = at + char.length;
    if (char === "（" || char === "(") {
      depth += 1;
    } else if (char === "）" || char === ")") {
      depth = Math.max(0, depth - 1);
    } else if (char === "\n" || (char === "。" && depth === 0)) {
      parts.push(text.slice(from, next));
      from = next;
    }
    return next;
  }, 0);
  parts.push(text.slice(from));
  return parts.map((part) => part.trim()).filter((part) => part !== "");
}

/** A long text cut after a sentence, and what is left; "" when it is short. */
export function cutText(text: string, limit: number): [string, string] {
  if (text.length <= limit * 1.4) {
    return [text, ""];
  }
  let end = 0;
  for (const sentence of sentences(text)) {
    const next = text.indexOf(sentence, end) + sentence.length;
    if (end > 0 && next > limit) {
      break;
    }
    end = next;
  }
  return [text.slice(0, end).trim(), text.slice(end).trim()];
}

/**
 * Where a Japanese phrase may break in a narrow column: before a katakana,
 * kanji or number that follows hiragana, and between a word and a number.
 */
export function chunks(text: string): string[] {
  return text.split(
    /(?<=[ぁ-ん])(?=[ァ-ヶ一-龠0-9])|(?<=[ァ-ヶー一-龠])(?=[0-9])/,
  );
}
