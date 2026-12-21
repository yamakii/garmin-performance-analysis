import type { JSX, ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  useMonthPlan,
  useTrainingBlocks,
  useWeeklyReviews,
} from "../api/hooks";
import CoachNote from "../components/CoachNote";
import QueryBoundary from "../components/QueryBoundary";
import SectionBlock from "../components/SectionBlock";
import BlockLedger from "../components/plan/BlockLedger";
import MiniMonth from "../components/plan/MiniMonth";
import MonthGrid from "../components/plan/MonthGrid";
import SessionLegend from "../components/plan/SessionLegend";
import WeekList from "../components/plan/WeekList";
import { usePageTitle } from "../hooks/usePageTitle";
import { toIsoDate } from "../utils/format";
import { shortDate } from "../utils/planLabels";
import {
  type MonthSummary,
  monthSentence,
  monthSummary,
} from "../utils/planSummary";
import {
  fillWeeks,
  formatMonthLabel,
  shiftMonth,
  weekRowLabel,
} from "../utils/week";

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The month a date falls in, as `YYYY-MM`. */
function monthOf(date: Date): string {
  return toIsoDate(date).slice(0, 7);
}

/** "8月" — the neighbouring month on a navigation button. */
function shortMonthLabel(month: string): string {
  const match = /^\d{4}-(\d{2})$/.exec(month);
  return match != null ? `${Number(match[1])}月` : month;
}

const NAV_BUTTON =
  "min-h-11 rounded-sm border border-ink px-3 text-[13px] font-bold whitespace-nowrap text-ink md:min-h-9";

/**
 * 長期計画: the season's blocks (#1805). Its own query, so a failure or an
 * empty ledger only drops this section, never the month. Below md it sits
 * above the small month; from md, under the grid, which already heads its
 * weeks with the phases.
 */
function SeasonPlan({ todayIso }: { todayIso: string }): JSX.Element | null {
  const blocks = useTrainingBlocks().data ?? [];
  if (blocks.length === 0) {
    return null;
  }
  return (
    <div className="md:order-last">
      <SectionBlock title="長期計画" stacked>
        <BlockLedger blocks={blocks} todayIso={todayIso} />
      </SectionBlock>
    </div>
  );
}

/** One figure of the month's summary row. */
function Figure({
  label,
  value,
  note,
}: {
  label: string;
  value: ReactNode;
  note: string;
}): JSX.Element {
  return (
    <div className="flex flex-col gap-0.5 py-3 pr-3">
      <dt className="text-[13px] text-ink-muted">{label}</dt>
      <dd className="font-mono text-xl font-medium text-ink">{value}</dd>
      <dd className="text-xs text-ink-muted">{note}</dd>
    </div>
  );
}

/** 走った距離 / ラン / やらなかった / 次のロング — the month in four numbers. */
function MonthFigures({
  summary,
  todayIso,
}: {
  summary: MonthSummary;
  todayIso: string;
}): JSX.Element {
  const { nextLong, skippedRuns, skippedOther } = summary;
  const skipped = [
    skippedRuns > 0 ? `ラン ${skippedRuns}` : "",
    skippedOther > 0 ? `筋トレなど ${skippedOther}` : "",
  ].filter((part) => part !== "");
  return (
    <dl
      className={`order-last grid grid-cols-2 border-t border-ink border-b border-hairline md:order-none ${
        summary.isCurrent ? "md:grid-cols-4" : "md:grid-cols-3"
      }`}
    >
      <Figure
        label="走った距離"
        value={`${summary.actualKm.toFixed(1)}km`}
        note={summary.isCurrent ? `${shortDate(todayIso)} まで` : ""}
      />
      <Figure
        label="予定したラン"
        value={
          summary.runsSettled > 0
            ? `${summary.runsDone}/${summary.runsSettled}本`
            : "—"
        }
        note={
          summary.runsReplaced > 0
            ? `うち ${summary.runsReplaced}本は内容を変更`
            : ""
        }
      />
      <Figure
        label="やらなかった"
        value={`${skippedRuns + skippedOther}本`}
        note={skipped.join("・")}
      />
      {summary.isCurrent && (
        <Figure
          label="次のロング"
          value={nextLong?.target ?? "—"}
          note={
            nextLong != null
              ? [
                  shortDate(nextLong.date),
                  nextLong.hrCeiling != null
                    ? `${nextLong.hrCeiling}bpm以下`
                    : "",
                ].join(" ")
              : ""
          }
        />
      )}
    </dl>
  );
}

/**
 * "この1ヶ月どう積むか?" — the plan page (#983, rebuilt in #1761).
 *
 * The month opens with one sentence and four numbers, then the coach's word on
 * the week, then the calendar. From `md` up that is the seven-column grid;
 * below it the grid has no room, so this week is listed day by day with a
 * small month under it. Both are in the document and CSS shows one, which
 * keeps the page free of a viewport listener.
 *
 * The month lives in the URL (`?month=2026-09`), so a month is bookmarkable
 * and survives reload and back-navigation — the same rule `/activities` uses
 * for its filters (#893).
 */
export default function Plan() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get("month");
  const month =
    requested != null && MONTH_RE.test(requested)
      ? requested
      : monthOf(new Date());
  usePageTitle(`計画 ${formatMonthLabel(month)}`);
  const monthPlanQuery = useMonthPlan(month);
  const reviewsQuery = useWeeklyReviews(1);
  const todayIso = toIsoDate(new Date());
  // At the end of a month the next long run is on the following page.
  const needsNextMonth =
    month === todayIso.slice(0, 7) &&
    monthPlanQuery.data != null &&
    monthSummary(monthPlanQuery.data, todayIso).nextLong == null;
  const nextMonthQuery = useMonthPlan(shiftMonth(month, 1), needsNextMonth);

  function goToMonth(next: string) {
    const params = new URLSearchParams(searchParams);
    params.set("month", next);
    setSearchParams(params);
  }

  const previous = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);
  const review = reviewsQuery.data?.[0] ?? null;
  const recommendation = review?.review_data?.recommendations?.[0] ?? null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 md:justify-start">
        <button
          type="button"
          aria-label="前の月"
          onClick={() => goToMonth(previous)}
          className={NAV_BUTTON}
        >
          ← {shortMonthLabel(previous)}
        </button>
        <h1 className="text-[22px] leading-tight font-bold whitespace-nowrap text-ink md:text-[28px]">
          {formatMonthLabel(month)}
        </h1>
        <button
          type="button"
          aria-label="次の月"
          onClick={() => goToMonth(next)}
          className={NAV_BUTTON}
        >
          {shortMonthLabel(next)} →
        </button>
        <Link
          to="/weekly-reviews"
          className="flex min-h-11 w-full items-center text-[13px] md:ml-auto md:w-auto"
        >
          週次レビュー一覧 →
        </Link>
      </div>

      <QueryBoundary label="月間プラン" query={monthPlanQuery}>
        {(plan) => {
          const summary = monthSummary(
            plan,
            todayIso,
            needsNextMonth ? nextMonthQuery.data : null,
          );
          const sentence = monthSentence(summary);
          const weeks = fillWeeks(plan);
          const thisWeek = weeks.find(
            (week) => week.week_start <= todayIso && todayIso <= week.week_end,
          );
          // The note is about one week, so it stays off the months without it.
          const noteInView =
            recommendation != null &&
            weeks.some((week) => week.week_start === review?.week_start_date);
          return (
            <div className="flex flex-col gap-6">
              <p className="text-[17px] leading-[1.6] text-ink-soft md:text-xl">
                {sentence.lead !== "" && (
                  <span className="font-bold text-ink">{sentence.lead}</span>
                )}
                {sentence.rest}
              </p>
              <MonthFigures summary={summary} todayIso={todayIso} />
              {thisWeek != null && (
                <div className="md:hidden">
                  <WeekList
                    week={thisWeek}
                    weekStartDay={plan.week_start_day}
                    todayIso={todayIso}
                  />
                </div>
              )}
              {noteInView && review != null && (
                <section className="flex flex-col gap-1.5">
                  <h2 className="text-[13px] text-ink-muted">
                    コーチの一言（{weekRowLabel(review.week_start_date)}のレビュー）
                  </h2>
                  <CoachNote
                    source={{
                      label: "レビュー全文 →",
                      to: `/weekly-reviews/${review.week_start_date}`,
                    }}
                  >
                    {recommendation}
                  </CoachNote>
                </section>
              )}
              <SeasonPlan todayIso={todayIso} />
              <div className="md:hidden">
                <MiniMonth plan={plan} todayIso={todayIso} />
              </div>
              <div className="hidden flex-col gap-2.5 md:flex">
                <SessionLegend />
                <MonthGrid plan={plan} />
              </div>
            </div>
          );
        }}
      </QueryBoundary>
    </div>
  );
}
