import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  useActivities,
  useGoal,
  useMonthPlan,
  useTrainingBlocks,
  useWeeklyReviews,
} from "../../api/hooks";
import type { QueryLike } from "../../components/QueryBoundary";
import { usePageTitle } from "../../hooks/usePageTitle";
import type {
  ActivitySummary,
  GoalRace,
  MonthPlan,
  PlanWeek,
  TrainingBlockDetail,
} from "../../types";
import { toIsoDate } from "../../utils/format";
import { distanceRun, ladderStepOn, plannedRuns, wasRun } from "../../utils/planDay";
import { phaseLabel } from "../../utils/planLabels";
import { monthSummary } from "../../utils/planSummary";
import { formatMonthLabel, shiftMonth } from "../../utils/week";
import { addDays, daysBetween, longDate, shortDate, weekday } from "../dates";
import { isOver } from "../goal/race";
import { easyPace } from "../home/days";
import {
  Caption,
  DateHeading,
  Failed,
  Leads,
  Loaded,
  LongText,
  NextLink,
  Prose,
  Section,
  Statement,
  Waiting,
  WIDE_SPACE,
} from "../parts";
import { weekOfBlock } from "../week/block";
import { sentence } from "../week/sessions";
import WeekTable from "../week/WeekTable";
import { blockRules, currentBlock } from "./blockInfo";
import Blocks from "./Blocks";
import Key from "./Key";
import LongFigure from "./LongFigure";
import {
  capText,
  changedRuns,
  longWeeks,
  monthsBetween,
  PAST_WEEKS,
} from "./longWeeks";
import { useMonthPlans } from "./useMonthPlans";
import { monthText, monthWeeks, type MonthWeek } from "./monthDays";
import MonthFigure from "./MonthFigure";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const MONTH_KEY: [string, string][] = [
  ["nx-f-run", "ロングとポイント練習"],
  ["nx-f-run-soft", "そのほかのラン"],
  ["nx-bar-changed", "中身を変えた"],
  ["nx-f-ink", "レース"],
  ["nx-bar-ahead", "これから"],
  ["nx-bar-missed", "走らなかった"],
];

/** The race the plan leads to: the next A race, else the next one. */
function nextRace(
  goals: GoalRace[],
  today: string,
): (GoalRace & { race_date: string }) | null {
  const ahead = goals
    .flatMap((race) =>
      race.race_date != null && !isOver(race, today)
        ? [{ ...race, race_date: race.race_date }]
        : [],
    )
    .sort((a, b) => a.race_date.localeCompare(b.race_date));
  return (
    ahead.find((race) => (race.priority ?? "").toUpperCase() === "A") ??
    ahead[0] ??
    null
  );
}

function Countdown({ goals, today }: { goals: GoalRace[]; today: string }) {
  const race = nextRace(goals, today);
  if (race == null) {
    return <DateHeading>これからのレースはまだ登録されていません</DateHeading>;
  }
  const days = daysBetween(today, race.race_date);
  return (
    <>
      <DateHeading>
        {race.race_name ?? "目標のレース"}
        {WIDE_SPACE}
        {longDate(race.race_date)}
      </DateHeading>
      <Leads
        items={[
          days === 0
            ? { label: "本番", value: "今日" }
            : { label: "本番まで", value: String(days), unit: "日" },
        ]}
      />
    </>
  );
}

function LongRuns({
  blocks,
  runs,
  today,
  weekStart,
  pace,
}: {
  blocks: TrainingBlockDetail[];
  runs: ActivitySummary[];
  today: string;
  weekStart: string;
  pace: number | null;
}) {
  const [everything, setEverything] = useState(false);
  // What each week was asked for, and which runs replaced it, is in the plan
  // of its month. The coming week can be prescribed already.
  const first = everything
    ? (blocks.flatMap((block) => block.start_date ?? []).sort()[0] ?? weekStart)
    : weekStart;
  const plans = useMonthPlans(
    monthsBetween(
      [first, addDays(weekStart, -7 * PAST_WEEKS)].sort()[0],
      addDays(weekStart, 7),
    ),
  );
  const known = plans.flatMap(({ data }) => data ?? []);
  const missing = plans.filter(({ error }) => error != null);
  const given = {
    blocks,
    runs,
    planWeeks: known.flatMap((plan) => plan.weeks),
    today,
    weekStart,
    pace,
    changed: changedRuns(known),
  };
  const weeks = longWeeks({ ...given, everything });
  const hasMore =
    everything ||
    longWeeks({ ...given, everything: true }).length > weeks.length;
  const past = weeks.filter((week) => !week.ahead);
  const ahead = weeks.filter((week) => week.ahead && week.plannedKm != null);
  const key: [string, string][] = [
    ["nx-f-run", "その週でいちばん長いラン"],
    ...(past.some((week) => week.changed)
      ? [["nx-bar-changed", "中身を変えたラン"] as [string, string]]
      : []),
    ["nx-f-usual", "週の合計"],
    ...(past.some((week) => week.plannedKm != null)
      ? [["nx-s-planned", "予定の距離"] as [string, string]]
      : []),
    ...(past.some((week) => week.longest?.race_name != null)
      ? [["nx-f-ink", "レース"] as [string, string]]
      : []),
    ...(ahead.length > 0
      ? [["nx-bar-ahead", "これからのロング"] as [string, string]]
      : []),
    ...(ahead.some((week) => week.fastKm > 0)
      ? [["nx-bar-main", "そのうち本番ペース"] as [string, string]]
      : []),
  ];
  return (
    <Section
      title="週のロング km"
      link={
        hasMore && (
          <button
            type="button"
            className="nx-button"
            aria-pressed={everything}
            onClick={() => setEverything(!everything)}
          >
            {everything ? "最近の週だけ見る" : "終わった期間も見る"}
          </button>
        )
      }
    >
      <div className="nx-plan-figure">
        <LongFigure key={String(everything)} weeks={weeks} />
      </div>
      {missing.length > 0 && (
        <Failed
          label="一部の週の予定"
          onRetry={() => missing.forEach((plan) => void plan.refetch())}
        />
      )}
      <Key items={key} />
      <Caption>{capText(weeks)}</Caption>
    </Section>
  );
}

function ThisWeek({
  plan,
  week,
  today,
}: {
  plan: MonthPlan;
  week: PlanWeek | null;
  today: string;
}) {
  const block = week == null ? null : weekOfBlock(plan.blocks, week);
  const km = week == null ? 0 : distanceRun(week.days);
  return (
    <Section
      title={block == null ? "今週" : `今週${WIDE_SPACE}${block.title}`}
      link={
        week?.review_exists === true && (
          <NextLink to={`/weekly-reviews/${week.week_start}`}>
            週のレビュー
          </NextLink>
        )
      }
    >
      {week == null ? (
        <Prose>今週の計画はまだありません。</Prose>
      ) : (
        <>
          <Prose>
            {km > 0
              ? `今週はここまで${km.toFixed(1)}km走りました。`
              : "今週はまだ走っていません。"}
          </Prose>
          {week.days.every((day) => day.prescriptions.length === 0) && (
            <Prose>
              今週のメニューはまだ決まっていません。
              <code className="nx-command">/weekly-review</code> で作れます。
            </Prose>
          )}
          <WeekTable
            label="今週"
            days={week.days}
            todayIso={today}
            ladderOn={(date) => ladderStepOn(week, date, today)}
          />
        </>
      )}
    </Section>
  );
}

/** The coach's word on the reviewed week, while that week is in view. */
function CoachWord({ today }: { today: string }) {
  const reviews = useWeeklyReviews(1);
  if (reviews.error != null) {
    return (
      <Failed label="週のレビュー" onRetry={() => void reviews.refetch()} />
    );
  }
  const review = reviews.data?.[0];
  const advice = review?.review_data?.recommendations?.[0];
  if (
    review == null ||
    advice == null ||
    Math.abs(daysBetween(review.week_start_date, today)) > 13
  ) {
    return null;
  }
  return (
    <Section
      title="コーチから"
      link={
        <NextLink to={`/weekly-reviews/${review.week_start_date}`}>
          {longDate(review.week_start_date)}の週のレビュー
        </NextLink>
      }
    >
      <Prose>{advice}</Prose>
    </Section>
  );
}

/** Each week of the month: its review, its phase, and how much was run. */
function WeekLinks({ weeks, plan }: { weeks: MonthWeek[]; plan: MonthPlan }) {
  return (
    <table className="nx-table" aria-label="週ごとのまとめ">
      <thead>
        <tr>
          <th scope="col">週</th>
          <th scope="col">走った本数</th>
          <th scope="col">距離</th>
        </tr>
      </thead>
      <tbody>
        {weeks.map(({ week, km }) => {
          const runs = week.days.flatMap(plannedRuns);
          const name = `${shortDate(week.week_start)}–${shortDate(week.week_end)}`;
          const block = weekOfBlock(plan.blocks, week);
          return (
            <tr key={week.week_start}>
              <th scope="row">
                {week.review_exists ? (
                  <NextLink to={`/weekly-reviews/${week.week_start}`}>
                    {name}のレビュー
                  </NextLink>
                ) : (
                  name
                )}
                {block != null && <small>{block.title}</small>}
              </th>
              <td>
                {runs.length > 0
                  ? `予定${runs.length}本中${runs.filter(wasRun).length}本`
                  : week.days.some((day) => day.prescriptions.length > 0)
                    ? "ランの予定なし"
                    : "メニューなし"}
              </td>
              <td>{km > 0 ? `${km.toFixed(1)}km` : "–"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function monthName(month: string, today: string): string {
  return month.slice(0, 4) === today.slice(0, 4)
    ? `${Number(month.slice(5))}月`
    : formatMonthLabel(month);
}

function Month({
  month,
  plan,
  runs,
  pace,
  today,
  onMonth,
}: {
  month: string;
  plan: QueryLike<MonthPlan>;
  runs: ActivitySummary[];
  pace: number | null;
  today: string;
  onMonth: (month: string) => void;
}) {
  const current = today.slice(0, 7);
  const step = (by: number, name: string) => {
    const to = shiftMonth(month, by);
    return (
      <button
        type="button"
        className="nx-button"
        aria-label={name}
        onClick={() => onMonth(to)}
      >
        {Number(to.slice(5))}月
      </button>
    );
  };
  return (
    <Section
      title={`${monthName(month, today)}${WIDE_SPACE}走った距離 km`}
      link={
        <span className="nx-steps">
          {month !== current && (
            <button
              type="button"
              className="nx-button"
              onClick={() => onMonth(current)}
            >
              今月
            </button>
          )}
          {step(-1, "前の月")}
          {step(1, "次の月")}
        </span>
      }
    >
      <Loaded label="月の計画" query={plan}>
        {(data) => {
          const weeks = monthWeeks(data, today, runs, pace);
          const text = monthText(monthSummary(data, today));
          const empty = weeks.every(({ days }) =>
            days.every((day) => day.look === "none"),
          );
          return (
            <>
              {empty ? (
                <Prose>この月は、予定も走った記録もまだありません。</Prose>
              ) : (
                <>
                  <div className="nx-plan-figure">
                    <MonthFigure
                      key={month}
                      weeks={weeks}
                      label={`${formatMonthLabel(month)}の計画と実績`}
                      todayIso={today}
                    />
                  </div>
                  <Key items={MONTH_KEY} />
                  {weeks.some(({ days }) =>
                    days.some((day) => day.estimated && day.km > 0),
                  ) && (
                    <Caption>
                      時間で決めた日の距離は、この4週間のイージーのペースで出した目安です。
                    </Caption>
                  )}
                </>
              )}
              {text !== "" && <Prose>{text}</Prose>}
              <WeekLinks weeks={weeks} plan={data} />
              <Caption>
                <NextLink to="/weekly-reviews">週のレビューの一覧</NextLink>
              </Caption>
            </>
          );
        }}
      </Loaded>
    </Section>
  );
}

/** 計画: how this month builds towards the race. */
export default function NextPlan({
  today = toIsoDate(new Date()),
}: {
  /** Injectable clock for tests. */
  today?: string;
}) {
  const [params, setParams] = useSearchParams();
  const asked = params.get("month");
  const current = today.slice(0, 7);
  const month = asked != null && MONTH.test(asked) ? asked : current;
  usePageTitle(`計画 ${formatMonthLabel(month)}`);

  const goal = useGoal();
  const blocks = useTrainingBlocks();
  const activities = useActivities();
  const now = useMonthPlan(current);
  const shown = useMonthPlan(month);
  // At the end of a month the next long run is in the following one.
  const needsNext =
    now.data != null && monthSummary(now.data, today).nextLong == null;
  const next = useMonthPlan(shiftMonth(current, 1), needsNext);
  const nextLong =
    now.data == null
      ? null
      : monthSummary(now.data, today, next.data ?? null).nextLong;

  const runs = activities.data ?? [];
  const pace = easyPace(runs, today);
  const thisWeek =
    now.data?.weeks.find(
      (week) => week.week_start <= today && today <= week.week_end,
    ) ?? null;
  // Without the month's plan the weeks are cut on Mondays.
  const weekStart =
    thisWeek?.week_start ?? addDays(today, -((weekday(today) + 6) % 7));
  const block = currentBlock(blocks.data ?? [], today);
  const purpose = block?.purpose?.trim() ?? "";
  const rules = block == null ? "" : blockRules(block);

  return (
    <>
      <Loaded label="目標のレース" query={goal}>
        {(data) => <Countdown goals={data.goals} today={today} />}
      </Loaded>
      {(now.isPending || (needsNext && next.isPending)) && <Waiting />}
      {nextLong != null && (
        <Statement>
          次のロングは{longDate(nextLong.date)}の{nextLong.target}
        </Statement>
      )}
      {block != null && (purpose !== "" || rules !== "") && (
        <Caption>{phaseLabel(block.phase)}期のねらい</Caption>
      )}
      {purpose !== "" && <LongText text={sentence(purpose)} />}
      {rules !== "" && <Prose>{rules}</Prose>}

      {blocks.isPending || activities.isPending || now.isPending ? (
        <Waiting />
      ) : activities.error != null || blocks.error != null ? (
        // Bars without the runs or the plan would say that there is none.
        <Section title="週のロング km">
          {activities.error != null && (
            <Failed label="ラン" onRetry={() => void activities.refetch()} />
          )}
          {blocks.error != null && (
            <Failed label="ロングの予定" onRetry={() => void blocks.refetch()} />
          )}
        </Section>
      ) : (
        <LongRuns
          blocks={blocks.data ?? []}
          runs={runs}
          today={today}
          weekStart={weekStart}
          pace={pace}
        />
      )}

      <Loaded label="今週の計画" query={now}>
        {(data) => <ThisWeek plan={data} week={thisWeek} today={today} />}
      </Loaded>
      <CoachWord today={today} />

      <Month
        month={month}
        plan={shown}
        runs={runs}
        pace={pace}
        today={today}
        onMonth={(to) => {
          const changed = new URLSearchParams(params);
          changed.set("month", to);
          setParams(changed);
        }}
      />

      <Section title="長期計画" link={<NextLink to="/goal">目標</NextLink>}>
        <Loaded label="長期計画" query={blocks}>
          {(data) =>
            data.length === 0 ? (
              <Prose>
                長期計画はまだ登録されていません。
                <code className="nx-command">/plan-block</code> で登録できます。
              </Prose>
            ) : (
              <Blocks blocks={data} today={today} />
            )
          }
        </Loaded>
      </Section>
    </>
  );
}
