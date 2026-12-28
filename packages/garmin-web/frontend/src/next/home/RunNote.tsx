import type { ActivitySummary } from "../../types";
import { Prose } from "../parts";
import { sentence } from "../week/sessions";

/** The report's plan label, as a sentence that stands on its own. */
const PLAN_TEXT: Record<string, string> = {
  処方どおり: "計画どおりに走れました。",
  一部ずれ: "計画とは一部ずれがありました。",
  ずれあり: "計画とはずれがありました。",
  処方なし: "計画に無いランです。",
};

/** Against the plan, what left the usual range, and the coach's first sentence. */
export default function RunNote({ run }: { run: ActivitySummary }) {
  const { plan_label: plan, flag_labels: flags, story_lead: story } = run;
  const facts = [
    ...(plan != null ? [PLAN_TEXT[plan] ?? sentence(plan)] : []),
    ...(flags.length > 0 ? [`${flags.join("、")}です。`] : []),
  ].join("");
  return (
    <>
      {facts !== "" && <Prose>{facts}</Prose>}
      {story != null && story !== "" && <Prose>{sentence(story)}</Prose>}
    </>
  );
}
