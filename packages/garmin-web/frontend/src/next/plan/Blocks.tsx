import type { LadderStep, TrainingBlockDetail } from "../../types";
import { phaseLabel, targetSummary } from "../../utils/planLabels";
import { daysBetween, longDate, shortDate } from "../dates";
import { Caption, Fold, LongText, WIDE_SPACE } from "../parts";
import { sentence } from "../week/sessions";
import { blockRules, currentBlock, isDated, type Dated } from "./blockInfo";

/**
 * What a step does to the long run. Unknown kinds show as they are saved. A
 * held one has no word: its distance beside it already says so, and 維持 is the
 * word the plan has for the body weight.
 */
const STEP_KIND: Record<string, string> = {
  build: "伸ばす",
  hold: "",
  cutback: "減らす",
  taper: "テーパー",
  race: "レース",
};

/** "いま3/6週目", "3週間" */
function position(block: Dated, today: string): string {
  const total = Math.ceil((daysBetween(block.start_date, block.end_date) + 1) / 7);
  return block.start_date <= today && today <= block.end_date
    ? `いま${Math.floor(daysBetween(block.start_date, today) / 7) + 1}/${total}週目`
    : `${total}週間`;
}

function Ladder({ steps, today }: { steps: LadderStep[]; today: string }) {
  return (
    <table className="nx-table" aria-label="週ごとのロングの予定">
      <tbody>
        {steps.map((step) => {
          const from = step.week_start ?? null;
          const days = from == null ? -1 : daysBetween(from, today);
          return (
            <tr
              key={`${from}:${step.kind}`}
              aria-current={days >= 0 && days < 7 ? "date" : undefined}
            >
              <th scope="row">
                {from != null && `${shortDate(from)}の週`}
                {days >= 0 && days < 7 && `${WIDE_SPACE}今週`}
              </th>
              <td>{step.kind != null && (STEP_KIND[step.kind] ?? step.kind)}</td>
              <td>{step.hr_ceiling != null && `心拍${step.hr_ceiling}まで`}</td>
              <td>{targetSummary({ ...step, hr_ceiling: null })}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function BlockBody({
  block,
  today,
  opensPage,
}: {
  block: TrainingBlockDetail;
  today: string;
  /** Its aim already stands at the top of the page. */
  opensPage: boolean;
}) {
  const steps = block.long_run_ladder ?? [];
  const purpose = block.purpose?.trim() ?? "";
  const rules = blockRules(block);
  return (
    <>
      {block.title != null && <Caption>{block.title}</Caption>}
      {!opensPage && purpose !== "" && <LongText text={sentence(purpose)} />}
      {!opensPage && rules !== "" && <Caption>{rules}</Caption>}
      {steps.length > 0 && <Ladder steps={steps} today={today} />}
    </>
  );
}

function BlockFold({
  block,
  today,
  opensPage = false,
}: {
  block: TrainingBlockDetail;
  today: string;
  opensPage?: boolean;
}) {
  return (
    <Fold
      title={`${phaseLabel(block.phase)}期`}
      note={
        isDated(block)
          ? `${longDate(block.start_date)}–${longDate(block.end_date)}${WIDE_SPACE}${position(block, today)}`
          : (block.title ?? undefined)
      }
    >
      <BlockBody block={block} today={today} opensPage={opensPage} />
    </Fold>
  );
}

/** 長期計画: the season's blocks, each opening to its aim and its long runs. */
export default function Blocks({
  blocks,
  today,
}: {
  blocks: TrainingBlockDetail[];
  today: string;
}) {
  const now = currentBlock(blocks, today);
  const isOver = (block: TrainingBlockDetail) =>
    block.end_date != null && block.end_date < today;
  const over = blocks.filter(isOver);
  return (
    <>
      {blocks
        .filter((block) => !isOver(block))
        .map((block) => (
          <BlockFold
            key={block.block_id}
            block={block}
            today={today}
            opensPage={block === now}
          />
        ))}
      {over.length > 0 && (
        <Fold title={`終わった期間${over.length}つ`}>
          {over.map((block) => (
            <BlockFold key={block.block_id} block={block} today={today} />
          ))}
        </Fold>
      )}
    </>
  );
}
