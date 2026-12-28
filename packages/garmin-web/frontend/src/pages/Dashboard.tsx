import type { JSX } from "react";
import { Link } from "react-router-dom";
import {
  useActivities,
  useGoal,
  useMonthPlan,
  useRaceReadiness,
  useRecoveryStatus,
  useRecoveryTrend,
  useTrainingLoad,
  useWeeklyReviews,
  useWellnessBaselineDeviation,
} from "../api/hooks";
import CoachNote from "../components/CoachNote";
import EmptyState, { CliCommand } from "../components/EmptyState";
import NarrationNotice from "../components/NarrationNotice";
import QueryBoundary, { type QueryLike } from "../components/QueryBoundary";
import SectionHeading from "../components/SectionHeading";
import VerdictLine from "../components/VerdictLine";
import VitalsRow, { type VitalItem } from "../components/VitalsRow";
import { distanceRun, sessionName } from "../utils/planDay";
import { phaseLabel, shortDate } from "../utils/planLabels";
import { usePageTitle } from "../hooks/usePageTitle";
import type {
  AcwrStatus,
  AcwrTrend,
  MonthPlan,
  PlanWeek,
  Prescription,
  RecoveryStatus,
  RecoveryTrend,
  WeeklyReview,
  WellnessBaselineDeviation,
} from "../types";
import { hrvNote, usualNote } from "../utils/baselineZ";
import {
  formatDateLabel,
  formatSleepDuration,
  toIsoDate,
} from "../utils/format";
import { formatNumber } from "../utils/formatNumber";
import {
  bodyState,
  homeVerdict,
  isAhead,
  needsReview,
  prescriptionOn,
  todayActivities,
  type Verdict,
} from "../utils/verdict";
import ProgressRow from "./dashboard/ProgressRow";
import SessionDetail from "./dashboard/SessionDetail";
import WeekStrip from "./dashboard/WeekStrip";

/** The three endpoints behind the vitals row, as one block's worth of data. */
interface VitalsData {
  load: AcwrTrend | null;
  recovery: RecoveryTrend | null;
  status: RecoveryStatus | null;
}

/** The plan (required) and the latest review (supplementary) of 今週. */
interface WeekData {
  plan: MonthPlan | null;
  review: WeeklyReview | null;
}

const ACWR_LABELS: Record<AcwrStatus, string> = {
  undertraining: "負荷不足",
  optimal: "最適",
  caution: "注意",
  high_risk: "高リスク",
  insufficient_data: "データ不足",
};

/** ACWR status → note tone; only 注意 and 高リスク get a colour. */
const ACWR_TONE: Partial<Record<AcwrStatus, "warn" | "bad">> = {
  caution: "warn",
  high_risk: "bad",
};

/** UTC epoch of a YYYY-MM-DD day; null when it is not a calendar day. */
function utcDay(iso: string | null): number | null {
  const match = iso != null ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
  return match == null
    ? null
    : Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** "09/07" — the short day label used in the week's caption. */
function shortDay(iso: string): string {
  return formatDateLabel(iso).slice(0, 5);
}

/**
 * "09/07 – 09/13 · ビルド 3/7週 · 走った 38.2km" — where the week sits in the
 * block and what was run. The phase part is dropped when no block spans the
 * week, so an unplanned month still gets its dates. The planned distance is
 * left out, as on Plan: a session prescribed by time would count as 0 km.
 */
function weekCaption(plan: MonthPlan | null, week: PlanWeek): string {
  const parts = [`${shortDay(week.week_start)} – ${shortDay(week.week_end)}`];

  const block = (plan?.blocks ?? []).find((candidate) => {
    const start = utcDay(candidate.start_date);
    const end = utcDay(candidate.end_date);
    const weekStart = utcDay(week.week_start);
    const weekEnd = utcDay(week.week_end);
    return (
      start != null &&
      end != null &&
      weekStart != null &&
      weekEnd != null &&
      start <= weekEnd &&
      weekStart <= end
    );
  });
  const blockStart = utcDay(block?.start_date ?? null);
  const blockEnd = utcDay(block?.end_date ?? null);
  const weekStart = utcDay(week.week_start);
  if (block != null && blockStart != null && blockEnd != null && weekStart != null) {
    const index = Math.max(
      1,
      Math.floor((weekStart - blockStart) / 604_800_000) + 1,
    );
    const total = Math.ceil((blockEnd - blockStart) / 86_400_000 / 7 + 1 / 7);
    parts.push(`${phaseLabel(block.phase)} ${index}/${total}週`);
  }

  const km = distanceRun(week.days);
  if (km > 0) {
    parts.push(`走った ${km.toFixed(1)}km`);
  }
  return parts.join(" · ");
}

/** The day after an ISO date. */
function dayAfter(iso: string): string {
  const day = new Date(`${iso}T12:00:00`);
  day.setDate(day.getDate() + 1);
  return toIsoDate(day);
}

const STATE_TONE: Record<Verdict["tone"], string> = {
  neutral: "text-ink",
  warn: "text-status-warn",
  bad: "text-status-bad",
};

interface TodayData {
  weeks: PlanWeek[];
  status: RecoveryStatus | null;
}

/**
 * ① 今日やること: one answer in the heading, then what it rests on — the
 * coach's note with its point to stop at, the steps, and the body's state.
 */
function Today({
  weeks,
  status,
  baseline,
  todayIso,
}: TodayData & {
  baseline: WellnessBaselineDeviation | null;
  todayIso: string;
}): JSX.Element {
  const prescription = prescriptionOn(weeks, todayIso);
  const activities = todayActivities(weeks, todayIso);
  const verdict = homeVerdict(status, prescription, activities, todayIso);
  const review =
    activities.length === 0 && needsReview(status, prescription, todayIso);
  const body = bodyState(status, baseline);
  const ahead =
    prescription != null &&
    activities.length === 0 &&
    isAhead(prescription)
      ? prescription
      : null;
  return (
    <div className="flex flex-col gap-5">
      <VerdictLine
        verdict={verdict.verdict}
        verdictTone={verdict.tone}
        rest={verdict.rest !== "" ? verdict.rest : null}
        lead={
          review ? (
            <>
              回復が低く、今日の計画はその前に決めたものです。
              <CliCommand>/daily-checkin</CliCommand> で相談できます。
            </>
          ) : (
            (ahead?.rationale ?? null)
          )
        }
      />
      {ahead != null && review && (
        <div className="flex flex-col gap-1 border-l-2 border-hairline pl-4">
          <p className="font-mono text-xs text-ink-muted">元のメニュー</p>
          <SessionSummary prescription={ahead} />
        </div>
      )}
      {ahead != null && !review && <SessionDetail prescription={ahead} />}
      {body != null && (
        <p className="max-w-[640px] text-[15px] leading-[1.7] text-ink-soft">
          <strong className={STATE_TONE[body.tone]}>{body.label}。</strong>
          {body.reasons}
          {status?.date != null && status.date !== todayIso && (
            <span className="text-ink-muted">
              （{shortDate(status.date)} の記録）
            </span>
          )}
          <Link
            to="/condition"
            className="ml-2 font-mono text-[13px] whitespace-nowrap"
          >
            体調 →
          </Link>
        </p>
      )}
    </div>
  );
}

/** A session's name, cap, steps and note, where it is not the heading. */
function SessionSummary({
  prescription,
}: {
  prescription: Prescription;
}): JSX.Element {
  const rest = prescription.session_type === "rest";
  if (prescription.status === "skipped") {
    return (
      <p className="text-[17px] text-ink-muted">
        {sessionName(prescription)}はやめました
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[17px] text-ink">
        <strong>{rest ? "休養日" : sessionName(prescription)}</strong>
        {prescription.hr_high != null && (
          <span className="ml-2 text-[15px] text-ink-soft">
            心拍 {prescription.hr_high} 以下
          </span>
        )}
      </p>
      {/* Before the steps: it says on what condition they are run at all. */}
      {prescription.rationale != null && prescription.rationale !== "" && (
        <p className="max-w-[640px] text-[15px] leading-[1.7] text-ink-soft">
          {prescription.rationale}
        </p>
      )}
      <SessionDetail prescription={prescription} />
    </div>
  );
}

/** The four numbers of the morning, each linked to the page that owns it. */
function vitalsItems(
  { load, recovery, status }: VitalsData,
  baseline: WellnessBaselineDeviation | null,
): VitalItem[] {
  const hrv = recovery?.hrv ?? null;
  const rhr = recovery?.rhr ?? null;
  const acwr = load?.current ?? null;

  const readiness = baseline?.readiness ?? null;
  const hrvLine = hrvNote(baseline?.hrv ?? null, hrv);
  const rhrBaseline = baseline?.rhr ?? null;
  const rhrShown = rhrBaseline?.today ?? rhr?.median_7d ?? null;

  return [
    {
      label: "HRV 夜間",
      value: hrv?.latest_ms != null ? formatNumber(hrv.latest_ms, 0) : "—",
      unit: "ms",
      note: hrvLine.note,
      noteTone: hrvLine.warn ? "warn" : "muted",
      to: "/condition#recovery",
    },
    {
      label: "安静時心拍",
      // Last night's reading, because that is what the note judges. The 7-day
      // median stands in only when the night was not recorded (#1758).
      value: rhrShown != null ? formatNumber(rhrShown, 0) : "—",
      unit: "bpm",
      note: usualNote(rhrBaseline) ?? "7日中央値",
      noteTone: rhrBaseline?.adverse === true ? "warn" : "muted",
      to: "/condition#recovery",
    },
    {
      label: "睡眠 / 準備度",
      value: (
        <>
          {status?.sleep_score != null
            ? formatNumber(status.sleep_score, 0)
            : "—"}
          <span className="mx-1.5 text-[13px] text-ink-muted">/</span>
          {status?.training_readiness != null
            ? formatNumber(status.training_readiness, 0)
            : "—"}
        </>
      ),
      // The cell already carries the sleep score; what it was missing is how
      // long the night was, which is the number a reader checks a low score
      // against. Body Battery has its own cell on Condition, so repeating it
      // here spent the line on a number shown elsewhere (#1153).
      note: [
        `睡眠 ${formatSleepDuration(status?.sleep_seconds)}`,
        readiness?.adverse === true ? `準備度は${usualNote(readiness) ?? "低い"}` : "",
      ]
        .filter((part) => part !== "")
        .join(" · "),
      noteTone: readiness?.adverse === true ? "warn" : "muted",
      to: "/condition#today",
    },
    {
      label: "負荷 ACWR",
      value:
        acwr?.acwr != null && acwr.status !== "insufficient_data"
          ? formatNumber(acwr.acwr, 2)
          : "—",
      note:
        acwr != null
          ? `${ACWR_LABELS[acwr.status]} · 直近7日 ${formatNumber(acwr.acute_load_7d, 1)}km`
          : "直近7日 —",
      noteTone: acwr != null ? (ACWR_TONE[acwr.status] ?? "muted") : "muted",
      to: "/condition#training-load",
    },
  ];
}

/**
 * Home: the morning brief. It reads as one page top-down — what to do today
 * and why, what tomorrow asks for, the four numbers behind it, the week it sits
 * in, and how far the season has come.
 *
 * Every block keeps its own `QueryBoundary` (#895): one broken endpoint
 * degrades into a retryable alert in place of that block instead of replacing
 * the brief with a banner. Supplementary readings (the wellness baseline, the
 * race readiness and the goal) enrich a block rather than being one, so they
 * degrade away silently.
 */
export default function Dashboard() {
  usePageTitle("ホーム");
  const recoveryStatusQuery = useRecoveryStatus();
  const loadQuery = useTrainingLoad();
  const recoveryQuery = useRecoveryTrend();
  const monthPlanQuery = useMonthPlan();
  const reviewsQuery = useWeeklyReviews(1);
  const activitiesQuery = useActivities();
  const baselineQuery = useWellnessBaselineDeviation();
  const readinessQuery = useRaceReadiness();
  const goalQuery = useGoal();

  const todayIso = toIsoDate(new Date());
  const baseline = baselineQuery.data ?? null;
  const weeks = monthPlanQuery.data?.weeks;
  const currentWeek = Array.isArray(weeks)
    ? (weeks.find(
        (week) => week.week_start <= todayIso && todayIso <= week.week_end,
      ) ?? null)
    : null;

  const tomorrowIso = dayAfter(todayIso);
  // A month's plan ends with the week of its last day, so on a week's last day
  // tomorrow can sit in the next month's.
  const tomorrowElsewhere =
    weeks !== undefined &&
    !weeks.some((week) => week.days.some((day) => day.date === tomorrowIso));
  const nextMonthQuery = useMonthPlan(
    tomorrowIso.slice(0, 7),
    tomorrowElsewhere,
  );
  const tomorrow = prescriptionOn(
    (tomorrowElsewhere ? nextMonthQuery.data?.weeks : weeks) ?? [],
    tomorrowIso,
  );

  // The heading is the plan's, so only a missing plan fails it; a recovery
  // reading that did not load leaves out the reason under it. It waits for
  // both, and for the baseline the reason names, so that it appears once.
  const todayQuery: QueryLike<TodayData> = {
    data:
      weeks === undefined ||
      recoveryStatusQuery.isPending ||
      baselineQuery.isPending
        ? undefined
        : { weeks, status: recoveryStatusQuery.data ?? null },
    error: monthPlanQuery.error,
    refetch: monthPlanQuery.refetch,
  };

  // The vitals row reads as one block, so it gets one boundary: it shows the
  // first failure (retrying all three) and otherwise renders as soon as any
  // reading lands, letting the rest fill in behind their placeholders.
  const vitalsQuery: QueryLike<VitalsData> = {
    data:
      loadQuery.data === undefined &&
      recoveryQuery.data === undefined &&
      recoveryStatusQuery.data === undefined
        ? undefined
        : {
            load: loadQuery.data ?? null,
            recovery: recoveryQuery.data ?? null,
            status: recoveryStatusQuery.data ?? null,
          },
    error: loadQuery.error ?? recoveryQuery.error ?? recoveryStatusQuery.error,
    refetch: () => {
      loadQuery.refetch();
      recoveryQuery.refetch();
      recoveryStatusQuery.refetch();
    },
  };

  // The plan carries the week; the review only adds the coach's note, so a
  // missing review must not fail the block.
  const weekQuery: QueryLike<WeekData> = {
    data:
      monthPlanQuery.data === undefined && reviewsQuery.data === undefined
        ? undefined
        : {
            plan: monthPlanQuery.data ?? null,
            review: reviewsQuery.data?.[0] ?? null,
          },
    error: monthPlanQuery.error ?? reviewsQuery.error,
    refetch: () => {
      monthPlanQuery.refetch();
      reviewsQuery.refetch();
    },
  };

  return (
    <div className="flex flex-col gap-12">
      <div className="flex flex-col gap-8">
        {/* ① 今日やること */}
        <QueryBoundary label="今日のメニュー" query={todayQuery}>
          {(data) => (
            <Today {...data} baseline={baseline} todayIso={todayIso} />
          )}
        </QueryBoundary>

        {/* 明日: 前の晩に知りたいこと */}
        {tomorrow != null && (
          <section
            aria-label="明日"
            className="flex flex-col gap-2 border-t border-hairline pt-4"
          >
            <SectionHeading
              as="h2"
              title="明日"
              note={formatDateLabel(tomorrowIso)}
            />
            <SessionSummary prescription={tomorrow} />
          </section>
        )}
      </div>

      {/* ② 今朝の数値: 判定を支える4つの読み */}
      <QueryBoundary label="今朝の数値" query={vitalsQuery}>
        {(vitals) => (
          <VitalsRow
            ariaLabel="今朝の数値"
            items={vitalsItems(vitals, baseline)}
          />
        )}
      </QueryBoundary>

      {/* 週の解説が作れていないときだけの1行 */}
      <NarrationNotice />

      {/* ③ 今週: 7日のかたちとコーチのひとこと */}
      <QueryBoundary label="今週" query={weekQuery}>
        {({ plan, review }) => {
          const recommendation =
            review?.review_data?.recommendations?.[0] ?? null;
          if (currentWeek == null && recommendation == null) {
            return (
              <section aria-label="今週" className="flex flex-col gap-4">
                <SectionHeading as="h2" title="今週" />
                <EmptyState
                  message="週次レビューがまだありません"
                  hint={
                    <>
                      CLI <CliCommand>/weekly-review</CliCommand> で生成できます
                    </>
                  }
                />
              </section>
            );
          }
          return (
            <section aria-label="今週" className="flex flex-col gap-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <div className="min-w-0 grow">
                  <SectionHeading
                    as="h2"
                    title="今週"
                    note={
                      currentWeek != null
                        ? weekCaption(plan, currentWeek)
                        : undefined
                    }
                  />
                </div>
                <Link to="/plan" className="font-mono text-[13px]">
                  月間計画 →
                </Link>
              </div>

              {currentWeek != null && (
                <WeekStrip
                  week={currentWeek}
                  weekStartDay={plan?.week_start_day ?? 0}
                  todayIso={todayIso}
                />
              )}

              {recommendation != null && review != null && (
                <CoachNote
                  source={{
                    label: `週次レビュー ${shortDay(review.week_start_date)} →`,
                    to: `/weekly-reviews/${review.week_start_date}`,
                  }}
                >
                  {recommendation}
                </CoachNote>
              )}
            </section>
          );
        }}
      </QueryBoundary>

      {/* ④ 進捗: レースまでの距離と前回のラン */}
      <QueryBoundary label="進捗" query={activitiesQuery}>
        {(activities) => (
          <ProgressRow
            readiness={readinessQuery.data ?? null}
            goals={goalQuery.data?.goals ?? null}
            activities={activities}
          />
        )}
      </QueryBoundary>
    </div>
  );
}
