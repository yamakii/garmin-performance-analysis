import { humanizeKey } from "../../utils/format";

const FIELDS: Record<string, string> = {
  key_strengths: "良かった点",
  improvement_areas: "伸ばせる点",
  next_action: "次にすること",
  recommendations: "改善のポイント",
  warmup_evaluation: "ウォームアップ",
  run_evaluation: "メイン",
  recovery_evaluation: "リカバリー",
  cooldown_evaluation: "クールダウン",
  evaluation_criteria: "見た基準",
  form_trend: "フォームの傾向",
  evaluation: "心拍の効率",
};

/** Keys whose text is the section itself and needs no name of its own. */
const OPEN_FIELDS = new Set([
  "summary",
  "highlights",
  "efficiency",
  "environmental",
]);
/** Grades and bookkeeping: a single run is not scored (analysis-standards §3). */
const LEFT_OUT = new Set([
  "metadata",
  "star_rating_breakdown",
  "integrated_score",
  "prescription_verdict",
  "next_run_target",
]);

/** Without the "(★★★★☆ 4.2/5.0)" the old analysts graded their text with. */
export function ungraded(text: string): string {
  return text
    .replace(/\s*[(（][^()（）]*[\u2605\u2606][^()（）]*[)）]/g, "")
    .trim();
}

interface Passage {
  key: string;
  name: string | null;
  text: string;
}

export function passages(data: Record<string, unknown>): Passage[] {
  return Object.entries(data).flatMap(([key, value]): Passage[] => {
    if (LEFT_OUT.has(key)) {
      return [];
    }
    const name = OPEN_FIELDS.has(key)
      ? null
      : (FIELDS[key] ??
        /^split_(\d+)$/.exec(key)?.[1].concat("本目のラップ") ??
        humanizeKey(key));
    if (typeof value === "string") {
      return value.trim() === "" ? [] : [{ key, name, text: ungraded(value) }];
    }
    if (Array.isArray(value)) {
      const lines = value.filter((item) => typeof item === "string");
      return lines.length === 0
        ? []
        : [
            {
              key,
              name,
              text: lines.map((line) => `- ${ungraded(line)}`).join("\n"),
            },
          ];
    }
    return value != null && typeof value === "object"
      ? passages(value as Record<string, unknown>)
      : [];
  });
}
