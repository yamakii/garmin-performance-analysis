import { useRunReport } from "../../api/hooks";
import { axisLabel } from "../../components/run/PlanCheck";
import type { ActivitySummary, PlanCheckRow, RunReport } from "../../types";
import { Prose } from "../parts";
import { sentence } from "../week/sessions";

/** The report's plan label, as a sentence that stands on its own. */
const PLAN_TEXT: Record<string, string> = {
  処方どおり: "計画どおりに走れました。",
  一部ずれ: "計画とは一部ずれがありました。",
  ずれあり: "計画とはずれがありました。",
  処方なし: "計画に無いランです。",
};

const OFF_LABELS = new Set(["一部ずれ", "ずれあり"]);

/** "量（8.0kmの予定で10.2km）" / "心拍の上限（3分20秒超えた）" / "強度" */
function offText(check: PlanCheckRow): string {
  const name = axisLabel(check);
  if (check.axis === "volume") {
    const actual = check.actual.replace(/（.*$/, "");
    return actual === "-" ? name : `${name}（${check.target}の予定で${actual}）`;
  }
  const over = /^超過 (?:(\d+):)?(\d+):(\d+)/.exec(check.actual);
  if (over != null) {
    const [, hours, minutes, seconds] = over;
    const length = [
      hours != null ? `${Number(hours)}時間` : "",
      Number(minutes) > 0 ? `${Number(minutes)}分` : "",
      Number(seconds) > 0 ? `${Number(seconds)}秒` : "",
    ].join("");
    return `${name}（${length}超えた）`;
  }
  return name;
}

/** What was off the plan; null when the report does not say. */
function offSentence(report: RunReport | undefined): string | null {
  // A check that could not be judged is not on plan, and not off it either.
  const off = (report?.plan?.checks ?? []).filter(
    ({ status }) => status !== "on_plan" && status !== "insufficient",
  );
  if (off.length === 0) {
    return null;
  }
  return off.some(({ axis }) => axis === "rest")
    ? "計画では休む日でした。"
    : `計画と違ったのは、${off.map(offText).join("と")}です。`;
}

/** Against the plan, what left the usual range, and the coach's first sentence. */
export default function RunNote({ run }: { run: ActivitySummary }) {
  const { plan_label: plan, flag_labels: flags, story_lead: story } = run;
  const isOff = plan != null && OFF_LABELS.has(plan);
  const { data: report } = useRunReport(
    isOff || flags.length > 0 ? run.activity_id : undefined,
  );
  // The list also names scenes ("本編 1–2 km"), which say nothing by
  // themselves; the run page tells them. Without the report the two cannot be
  // told apart.
  const scenes = new Set(report?.moments.map(({ label_ja }) => label_ja));
  const readings =
    report == null ? [] : flags.filter((label) => !scenes.has(label));
  const facts = [
    ...(plan != null
      ? [(isOff ? offSentence(report) : null) ?? PLAN_TEXT[plan] ?? sentence(plan)]
      : []),
    ...(readings.length > 0 ? [`${readings.join("、")}です。`] : []),
  ].join("");
  return (
    <>
      {facts !== "" && <Prose>{facts}</Prose>}
      {story != null && story !== "" && <Prose>{sentence(story)}</Prose>}
    </>
  );
}
