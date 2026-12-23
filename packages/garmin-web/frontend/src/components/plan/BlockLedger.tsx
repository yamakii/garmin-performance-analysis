import type { JSX } from "react";
import type { LadderStep, TrainingBlockDetail } from "../../types";
import { formatNumber } from "../../utils/formatNumber";
import { phaseLabel, shortDate } from "../../utils/planLabels";
import { weekRowLabel } from "../../utils/week";
import Disclosure from "../Disclosure";

const DAY_MS = 86_400_000;

/** What a ladder step does to the long run. Unknown kinds show verbatim. */
const STEP_KIND_LABEL: Record<string, string> = {
  build: "伸ばす",
  hold: "維持",
  cutback: "カットバック",
  taper: "テーパー",
  race: "レース",
};

function utcDay(iso: string | null | undefined): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return match != null
    ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : null;
}

function covers(block: TrainingBlockDetail, todayIso: string): boolean {
  return (
    (block.start_date ?? "") <= todayIso &&
    todayIso <= (block.end_date ?? "9999-12-31")
  );
}

function isOver(block: TrainingBlockDetail, todayIso: string): boolean {
  return (block.end_date ?? "9999-12-31") < todayIso;
}

/** "12/21〜1/24" */
function range(block: TrainingBlockDetail): string {
  const from = block.start_date != null ? shortDate(block.start_date) : "";
  const to = block.end_date != null ? shortDate(block.end_date) : "";
  return from === "" && to === "" ? "" : `${from}〜${to}`;
}

/** "1/5週" — where today sits in the block, null when it has no dates. */
function weekOfBlock(
  block: TrainingBlockDetail,
  todayIso: string,
): string | null {
  const start = utcDay(block.start_date);
  const end = utcDay(block.end_date);
  const today = utcDay(todayIso);
  if (start == null || end == null || today == null) {
    return null;
  }
  const index = Math.floor((today - start) / DAY_MS / 7) + 1;
  const total = Math.max(1, Math.ceil((end - start + DAY_MS) / DAY_MS / 7));
  return `${index}/${total}週`;
}

/** "30km" / "40分" — the step's target, whichever it is set in. */
function stepTarget(step: LadderStep): string {
  if (step.target_km != null) {
    return `${formatNumber(step.target_km, 1)}km`;
  }
  if (step.target_minutes != null) {
    return `${step.target_minutes}分`;
  }
  return "-";
}

function isStepWeek(step: LadderStep, todayIso: string): boolean {
  const start = utcDay(step.week_start);
  const today = utcDay(todayIso);
  return (
    start != null &&
    today != null &&
    start <= today &&
    today < start + 7 * DAY_MS
  );
}

function Ladder({
  steps,
  todayIso,
}: {
  steps: LadderStep[];
  todayIso: string;
}): JSX.Element {
  return (
    <ul aria-label="ロングの段" className="border-t border-hairline">
      {steps.map((step) => {
        const current = isStepWeek(step, todayIso);
        const kind =
          step.kind != null ? (STEP_KIND_LABEL[step.kind] ?? step.kind) : null;
        return (
          <li
            key={`${step.week_start ?? ""}:${stepTarget(step)}:${step.kind ?? ""}`}
            aria-current={current ? "date" : undefined}
            className={`grid grid-cols-[64px_56px_minmax(0,1fr)] items-baseline gap-x-2 border-b border-hairline px-1 py-1.5 text-[13px] ${
              current ? "bg-well font-bold" : ""
            }`}
          >
            <span className="font-mono text-ink-muted">
              {step.week_start != null ? weekRowLabel(step.week_start) : ""}
            </span>
            <span className="font-mono text-ink">{stepTarget(step)}</span>
            <span className="text-ink-soft">
              {[
                kind,
                step.hr_ceiling != null ? `HR${step.hr_ceiling}以下` : null,
              ]
                .filter((part) => part != null)
                .join(" · ")}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** One block on its line; the one covering today opens to purpose and ladder. */
function BlockItem({
  block,
  todayIso,
}: {
  block: TrainingBlockDetail;
  todayIso: string;
}): JSX.Element {
  const current = covers(block, todayIso);
  const over = isOver(block, todayIso);
  const phase = `${phaseLabel(block.phase)}期`;
  const title = block.title ?? "";
  const position = current ? weekOfBlock(block, todayIso) : null;
  const details = [
    range(block),
    block.quality_sessions_per_week != null
      ? `ポイント練 週${block.quality_sessions_per_week}`
      : "",
    block.weight_mode != null && block.weight_mode !== ""
      ? `体重 ${block.weight_mode}`
      : "",
  ].filter((part) => part !== "");
  const ladder = block.long_run_ladder ?? [];
  return (
    <li
      aria-label={`${phase} ${title}`.trim()}
      aria-current={current ? "true" : undefined}
      className={`flex flex-col gap-1.5 border-b border-hairline py-3 ${
        current
          ? "border-l-4 border-l-accent bg-accent-tint px-3"
          : over
            ? "px-1 text-ink-muted"
            : "px-1 text-ink"
      }`}
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <strong className="text-[15px]">{phase}</strong>
        {position != null && (
          <span className="font-mono text-xs font-bold text-accent">
            いまここ · {position}
          </span>
        )}
        <span className="font-mono text-xs text-ink-muted">
          {details.join(" · ")}
        </span>
      </div>
      {title !== "" && (
        <p
          className={`leading-snug ${current ? "text-base font-bold text-ink" : "text-[13px]"}`}
        >
          {title}
        </p>
      )}
      {current && block.purpose != null && block.purpose !== "" && (
        <p className="text-[14px] leading-[1.7] text-ink-soft">
          {block.purpose}
        </p>
      )}
      {current && ladder.length > 0 && (
        <Ladder steps={ladder} todayIso={todayIso} />
      )}
    </li>
  );
}

/**
 * The season's blocks, in order (#1805): the long-term plan the calendar sits
 * in. Every block is one line (phase, title, dates); the block covering today
 * opens up to its purpose and its long-run ladder, since that is the part of
 * the plan a reader acts on this week. Blocks that are over are folded into
 * one line, so the plan starts at the block being run (#1835).
 *
 * Shown at every width: below md the month grid, which heads its weeks with
 * the phases, gives way to a small month that has no room for them.
 */
export default function BlockLedger({
  blocks,
  todayIso,
}: {
  blocks: TrainingBlockDetail[];
  todayIso: string;
}): JSX.Element | null {
  if (blocks.length === 0) {
    return null;
  }
  const over = blocks.filter((block) => isOver(block, todayIso));
  const ahead = blocks.filter((block) => !isOver(block, todayIso));
  const items = (list: TrainingBlockDetail[]) =>
    list.map((block) => (
      <BlockItem key={block.block_id} block={block} todayIso={todayIso} />
    ));
  return (
    <div className="flex flex-col gap-2">
      {ahead.length > 0 && (
        <ul aria-label="トレーニングブロック" className="border-t border-ink">
          {items(ahead)}
        </ul>
      )}
      {over.length > 0 && (
        <Disclosure title={`終わった期間 ${over.length}つ`}>
          <ul aria-label="終わった期間" className="border-t border-hairline">
            {items(over)}
          </ul>
        </Disclosure>
      )}
    </div>
  );
}
