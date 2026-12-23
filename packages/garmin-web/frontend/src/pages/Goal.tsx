import type { JSX } from "react";
import { Link } from "react-router-dom";
import { useGoal, useMonthPlan, useRaceReadiness } from "../api/hooks";
import ClampedProse from "../components/ClampedProse";
import Disclosure from "../components/Disclosure";
import EmptyState, { CliCommand } from "../components/EmptyState";
import { PageError, PageLoading } from "../components/PageState";
import RaceTimeValue from "../components/RaceTimeValue";
import SectionBlock from "../components/SectionBlock";
import SectionHeading from "../components/SectionHeading";
import VerdictLine from "../components/VerdictLine";
import { usePageTitle } from "../hooks/usePageTitle";
import PredictionChart from "./goal/PredictionChart";
import type {
  GoalRace,
  RaceReadiness,
  RaceReadinessProgress,
  SeasonRetrospective,
} from "../types";
import { type FocusSection, parseFocusNotes } from "../utils/focusNotes";
import {
  formatDate,
  formatDateLabel,
  formatDateTime,
  formatDistanceKm,
  toIsoDate,
} from "../utils/format";
import {
  daysUntil,
  formatGap,
  formatTargetTime,
  pickFeaturedRace,
} from "../utils/race";
import { raceTime } from "../utils/raceTime";
import { monthSummary } from "../utils/planSummary";
import { splitLead } from "../utils/leadSentence";
import { goalVerdict, isBehindTarget } from "../utils/verdict";

const GOAL_TYPE_LABELS: Record<string, string> = {
  marathon: "フルマラソン",
  full: "フルマラソン",
  half: "ハーフマラソン",
  "10k": "10km",
  "5k": "5km",
  "2k": "2km",
  quarter: "クォーターマラソン",
  ultra: "ウルトラ",
};

function goalTypeLabel(goalType: string | null): string {
  if (goalType == null) {
    return "-";
  }
  return GOAL_TYPE_LABELS[goalType.toLowerCase()] ?? goalType;
}

const STATUS_LABELS: Record<string, string> = {
  active: "進行中",
  planned: "予定",
  done: "完了",
  completed: "完了",
  cancelled: "中止",
};

function statusLabel(status: string | null): string {
  if (status == null) {
    return "-";
  }
  return STATUS_LABELS[status.toLowerCase()] ?? status;
}

function isPriorityA(race: GoalRace): boolean {
  return (race.priority ?? "").toUpperCase() === "A";
}

function isPriorityB(race: GoalRace): boolean {
  return (race.priority ?? "").toUpperCase() === "B";
}

const FINISHED_STATUSES = new Set(["done", "completed", "cancelled"]);

/**
 * A race still ahead: not marked finished, and dated today or later (or not
 * dated yet). The B column is a countdown, so a B race that has been run
 * belongs in the list below rather than in the band as "開催済み".
 */
function isStillAhead(race: GoalRace): boolean {
  if (FINISHED_STATUSES.has((race.status ?? "").toLowerCase())) {
    return false;
  }
  const days = daysUntil(race.race_date);
  return days == null || days >= 0;
}

/** Latest season first: the API returns seasons in the order they were saved. */
function newestSeasonFirst(
  retrospectives: SeasonRetrospective[],
): SeasonRetrospective[] {
  const key = (retro: SeasonRetrospective) =>
    retro.period_end ?? retro.period_start ?? "";
  return [...retrospectives].sort((a, b) => key(b).localeCompare(key(a)));
}

/** "2099-02-01 SUN" — the header-style date the brief uses for a race day. */
function raceDateLabel(iso: string | null): string {
  if (iso == null) {
    return "日程未定";
  }
  const weekday = formatDateLabel(iso).split(" ")[1];
  const day = formatDate(iso);
  return weekday == null || weekday === "" ? day : `${day} ${weekday}`;
}

/**
 * Which featured race the readiness prediction belongs to. The API computes
 * readiness against a single goal race, so the prediction is attached to the
 * column whose name matches; when the payload carries no usable name we fall
 * back to the primary (A) race so the prediction is never orphaned.
 */
function findPredictionRace(
  races: GoalRace[],
  readiness: RaceReadiness | null,
): GoalRace | null {
  if (readiness?.progress == null) {
    return null;
  }
  const name = readiness.goal?.race_name ?? null;
  if (name != null) {
    const byName = races.find((race) => race.race_name === name);
    if (byName != null) {
      return byName;
    }
  }
  return races.find(isPriorityA) ?? races[0] ?? null;
}

/**
 * "客観VDOT換算" / "Garmin VO2max 換算" — the fitness behind `current_vdot`,
 * worded exactly as the prediction chart's note so the two read as one source.
 */
function vdotSourceLabel(readiness: RaceReadiness | null): string | null {
  switch (readiness?.vdot_source ?? null) {
    case "objective":
      return "客観VDOT換算";
    case "garmin_vo2max":
      return "Garmin VO2max 換算";
    default:
      return null;
  }
}

/**
 * "予測 (客観VDOT 31.1)" — the prediction's label, naming the fitness it was
 * computed from. Before #1146 the headline silently used Garmin's optimistic
 * VO2max conversion while the chart below plotted the objective curve, so the
 * source now travels with the number.
 */
function predictionLabel(readiness: RaceReadiness | null): string {
  const vdot = readiness?.current_vdot ?? null;
  if (readiness?.vdot_source === "garmin_vo2max") {
    return "予測 (Garmin VO2max 換算)";
  }
  if (readiness?.vdot_source === "objective" && vdot != null) {
    return `予測 (客観VDOT ${vdot.toFixed(1)})`;
  }
  return vdot != null ? `予測 (VDOT ${vdot.toFixed(1)})` : "予測";
}

/**
 * "現在 VDOT 49.2 (客観VDOT換算) · 予測 フル 3:26:00 · ハーフ 1:38:30" — the
 * fitness the verdict's prediction rests on, or why there is none.
 */
function fitnessLead(readiness: RaceReadiness | null): string | null {
  if (readiness == null) {
    return null;
  }
  const vdot = readiness.current_vdot;
  if (vdot == null) {
    return "直近のランニングデータが不足しているため、予測タイムは算出できませんでした。";
  }
  const sourceLabel = vdotSourceLabel(readiness);
  const parts = [
    `現在 VDOT ${vdot.toFixed(1)}${sourceLabel != null ? ` (${sourceLabel})` : ""}`,
  ];
  const full = readiness.predicted_times.full;
  const half = readiness.predicted_times.half;
  if (full != null) {
    parts.push(`予測 フル ${formatTargetTime(full)}`);
  }
  if (half != null) {
    parts.push(`ハーフ ${formatTargetTime(half)}`);
  }
  return `${parts.join(" · ")}。`;
}

/**
 * The A / B band: two columns, one countdown each, with the VDOT prediction
 * folded into the column it was computed against.
 *
 * The A tag is filled and the B tag outlined, which is the whole hierarchy the
 * band needs — the numeral already carries the urgency, so the second race
 * does not have to be shouted in a different colour (#1122).
 */
function RaceColumns({
  races,
  predictionRaceId,
  progress,
  label,
}: {
  races: GoalRace[];
  predictionRaceId: number | null;
  progress: RaceReadinessProgress | null;
  label: string;
}): JSX.Element {
  return (
    <section
      aria-label="目標レース"
      // One race (no B still ahead) takes the full width rather than leaving
      // an empty half beside it.
      className={`grid border-t border-b border-t-ink border-b-hairline ${
        races.length > 1 ? "md:grid-cols-2" : ""
      }`}
    >
      {races.map((race, index) => (
        <RaceColumn
          key={race.goal_id}
          race={race}
          side={races.length === 1 ? "only" : index === 0 ? "left" : "right"}
          progress={race.goal_id === predictionRaceId ? progress : null}
          label={label}
        />
      ))}
    </section>
  );
}

function RaceColumn({
  race,
  side,
  progress,
  label,
}: {
  race: GoalRace;
  side: "left" | "right" | "only";
  progress: RaceReadinessProgress | null;
  label: string;
}): JSX.Element {
  const days = daysUntil(race.race_date);
  const time = raceTime(race, race.result_time_seconds);
  const priority = (race.priority ?? "?").toUpperCase();
  const tagClass =
    priority === "A"
      ? "rounded-sm bg-ink px-1.5 py-[3px] font-medium text-paper"
      : "rounded-sm border border-ink px-1.5 py-[3px] font-medium text-ink";

  return (
    <div
      className={`flex flex-col gap-3 py-5 ${
        side === "left"
          ? "md:border-r md:border-hairline md:pr-8"
          : side === "right"
            ? "md:pl-8"
            : ""
      }`}
    >
      {/*
       * The race name is the column's title; date and distance are its
       * caption. Run together in one 12px mono line, the name was the hardest
       * thing to find on a phone.
       */}
      <div className="flex flex-col gap-1">
        <p className="flex items-center gap-2">
          <span className={`font-mono text-xs ${tagClass}`}>{priority}</span>
          <span className="text-base font-bold text-ink">
            {race.race_name ?? "レース未設定"}
          </span>
        </p>
        <p className="font-mono text-xs text-ink-muted">
          {raceDateLabel(race.race_date)} · {goalTypeLabel(race.goal_type)}{" "}
          {formatDistanceKm(race.distance_km, 1)}
        </p>
      </div>

      {days == null ? (
        <p className="text-sm text-ink-muted">日程未定</p>
      ) : days < 0 ? (
        <p className="text-sm text-ink-muted">開催済み</p>
      ) : (
        <p className="font-mono text-[64px] leading-none font-medium text-ink">
          {days}
          <span className="ml-1 font-sans text-lg font-bold">日</span>
        </p>
      )}

      {/*
       * Cells stack label over value and push the value down, so a label that
       * wraps on a phone ("予測 (客観VDOT 37.1)") does not lift its number
       * above the others.
       */}
      <dl className="grid grid-cols-3 gap-x-4 gap-y-1">
        <div className="flex flex-col justify-end">
          <dt className="font-mono text-xs text-ink-muted">目標</dt>
          <dd className="mt-0.5 font-mono text-[15px] text-ink">
            {formatTargetTime(race.target_time_seconds)}
          </dd>
        </div>
        {time != null && (
          <div className="flex flex-col justify-end">
            <dt className="font-mono text-xs text-ink-muted">記録</dt>
            <dd className="mt-0.5 font-mono text-[15px] font-semibold text-ink">
              <RaceTimeValue time={time} />
            </dd>
          </div>
        )}
        {progress != null && (
          <>
            <div className="flex flex-col justify-end">
              <dt className="font-mono text-xs text-ink-muted">
                {label}
              </dt>
              <dd className="mt-0.5 font-mono text-[15px] text-ink">
                {formatTargetTime(progress.predicted_time_seconds)}
              </dd>
            </div>
            <div className="flex flex-col justify-end">
              <dt className="font-mono text-xs text-ink-muted">差</dt>
              {/*
               * Only a race the backend calls 遅れ is marked: inside the
               * on-track band the gap can be positive while the plan is fine,
               * and warning there would contradict the verdict line (#1151).
               */}
              <dd
                className={`mt-0.5 font-mono text-[15px] ${
                  isBehindTarget(progress)
                    ? "font-bold text-status-warn"
                    : "text-ink"
                }`}
              >
                {formatGap(progress.gap_seconds)}
              </dd>
            </div>
          </>
        )}
      </dl>

      {/*
       * Notes grow into a running log of decisions (the A race's is ~2,000
       * characters); unclamped it buried the page on a phone.
       */}
      {race.notes != null && race.notes.trim() !== "" && (
        <ClampedProse text={race.notes} lines={3} />
      )}
    </div>
  );
}

/**
 * What the phase is for: its first sentence as the heading (#1842). The rest is
 * usually the coming weeks written out, which the plan page draws day by day.
 */
function PhaseFocus({ text }: { text: string }): JSX.Element {
  const { lead, body } = splitLead(text);
  // Which phase it is, in the plan page's words. Only a block that holds today
  // counts: the month's summary falls back to any block of the month.
  const plan = useMonthPlan().data;
  const today = toIsoDate(new Date());
  const inBlock = plan?.blocks?.some(
    ({ start_date: start, end_date: end }) =>
      start != null && end != null && start <= today && today <= end,
  );
  const summary =
    inBlock && Array.isArray(plan?.weeks) ? monthSummary(plan, today) : null;
  return (
    <div className="flex flex-col gap-1">
      {summary?.phase != null && (
        <p className="text-sm text-ink-soft">
          {summary.phase}期
          {summary.weekIndex != null && summary.weekTotal != null
            ? ` ${summary.weekIndex}/${summary.weekTotal}週目`
            : ""}
        </p>
      )}
      <p className="text-[17px] leading-[1.6] font-bold text-ink md:text-xl md:leading-snug">
        {lead}
      </p>
      {body !== "" && (
        <Disclosure title="ねらいの続き">
          <p className="text-sm leading-relaxed whitespace-pre-line text-ink-soft">
            {body}
          </p>
        </Disclosure>
      )}
      <Link to="/plan" className="self-start text-[13px]">
        この先の予定は計画ページで →
      </Link>
    </div>
  );
}

/** One `【見出し】本文` section of `focus_notes`, as a ruled row. */
function FocusRow({ section }: { section: FocusSection }): JSX.Element {
  return (
    <div className="grid gap-x-8 gap-y-1 border-b border-hairline py-3 md:grid-cols-[160px_1fr]">
      <p className="text-[13px] font-bold text-ink">{section.title}</p>
      {/* A rule's point comes first; its long tail of conditions folds. */}
      <ClampedProse text={section.body} lines={4} />
    </div>
  );
}

/**
 * The current phase: the one-line focus, then its rules as ruled rows.
 *
 * Only the first three rules stay open. The rest are a footnote behind a
 * disclosure — a phase is defined by its headline constraint, and a wall of
 * rules buries it (#1122).
 */
function FocusRows({ sections }: { sections: FocusSection[] }): JSX.Element {
  // An untitled section is the preamble before the first 【…】 (or the whole
  // note when it carries no headings): prose, not a rule, so it leads.
  const preamble = sections.filter((section) => section.title == null);
  const rules = sections.filter((section) => section.title != null);
  const shown = rules.slice(0, 3);
  const folded = rules.slice(3);

  return (
    <div className="flex flex-col gap-3">
      {preamble.map((section, index) => (
        <p
          // Sections are positional and have no stable id.
          // eslint-disable-next-line react-x/no-array-index-key
          key={index}
          className="text-[15px] leading-[1.7] whitespace-pre-line text-ink-soft"
        >
          {section.body}
        </p>
      ))}
      {rules.length > 0 && (
        <div className="border-t border-hairline">
          {shown.map((section, index) => (
            // eslint-disable-next-line react-x/no-array-index-key
            <FocusRow key={index} section={section} />
          ))}
          {folded.length > 0 && (
            <Disclosure title={`ルール(${folded.length}件) 展開`}>
              <div className="border-t border-hairline">
                {folded.map((section, index) => (
                  // eslint-disable-next-line react-x/no-array-index-key
                  <FocusRow key={index} section={section} />
                ))}
              </div>
            </Disclosure>
          )}
        </div>
      )}
    </div>
  );
}

/** One registered race that the A / B band does not headline. */
function OtherRaceRow({ race }: { race: GoalRace }): JSX.Element {
  const time = raceTime(race, race.result_time_seconds);
  return (
    <div className="grid items-baseline gap-x-4 gap-y-0.5 border-b border-hairline py-2.5 md:grid-cols-[90px_1fr_120px_140px_60px]">
      <span className="font-mono text-[13px] text-ink-muted">
        {race.race_date ?? "日程未定"}
      </span>
      <span className="text-sm font-bold text-ink">
        {race.race_name ?? "-"}
      </span>
      <span className="text-[13px] text-ink-soft">
        {goalTypeLabel(race.goal_type)}
      </span>
      {/* A bare time beside 完了 reads as the result, so both are named. */}
      <span className="flex flex-col font-mono text-[13px] text-ink-soft">
        {time != null && (
          <span className="font-semibold text-ink">
            記録 <RaceTimeValue time={time} />
          </span>
        )}
        <span>{`目標 ${formatTargetTime(race.target_time_seconds)}`}</span>
      </span>
      <span className="font-mono text-[11px] text-ink-muted">
        {`${race.priority ?? "-"} · ${statusLabel(race.status)}`}
      </span>
    </div>
  );
}

/** The `key_learnings` of a season, as the quoted line it is. */
function Learning({ text }: { text: string }): JSX.Element {
  return (
    <div className="border-l-2 border-ink pl-3">
      <p className="text-sm font-bold text-ink">学び:</p>
      <ClampedProse text={text} lines={4} />
    </div>
  );
}

/** One past season: its story and what it taught. */
function RetrospectiveRow({
  retro,
}: {
  retro: SeasonRetrospective;
}): JSX.Element {
  const learning = retro.key_learnings;
  const hasLearning = learning != null && learning.trim() !== "";

  return (
    <div className="grid gap-x-8 gap-y-2 border-b border-hairline py-4 md:grid-cols-[120px_1fr]">
      <div>
        <p className="text-sm font-bold text-ink">
          {retro.season_label ?? "シーズン"}
        </p>
        {(retro.period_start != null || retro.period_end != null) && (
          <p className="mt-0.5 font-mono text-xs text-ink-muted">
            {retro.period_start ?? "?"} – {retro.period_end ?? "?"}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-2">
        {retro.narrative != null && (
          <ClampedProse text={retro.narrative} lines={3} />
        )}
        {hasLearning && <Learning text={learning} />}
      </div>
    </div>
  );
}

export default function Goal() {
  usePageTitle("目標");
  const goalQuery = useGoal();
  // Race readiness is supplementary: a failure here must not block the page,
  // so its error is ignored and the brief simply omits the prediction.
  const readinessQuery = useRaceReadiness();

  const goal = goalQuery.data ?? null;
  const readiness = readinessQuery.data ?? null;
  const loading = goalQuery.isPending;
  const error = goalQuery.error;

  if (loading) {
    return <PageLoading />;
  }
  if (error) {
    return <PageError error={error} onRetry={() => void goalQuery.refetch()} />;
  }
  // Resolved with nothing to show: the page has no header of its own to fall
  // back on, so returning null left a white screen (#914).
  if (goal == null) {
    return (
      <div className="flex flex-col gap-6">
        <SectionHeading title="目標" />
        <EmptyState
          message="目標データがありません"
          hint={
            <>
              CLI <CliCommand>/set-goal</CliCommand> で登録できます
            </>
          }
        />
      </div>
    );
  }

  const { profile, goals, retrospectives } = goal;
  const hasProfile =
    profile.current_focus != null || profile.focus_notes != null;
  const focusSections = parseFocusNotes(profile.focus_notes);
  // The A / B band headlines the first priority-A and first priority-B race
  // (with the VDOT prediction folded in); the list below carries every other
  // race, so no race appears twice on the page.
  const featuredRaces = [
    goals.find(isPriorityA),
    goals.find((race) => isPriorityB(race) && isStillAhead(race)),
  ].filter((race): race is GoalRace => race != null);
  const featuredIds = new Set(featuredRaces.map((race) => race.goal_id));
  const otherRaces = goals.filter((race) => !featuredIds.has(race.goal_id));
  const predictionRace = findPredictionRace(featuredRaces, readiness);
  // The verdict counts down to the A race when there is one; a season with
  // only lower-priority races still gets a countdown rather than "未登録".
  const verdict = goalVerdict(
    readiness,
    featuredRaces[0] ?? pickFeaturedRace(goals),
  );
  const lead = fitnessLead(readiness);
  // The latest season is the one still worth acting on; the others wait.
  const [latestRetro, ...olderRetros] = newestSeasonFirst(retrospectives);

  return (
    <div className="flex flex-col gap-12">
      {/* 1. The one line: target vs prediction, and how long there is left */}
      <VerdictLine
        verdict={verdict.verdict}
        verdictTone={verdict.tone}
        rest={verdict.rest}
        lead={lead}
      />

      {/* 2. A / B countdowns, prediction folded into the race it belongs to */}
      {featuredRaces.length > 0 && (
        <RaceColumns
          races={featuredRaces}
          predictionRaceId={predictionRace?.goal_id ?? null}
          progress={readiness?.progress ?? null}
          label={predictionLabel(readiness)}
        />
      )}

      {/* 3. Where the prediction has been heading, against the target */}
      <PredictionChart />

      {/* 4. What this phase asks for */}
      <SectionBlock
        title="現フェーズ"
        // The stored timestamp carries microseconds ("… 00:38:46.745998"); a
        // reader only needs the day and the minute (Issue #1147).
        note={
          profile.updated_at != null
            ? `更新 ${formatDateTime(profile.updated_at)}`
            : undefined
        }
        noteMono
      >
        {hasProfile ? (
          <div className="flex flex-col gap-4">
            {profile.current_focus != null && (
              <PhaseFocus text={profile.current_focus} />
            )}
            {focusSections.length > 0 && (
              <FocusRows sections={focusSections} />
            )}
          </div>
        ) : (
          <EmptyState
            message="現フェーズが登録されていません"
            hint={
              <>
                CLI <CliCommand>/set-goal</CliCommand> で登録できます
              </>
            }
          />
        )}
      </SectionBlock>

      {/* 5. Every race the band does not headline */}
      <SectionBlock title="その他のレース">
        {otherRaces.length > 0 ? (
          <div className="border-t border-hairline">
            {otherRaces.map((race) => (
              <OtherRaceRow key={race.goal_id} race={race} />
            ))}
          </div>
        ) : (
          <EmptyState
            message={
              featuredRaces.length > 0
                ? "A / B 以外のレースは登録されていません"
                : "目標レースが登録されていません"
            }
            hint={
              <>
                CLI <CliCommand>/set-goal</CliCommand> で登録できます
              </>
            }
          />
        )}
      </SectionBlock>

      {/* 6. What last season taught */}
      <SectionBlock title="昨季の振り返り">
        {latestRetro != null ? (
          <div className="flex flex-col gap-3 border-t border-hairline">
            <RetrospectiveRow retro={latestRetro} />
            {olderRetros.length > 0 && (
              <Disclosure title={`それより前の振り返り ${olderRetros.length}件`}>
                {olderRetros.map((retro) => (
                  <RetrospectiveRow key={retro.retro_id} retro={retro} />
                ))}
              </Disclosure>
            )}
          </div>
        ) : (
          <EmptyState
            message="振り返りが登録されていません"
            hint={
              <>
                CLI <CliCommand>/set-goal</CliCommand> で登録できます
              </>
            }
          />
        )}
      </SectionBlock>
    </div>
  );
}
