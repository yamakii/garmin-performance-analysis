import type { JSX, ReactNode } from "react";
import Disclosure from "../Disclosure";
import SectionBlock from "../SectionBlock";
import type {
  HrCeiling,
  PlanCheckRow,
  PlanCheckSegment,
  RunJudgedShare,
  RunPlan,
  RunPurpose,
} from "../../types";
import { formatNumber } from "../../utils/formatNumber";

/**
 * "ロング（目標ペース）" / "イージー（推定）" — what the run was for, or null
 * when the report does not know (#1315). An inferred purpose says so: it was
 * read from the run, not prescribed, and the page must not pass it off as the
 * plan.
 */
export function purposeText(purpose: RunPurpose | null | undefined): string | null {
  if (purpose == null || purpose.id === "unknown" || purpose.label_ja === "") {
    return null;
  }
  return purpose.source === "inferred"
    ? `${purpose.label_ja}（推定）`
    : purpose.label_ja;
}

/**
 * "ペースを最後まで保てた" / "18 km から崩れ" — whether the run held its pace
 * (#1348), or null when the report did not judge it (intervals, fartlek,
 * recovery, too little to judge). The verdict is the report's (#1340); nothing
 * is re-judged here.
 *
 * It says what was judged, not 達成: beside 処方なし a bare 達成 left open
 * what had been achieved (#1833).
 */
export function outcomeText(purpose: RunPurpose | null | undefined): string | null {
  const outcome = purpose?.outcome;
  if (purpose == null || purpose.id === "unknown" || outcome == null) {
    return null;
  }
  if (outcome.met) {
    return "ペースを最後まで保てた";
  }
  return outcome.breakdown_from_km == null
    ? "ペースを保てず"
    : `${formatNumber(outcome.breakdown_from_km, 1)} km から崩れ`;
}

/**
 * "心拍 72% · フォーム 80%" — the share of the run the HR ceiling and the form
 * signals were judged on (#1313), or null when there is no time series.
 */
export function judgedShareText(
  share: RunJudgedShare | null | undefined,
): string | null {
  if (share == null) {
    return null;
  }
  const parts: string[] = [];
  if (share.hr != null) {
    parts.push(`心拍 ${Math.round(share.hr * 100)}%`);
  }
  if (share.form != null) {
    parts.push(`フォーム ${Math.round(share.form * 100)}%`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

/**
 * Japanese name per fixed plan axis, for rows older than #1404 that carry no
 * `label_ja`. Structure-derived axes (`hr_band_2`, `reps_2`, ...) name
 * themselves, so they need no entry here; an unknown axis keeps its own key.
 */
const AXIS_LABELS: Record<string, string> = {
  intensity: "強度",
  volume: "量",
  hr_ceiling: "心拍上限",
  rest: "休養",
  strides: "流し",
  continuity: "継続",
};

/** Column order at `md` and up; below it each check stacks (see below). */
const COLUMNS = ["項目", "目標", "実績", "状態"];

/**
 * The four tracks at `md`+, fixed rather than content-sized.
 *
 * Header and rows are one grid — each row is `display: contents` inside it —
 * because a grid per row sizes its own columns off its own text, and the
 * result was 計画どおり sitting under 目標 and nothing at all under 状態
 * (#1270).
 */
const GRID_COLUMNS =
  "md:grid-cols-[96px_minmax(0,1fr)_minmax(0,1.5fr)_72px]";

/**
 * Cell chrome at `md`+: the row's own box is gone there, so the hairline and
 * the vertical rhythm belong to each cell.
 */
const CELL = "md:border-b md:border-hairline md:py-3 md:pr-3";

/**
 * The same cells on a row that lists its steps underneath: no hairline and a
 * short bottom, so the steps read as part of the row and the one hairline that
 * closes it sits under the last step (#1421).
 */
const CELL_OVER_STEPS = "md:pt-3 md:pb-1 md:pr-3";

/**
 * "5:21" / "1:04:09" — how long the run spent above the cap.
 *
 * Minutes are unpadded: this is a length of time in prose, not a clock
 * reading, and "00:02" next to "上限 150" reads as a timestamp.
 */
export function formatOverTime(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = String(total % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${secs}`
    : `${minutes}:${secs}`;
}

/** The row's name: the report's own label, else the fixed table, else the id. */
export function axisLabel(check: PlanCheckRow): string {
  return check.label_ja || AXIS_LABELS[check.axis] || check.axis;
}

/**
 * Axes whose steps are listed under the row (#1407): a build-up is read stage
 * by stage, a rep set rep by rep, a band step iteration by iteration.
 */
const STEP_AXIS = /^(stages|reps|hr_band)(_\d+)?$/;

/** Off-plan wording per status; `on_plan` and `insufficient` are neutral. */
const OFF_PLAN_TEXT: Record<string, string> = {
  off_plan: "ずれ",
  short: "不足",
  missing: "未実施",
};

/**
 * The on / off plan word, in the one voice the table uses for it: a quiet
 * 計画どおり, a bold warn-coloured word for a deviation. Words, never emoji
 * (#1186 / #1428): the word is what is read and announced.
 */
function PlanTag({
  onPlan,
  offText = "ずれ",
}: {
  onPlan: boolean;
  offText?: string;
}): JSX.Element {
  return (
    <span
      className={`font-mono text-xs whitespace-nowrap ${
        onPlan ? "text-ink-muted" : "font-bold text-status-warn"
      }`}
    >
      {onPlan ? "計画どおり" : offText}
    </span>
  );
}

function StatusTag({ check }: { check: PlanCheckRow }) {
  if (check.status === "insufficient") {
    // Not judged is not the same as fine: a neutral tag, no badge colour.
    return (
      <span className="font-mono text-xs whitespace-nowrap text-ink-muted">
        判定不能
      </span>
    );
  }
  return (
    <PlanTag
      onPlan={check.on_plan}
      offText={OFF_PLAN_TEXT[check.status] ?? "ずれ"}
    />
  );
}

/**
 * One line per prescribed step under a stages / reps / hr_band row: the
 * step's name, its target band, what was run and its status: the design
 * system's ink ✓ for a step on plan (read out as 計画どおり), the axis rows'
 * bold warn ずれ for one that is not -- never worse, the axis verdict already
 * carries the severity. A ✓ rather than the 計画どおり word (#1430): at 400px
 * the word squeezed the band onto two lines per step, and a five-stage
 * build-up repeated it five times.
 *
 * At `md`+ the list and each line are `display: contents`, so the four cells
 * sit in the plan table's own 項目 / 目標 / 実績 / 状態 tracks -- the same
 * reason `CheckRow` shares the grid (#1270). A grid of its own sized its
 * columns off its own text and left the steps' targets and actuals out of line
 * with the table above (#1419).
 */
function StepList({
  label,
  segments,
}: {
  label: string;
  segments: PlanCheckSegment[];
}): JSX.Element {
  return (
    <ul
      aria-label={`${label}の内訳`}
      className="order-5 col-span-2 flex flex-col gap-0.5 pb-1 font-mono text-[13px] md:contents"
    >
      {segments.map((segment, index) => {
        // The hairline that closes the row goes under the last step only.
        const cell =
          index === segments.length - 1
            ? "md:border-b md:border-hairline md:pb-3 md:pr-3"
            : "md:pb-1 md:pr-3";
        return (
          <li
            // eslint-disable-next-line react-x/no-array-index-key
            key={`${segment.segment_id}-${index}`}
            className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto] items-baseline gap-x-2 md:contents"
          >
            <span className={`truncate text-ink-muted md:pl-3 ${cell}`}>
              {segment.label}
            </span>
            <span className={`text-ink-soft ${cell}`}>{segment.target}</span>
            <span className={`text-ink ${cell}`}>{segment.actual}</span>
            <span className={cell}>
              {segment.on_plan ? (
                <span className="font-mono text-xs text-ink">
                  <span aria-hidden="true">✓</span>
                  <span className="sr-only">計画どおり</span>
                </span>
              ) : (
                <PlanTag onPlan={false} />
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * How much of the run sat above the prescribed ceiling, as a bar and a time.
 *
 * "心拍が高め" is an impression; "超過 5:21（12%）" is the same statement with a
 * size, and the size is what decides whether the run needs an answer. The bar
 * belongs to the 実績 cell because it *is* the actual reading of that axis.
 */
function OverCeilingBar({ ceiling }: { ceiling: HrCeiling }): JSX.Element {
  if (ceiling.seconds_over <= 0) {
    return <p className="mt-1 font-mono text-xs text-ink-muted">超過なし</p>;
  }
  return (
    <div className="mt-1.5 flex flex-col gap-1">
      <span
        aria-hidden="true"
        className="relative block h-1.5 w-full max-w-[180px] bg-well"
      >
        <span
          className="absolute inset-y-0 left-0 bg-status-warn"
          style={{ width: `${Math.min(100, ceiling.pct_over)}%` }}
        />
      </span>
      <span className="font-mono text-xs text-status-warn">
        超過 {formatOverTime(ceiling.seconds_over)}（
        {formatNumber(ceiling.pct_over, 1)}%）
      </span>
    </div>
  );
}

/** The label a stacked row prints in front of a value below `md`. */
function StackedLabel({ children }: { children: ReactNode }) {
  return (
    <span className="mr-1.5 font-mono text-xs text-ink-muted md:hidden">
      {children}
    </span>
  );
}

function CheckRow({
  check,
  ceiling,
}: {
  check: PlanCheckRow;
  ceiling: HrCeiling | null;
}): JSX.Element {
  const label = axisLabel(check);
  const steps = stepsOf(check);
  const cell = steps.length > 0 ? CELL_OVER_STEPS : CELL;
  return (
    <div
      role="group"
      aria-label={label}
      className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1 border-b border-hairline py-3 md:contents"
    >
      <div className={`order-1 font-bold text-ink md:order-none ${cell}`}>
        {label}
      </div>
      <div
        className={`order-3 col-span-2 font-mono text-[13px] text-ink-soft md:order-none md:col-span-1 ${cell}`}
      >
        <StackedLabel>目標</StackedLabel>
        <span>{check.target}</span>
      </div>
      <div
        className={`order-4 col-span-2 font-mono text-[13px] text-ink md:order-none md:col-span-1 ${cell}`}
      >
        <StackedLabel>実績</StackedLabel>
        <span>{check.actual}</span>
        {ceiling != null && check.status !== "insufficient" && (
          <OverCeilingBar ceiling={ceiling} />
        )}
      </div>
      {/* Stacked, the tag sits on the name's line at the right edge, which is
          what keeps it on screen at 400px — a table pushed it off the side
          entirely. `order` does that without moving it out of the 状態 column
          at `md`, where the shared grid places cells in DOM order. */}
      <div
        className={`order-2 justify-self-end md:order-none md:justify-self-stretch ${cell}`}
      >
        <StatusTag check={check} />
      </div>
      {/* The step list adds one table line per step at `md`+ (its cells join
          the shared grid) and sits last when stacked. */}
      {steps.length > 0 && <StepList label={label} segments={steps} />}
    </div>
  );
}

/** The steps listed under a row, when its axis is read step by step. */
function stepsOf(check: PlanCheckRow): PlanCheckSegment[] {
  return STEP_AXIS.test(check.axis) ? (check.segments ?? []) : [];
}

/** The 項目 / 目標 / 実績 / 状態 table for the given rows. */
function CheckTable({
  checks,
  ceiling,
}: {
  checks: PlanCheckRow[];
  ceiling: HrCeiling | null;
}): JSX.Element {
  return (
    <div className={`md:grid ${GRID_COLUMNS}`}>
      <div aria-hidden="true" className="hidden md:contents">
        {COLUMNS.map((column) => (
          <span
            key={column}
            className="border-b border-ink pb-2 pr-3 font-mono text-[11px] tracking-[0.04em] text-ink-muted"
          >
            {column}
          </span>
        ))}
      </div>
      {checks.map((check) => (
        <CheckRow
          key={check.axis}
          check={check}
          ceiling={check.axis === "hr_ceiling" ? ceiling : null}
        />
      ))}
    </div>
  );
}

/** The rows that went to plan: the reading and what it was read against. */
function OnPlanList({
  checks,
  first,
}: {
  checks: PlanCheckRow[];
  /** Nothing stands above it, so it draws its own top rule. */
  first: boolean;
}): JSX.Element {
  return (
    <dl
      data-testid="plan-on-plan"
      className={`grid grid-cols-2 border-b border-hairline md:grid-cols-4 ${
        first ? "border-t" : ""
      }`}
    >
      {checks.map((check) => (
        <div key={check.axis} className="min-w-0 py-2 pr-3">
          <dt className="text-[13px] text-ink-muted">{axisLabel(check)}</dt>
          <dd className="text-sm text-ink">{check.actual}</dd>
          <dd className="text-xs text-ink-muted">目標 {check.target}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A judged share from here up is the whole run for any purpose. */
const FULL_SHARE = 0.95;

/**
 * 計画との照合 (#1252): what the day asked for, what the run did, per axis.
 *
 * Nothing is re-judged here — each row states on / off plan exactly as the
 * deterministic verdict decided it, so a tolerance band can never drift
 * between the verdict and the card that explains it.
 *
 * It is a CSS grid rather than a `<table>`: four numeric-ish columns in a
 * table push the 状態 column off a 400px screen, and the answer the reader
 * came for is precisely that column. Stacked, each check becomes four lines
 * with the status on the first one.
 *
 * Rows that went to plan are one short list and only a deviation opens the
 * table (#1766): four rows of 計画どおり took a phone screen to say one thing.
 *
 * Above the grid sits what the run was *for* (#1315) — the purpose every scene
 * of the run was judged against — whether an unprescribed run delivered it
 * (#1348; with a prescription that is the table's 継続 row, #1354), and
 * how much of the run the HR ceiling and
 * the form signals were judged on, so a verdict read off 60% of the run is not
 * mistaken for one about all of it.
 */
export default function PlanCheck({
  id,
  plan,
  purpose = null,
  judgedShare = null,
}: {
  id?: string;
  plan: RunPlan | null;
  purpose?: RunPurpose | null;
  judgedShare?: RunJudgedShare | null;
}): JSX.Element | null {
  const purposeLabel = purposeText(purpose);
  const shareLabel = judgedShareText(judgedShare);
  const partial = [judgedShare?.hr, judgedShare?.form].some(
    (share) => share != null && share < FULL_SHARE,
  );
  const hasChecks = plan != null && plan.checks.length > 0;
  // With a prescription the purpose is the prescription's, and whether the
  // run delivered it is the table's 継続 row (#1354); a separate line would
  // answer the same question twice. Only an unprescribed run -- inferred
  // purpose, no table -- shows the outcome here.
  const outcomeLabel =
    purposeLabel == null || hasChecks ? null : outcomeText(purpose);
  // A run with no prescription still has a purpose -- inferred from the run
  // itself -- and a judged share (#1326). Those runs are where "（推定）"
  // matters most, so the section stays with just that line.
  if (!hasChecks && purposeLabel == null && shareLabel == null) {
    return null;
  }
  const checks = plan?.checks ?? [];
  const onPlan = checks.filter(
    (check) => check.on_plan && check.status !== "insufficient",
  );
  const open = checks.filter((check) => !onPlan.includes(check));
  // On plan, and still with something to look at: the steps of a structured
  // session, or a cap that was passed for a moment.
  const detailed = onPlan.filter(
    (check) =>
      stepsOf(check).length > 0 ||
      (check.axis === "hr_ceiling" && (plan?.hr_ceiling?.seconds_over ?? 0) > 0),
  );
  const note = !hasChecks
    ? plan == null
      ? "処方なし"
      : undefined
    : open.length === 0
      ? `${checks.length}項目すべて計画どおり`
      : `${checks.length}項目のうち${onPlan.length}項目が計画どおり`;
  // How much of the run was judged only matters when some of it was not.
  const showShare = shareLabel != null && (partial || !hasChecks);
  return (
    <SectionBlock id={id} title="計画との照合" note={note} stacked>
      {(plan != null || purposeLabel != null || showShare) && (
        // One label column shared by every row, so the values start at the
        // same x however long each label is (#1350). Each item is
        // `display: contents` so its dt / dd sit in the shared tracks.
        <dl className="mb-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 font-mono text-[13px]">
          {plan != null && plan.title !== "" && (
            <div className="contents" data-testid="plan-title">
              <dt className="text-ink-muted">処方</dt>
              <dd className="text-ink">{plan.title}</dd>
            </div>
          )}
          {purposeLabel != null && (
            <div className="contents" data-testid="plan-purpose">
              <dt className="text-ink-muted">目的</dt>
              <dd className="text-ink">{purposeLabel}</dd>
            </div>
          )}
          {outcomeLabel != null && (
            <div className="contents" data-testid="plan-outcome">
              <dt className="text-ink-muted">継続</dt>
              <dd
                className={
                  purpose?.outcome?.met === true
                    ? "text-ink"
                    : "font-bold text-status-warn"
                }
              >
                {outcomeLabel}
              </dd>
            </div>
          )}
          {showShare && (
            <div className="contents" data-testid="plan-judged-share">
              <dt className="text-ink-muted">判定した範囲</dt>
              <dd className="text-ink-soft">{shareLabel}</dd>
            </div>
          )}
        </dl>
      )}
      <div className="flex flex-col gap-4">
        {open.length > 0 && (
          <CheckTable checks={open} ceiling={plan?.hr_ceiling ?? null} />
        )}
        {onPlan.length > 0 && (
          <OnPlanList checks={onPlan} first={open.length === 0} />
        )}
        {detailed.length > 0 && (
          <Disclosure title={`${detailed.map(axisLabel).join("・")}の内訳を見る`}>
            <CheckTable checks={detailed} ceiling={plan?.hr_ceiling ?? null} />
          </Disclosure>
        )}
      </div>
    </SectionBlock>
  );
}
