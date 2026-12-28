import {
  axisLabel,
  outcomeText,
  purposeText,
} from "../../components/run/PlanCheck";
import type { PlanCheckRow, RunReport } from "../../types";
import { Caption, Fold, Prose } from "../parts";
import { capIsPartial } from "./sets";
import { durationWords } from "./words";

const OFF_WORDS: Record<string, string> = {
  off_plan: "ずれ",
  short: "不足",
  missing: "未実施",
};

/** The report's own phrasings, as this page says them. */
function ownWords(actual: string): string {
  return actual
    .replace(/^超過 0:00.*$/, "超えていない")
    .replace(/^超過 ([\d:]+)/, "$1超えた")
    .replace("（ステップで判定）", "");
}

/** "140 bpm 以下" → "140まで" */
function targetText(check: PlanCheckRow, report: RunReport): string {
  const target = check.target.replace(/\s*bpm\s*以下$/, "まで");
  const steps = check.segments ?? [];
  return check.axis === "hr_ceiling" && capIsPartial(report)
    ? `${steps.map(({ label }) => label).join("・")}で${target}`
    : target;
}

function actualText(check: PlanCheckRow, report: RunReport): string {
  const ceiling = report.plan?.hr_ceiling;
  if (check.status === "insufficient") {
    return "判定できず";
  }
  if (check.axis === "hr_ceiling" &&
    ceiling != null &&
    !capIsPartial(report)
  ) {
    return ceiling.seconds_over > 0
      ? `${durationWords(ceiling.seconds_over)}超えた（${ceiling.pct_over.toFixed(1)}%）`
      : "超えていない";
  }
  const steps = check.segments ?? [];
  const off = check.on_plan ? "" : `（${OFF_WORDS[check.status] ?? "ずれ"}）`;
  // The report writes one sentence per step here; the steps are listed below.
  if (steps.length > 1 && !check.on_plan) {
    const kept = steps.filter((step) => step.on_plan).length;
    return `${steps.length}本のうち${kept}本が目標の中`;
  }
  return `${ownWords(check.actual)}${off}`;
}

/** What the day asked for beside what was done (#1898). */
export default function Plan({ report }: { report: RunReport }) {
  const { plan, purpose, judged_share: share } = report;
  if (plan == null || plan.checks.length === 0) {
    const words = [purposeText(purpose), outcomeText(purpose)].filter(
      (part) => part != null,
    );
    return (
      <Prose>
        この日の予定はありませんでした。
        {words.length > 0 && `走り方は${words.join("、")}です。`}
      </Prose>
    );
  }
  const detailed = plan.checks.filter(
    (check) => (check.segments ?? []).length > 1,
  );
  const partial = [
    share?.hr != null && share.hr < 0.95
      ? `心拍で走った時間の${Math.round(share.hr * 100)}%`
      : null,
    share?.form != null && share.form < 0.95
      ? `走り方で${Math.round(share.form * 100)}%`
      : null,
  ].filter((part) => part != null);
  return (
    <>
      <table className="nx-table nx-plan">
        <tbody>
          {plan.checks.map((check) => (
            <tr key={check.axis}>
              <th scope="row">{axisLabel(check)}</th>
              <td>{targetText(check, report)}</td>
              <td>{actualText(check, report)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {(plan.title !== "" || partial.length > 0) && (
        <Caption>
          {plan.title !== "" && `予定は「${plan.title}」。`}
          {partial.length > 0 &&
            `止まった直後や急に上げた所を除いて見ているので、判定に使ったのは、${partial.join("、")}です。`}
        </Caption>
      )}
      {detailed.length > 0 && (
        <Fold title={`${detailed.map(axisLabel).join("・")}の内訳`}>
          {detailed.map((check) => (
            <div key={check.axis}>
              <h3>{axisLabel(check)}</h3>
              <table className="nx-table nx-plan">
                <tbody>
                  {(check.segments ?? []).map((step, at) => (
                    // eslint-disable-next-line react-x/no-array-index-key -- two steps can share an id
                    <tr key={`${step.segment_id}-${at}`}>
                      <th scope="row">{step.label}</th>
                      <td>{step.target.replace(/\s*bpm\s*以下$/, "まで")}</td>
                      <td>
                        {ownWords(step.actual)}
                        {!step.on_plan && "（ずれ）"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </Fold>
      )}
    </>
  );
}
