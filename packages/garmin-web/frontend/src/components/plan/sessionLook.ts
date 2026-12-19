import type { SessionKind } from "../../utils/planDay";

/**
 * The colour of a session is its type, never its outcome (#1761): a long run
 * is accent, a quality session purple, a race ink. The 注意 / 悪 tints stay out
 * of the calendar, because a rest day or a changed session is not a warning.
 */
export const SESSION_FILL: Record<SessionKind, string> = {
  easy: "",
  other: "",
  long: "bg-accent-tint",
  quality: "bg-quality-tint",
  race: "bg-ink text-paper",
};

export const SESSION_NAME: Record<SessionKind, string> = {
  easy: "text-ink",
  other: "text-ink",
  long: "text-accent",
  quality: "text-quality",
  race: "text-paper",
};
