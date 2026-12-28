import {
  useActivities,
  useDailyLoad,
  useDailyWellness,
  useGoal,
  useMonthPlan,
  useNarrationNotice,
  useRaceReadiness,
  useRecoveryStatus,
  useTrainingLoad,
  useWeeklyReviews,
  useWellnessBaselineDeviation,
} from "../../api/hooks";
import type { QueryLike } from "../../components/QueryBoundary";
import { usePageTitle } from "../../hooks/usePageTitle";
import { RECOVERY_STATE_LABELS } from "../../labels/recovery";
import type {
  ActivitySummary,
  GoalRace,
  MonthPlan,
  PlanWeek,
  RaceReadiness,
  RecoveryStatus,
} from "../../types";
import { formatPaceValue, toIsoDate } from "../../utils/format";
import { distanceRun, ladderStepOn } from "../../utils/planDay";
import { phaseLabel } from "../../utils/planLabels";
import { pickFeaturedRace } from "../../utils/race";
import { runLabel } from "../../utils/runKind";
import { needsReview, prescriptionOn } from "../../utils/verdict";
import { metricReading, type MetricReading } from "../condition/reading";
import { addDays, daysBetween, longDate, weekdayName } from "../dates";
import {
  Caption,
  DateHeading,
  Failed,
  Leads,
  Loaded,
  NextLink,
  Prose,
  Section,
  Waiting,
  WIDE_SPACE,
} from "../parts";
import WeekTable from "../week/WeekTable";
import { AHEAD_DAYS, homeDays, PAST_DAYS } from "./days";
import HomeFigure from "./HomeFigure";
import RaceScale from "./RaceScale";
import RunNote from "./RunNote";
import Today, { Tomorrow } from "./Today";

const LOW_STATES = new Set<string>(["rest", "easy"]);

/** How recovered the body is, and which readings say so. */
function bodySentence(
  status: RecoveryStatus | null,
  readings: MetricReading[],
  todayIso: string,
): string {
  const parts: string[] = [];
  if (status?.date !== todayIso) {
    parts.push("今朝の記録はまだ届いていません。");
  }
  if (status?.date == null) {
    return parts.join("");
  }
  const morning =
    status.date === todayIso ? "今朝" : `${longDate(status.date)}の朝`;
  const state = RECOVERY_STATE_LABELS[status.recommendation];
  parts.push(`${morning}${state.startsWith("回復は") ? "の" : "は"}${state}です。`);
  const out = readings.filter((reading) => reading.out.at(-1) === true);
  if (out.length > 0) {
    parts.push(
      `${out.map(({ label }) => label).join(out.length > 2 ? "、" : "と")}が、いつもの範囲を外れています。`,
    );
  } else if (LOW_STATES.has(status.recommendation)) {
    // Low without a reading out of its range: say what the verdict rests on.
    if (status.reasons.length > 0) {
      parts.push(
        `${status.reasons[0].replace("Training Readiness", "準備度").replace("Body Battery", "ボディバッテリー")}。`,
      );
    }
  } else if (
    readings.length > 0 &&
    readings.every(({ latest, band }) => latest != null && band != null)
  ) {
    parts.push(
      `${readings.map(({ label }) => label).join("、")}は、どれもいつもの範囲です。`,
    );
  }
  return parts.join("");
}

/** The two weeks around today, and the body on each morning up to today. */
function Body({
  weeks,
  runs,
  todayIso,
}: {
  weeks: PlanWeek[];
  runs: ActivitySummary[];
  todayIso: string;
}) {
  const wellness = useDailyWellness();
  const baseline = useWellnessBaselineDeviation();
  const status = useRecoveryStatus();
  const load = useTrainingLoad();
  const loads = useDailyLoad(todayIso, PAST_DAYS + 1);
  // The range decides what is red, so the numbers wait for it.
  if (wellness.isPending || baseline.isPending || status.isPending) {
    return <Waiting />;
  }
  const mornings = wellness.data ?? [];
  const readings =
    mornings.length === 0
      ? []
      : (["rhr", "readiness", "hrv"] as const).map((key) =>
          metricReading(key, mornings, baseline.data?.[key] ?? null),
        );
  const days = homeDays({
    today: todayIso,
    runs,
    weeks,
    wellness: mornings,
    loads: loads.data ?? [],
  });
  const estimated = days.some((day) => day.plannedKm > 0);
  return (
    <>
      {status.error == null && (
        <Prose>{bodySentence(status.data ?? null, readings, todayIso)}</Prose>
      )}
      {(
        [
          ["回復の状態", status],
          ["朝の記録", wellness],
          ["いつもの範囲", baseline],
          ["負荷", load.error != null ? load : loads],
        ] as const
      ).map(
        ([label, query]) =>
          query.error != null && (
            <Failed
              key={label}
              label={label}
              onRetry={() => void query.refetch()}
            />
          ),
      )}
      <div className="nx-home-figure">
        <HomeFigure
          days={days}
          readings={readings}
          wellness={mornings}
          load={load.data?.current ?? null}
        />
      </div>
      <Caption>
        {readings.length > 0 &&
          "赤は、今朝いつもの範囲を外れた値と、3日以上続けて外れた日、負荷が目安の1.3を超えた日です。"}
      </Caption>
      <Caption>
        {estimated &&
          "時間で決めた日の距離は、この4週間のイージーのペースで出した目安です。"}
        {loads.data != null && "負荷は、最後に走った日までで出しています。"}
      </Caption>
    </>
  );
}

function LastRun({
  run,
  todayIso,
}: {
  run: ActivitySummary | undefined;
  todayIso: string;
}) {
  if (run?.activity_date.slice(0, 10) === todayIso) {
    // The page opens with it.
    return null;
  }
  return (
    <Section
      title="前回のラン"
      link={<NextLink to="/activities">すべてのラン</NextLink>}
    >
      {run == null ? (
        <Prose>ランの記録がまだありません。</Prose>
      ) : (
        <>
          <Prose>
            {longDate(run.activity_date)} {weekdayName(run.activity_date)}曜{" "}
            <NextLink to={`/activities/${run.activity_id}`}>
              {run.race_name ?? runLabel(run)}
            </NextLink>
          </Prose>
          <Leads
            small
            items={[
              {
                label: "距離",
                value: run.total_distance_km?.toFixed(1) ?? null,
                unit: "km",
              },
              {
                label: "平均ペース",
                value:
                  run.avg_pace_seconds_per_km != null
                    ? formatPaceValue(run.avg_pace_seconds_per_km)
                    : null,
                unit: "/km",
              },
              {
                label: "平均心拍",
                value:
                  run.avg_heart_rate != null
                    ? String(Math.round(run.avg_heart_rate))
                    : null,
              },
            ]}
          />
          <RunNote run={run} />
        </>
      )}
    </Section>
  );
}

/** "ビルド期の2週目", and how long the block is. */
function blockOf(
  plan: MonthPlan,
  week: PlanWeek,
): { title: string; length: string } | null {
  for (const { phase, start_date: start, end_date: end } of plan.blocks) {
    if (
      start != null &&
      end != null &&
      start <= week.week_end &&
      week.week_start <= end
    ) {
      const index = Math.floor(daysBetween(start, week.week_start) / 7) + 1;
      const total = Math.ceil((daysBetween(start, end) + 1) / 7);
      return {
        title: `${phaseLabel(phase)}期の${Math.max(1, index)}週目`,
        length: `${phaseLabel(phase)}期は全部で${total}週です。`,
      };
    }
  }
  return null;
}

function ThisWeek({
  plan,
  onHold,
  todayIso,
}: {
  plan: MonthPlan;
  /** The page opens by asking to review today's session. */
  onHold: boolean;
  todayIso: string;
}) {
  const reviews = useWeeklyReviews(1);
  const week = plan.weeks.find(
    (candidate) =>
      candidate.week_start <= todayIso && todayIso <= candidate.week_end,
  );
  // Once something was run, the page opens with the run and not the session.
  const today =
    week?.days.find((day) => day.date === todayIso)?.activities.length === 0
      ? prescriptionOn(plan.weeks, todayIso)
      : null;
  const review = reviews.data?.[0];
  const advice = review?.review_data?.recommendations?.[0];
  const block = week == null ? null : blockOf(plan, week);
  const km = week == null ? 0 : distanceRun(week.days);
  return (
    <>
      <Section
        title={block == null ? "今週" : `今週${WIDE_SPACE}${block.title}`}
        link={
          week?.review_exists === true ? (
            <NextLink to={`/weekly-reviews/${week.week_start}`}>
              週のレビュー
            </NextLink>
          ) : (
            <NextLink to="/plan">計画</NextLink>
          )
        }
      >
        {week == null ? (
          <Prose>今週の計画はまだありません。</Prose>
        ) : (
          <>
            <Prose>
              {block?.length}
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
              todayIso={todayIso}
              ladderOn={(date) => ladderStepOn(week, date, todayIso)}
              givenAbove={
                today == null
                  ? null
                  : {
                      prescriptionId: today.prescription_id,
                      note: onHold ? "走る前に見直し" : "",
                    }
              }
            />
          </>
        )}
      </Section>
      {reviews.error != null && (
        <Failed
          label="週のレビュー"
          onRetry={() => void reviews.refetch()}
        />
      )}
      {review != null && advice != null && (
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
      )}
    </>
  );
}

/** One line while last week's note should exist and does not (#1880). */
function NoteMissing() {
  const notice = useNarrationNotice().data;
  if (notice == null) {
    return null;
  }
  return (
    <p role="status" className="nx-prose">
      {longDate(notice.period_start)}から{longDate(notice.period_end)}
      の週の解説を作れていません。
      {notice.reason === "sync" && "データの同期ができていません。"}
    </p>
  );
}

const SOURCE_NOTE = {
  objective: "予測は、実際のランから出した走力をもとにしています。",
  garmin_vo2max:
    "予測は、Garminの推定VO2maxをもとにしていて、速めに出ます。",
};

/** "4分34秒" */
function gapText(seconds: number): string {
  const whole = Math.abs(Math.round(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  return [
    ...(hours > 0 ? [`${hours}時間`] : []),
    ...(minutes > 0 ? [`${minutes}分`] : []),
    ...(whole % 60 > 0 ? [`${whole % 60}秒`] : []),
  ].join("");
}

function Race({
  goals,
  readiness,
  todayIso,
}: {
  goals: GoalRace[];
  readiness: RaceReadiness | null;
  todayIso: string;
}) {
  const race = pickFeaturedRace(goals);
  const link = <NextLink to="/goal">目標</NextLink>;
  if (race == null) {
    return (
      <Section title="次のレース" link={link}>
        <Prose>
          目標のレースはまだありません。
          {readiness?.current_vdot != null &&
            `今の走力（VDOT）は${readiness.current_vdot.toFixed(1)}です。`}
        </Prose>
      </Section>
    );
  }
  const name = race.race_name ?? "目標のレース";
  const left =
    race.race_date == null ? null : daysBetween(todayIso, race.race_date);
  const title =
    left == null
      ? `${name}${WIDE_SPACE}日程未定`
      : left > 0
        ? `${name}まで${left}日`
        : `${name}${WIDE_SPACE}${left === 0 ? "今日" : "開催済み"}`;
  const target =
    race.target_time_seconds ?? readiness?.goal?.target_time_seconds ?? null;
  // The prediction is for the race the readiness was worked out against.
  const predicted =
    readiness?.goal == null || readiness.goal.race_name === race.race_name
      ? (readiness?.progress?.predicted_time_seconds ?? null)
      : null;
  const gap = predicted != null && target != null ? predicted - target : null;
  const source = readiness?.vdot_source;
  return (
    <Section title={title} link={link}>
      {predicted != null && target != null && (
        <RaceScale predicted={predicted} target={target} />
      )}
      <Prose>
        {race.race_date != null && `${longDate(race.race_date)}。`}
        {gap != null
          ? gap === 0
            ? "予測は目標と同じです。"
            : `予測は目標より${gapText(gap)}${gap < 0 ? "速い" : "遅い"}タイムです。`
          : target != null
            ? `目標は${gapText(target)}です。`
            : predicted != null
              ? `予測は${gapText(predicted)}です。`
              : readiness != null &&
                "目標のタイムはまだ決めていません。"}
        {predicted != null && source != null && SOURCE_NOTE[source]}
      </Prose>
    </Section>
  );
}

/** ホーム: what to do today, on what body, in which week, for which race. */
export default function NextHome({
  todayIso = toIsoDate(new Date()),
}: {
  /** Injectable clock for tests. */
  todayIso?: string;
}) {
  usePageTitle("ホーム");
  const plan = useMonthPlan();
  const status = useRecoveryStatus();
  const activities = useActivities();
  const readiness = useRaceReadiness();
  const goal = useGoal();

  // The days ahead can reach past the last week of the month's grid, and the
  // days behind it are read from the runs.
  const lastDay = addDays(todayIso, AHEAD_DAYS);
  const reachesOn =
    plan.data != null &&
    !plan.data.weeks.some((week) => lastDay <= week.week_end);
  const next = useMonthPlan(lastDay.slice(0, 7), reachesOn);
  const known = plan.data?.weeks ?? [];
  const weeks = [
    ...known,
    ...(next.data?.weeks ?? []).filter(
      (week) => !known.some((other) => other.week_start === week.week_start),
    ),
  ];
  const runs = activities.data ?? [];

  // The menu waits for the recovery, which can call it into question, and
  // for the runs' notes, so that it appears once; only a missing plan fails it.
  const menu: QueryLike<PlanWeek[]> = {
    data:
      plan.data === undefined || status.isPending || activities.isPending
        ? undefined
        : weeks,
    error: plan.error,
    refetch: plan.refetch,
  };

  const onHold = needsReview(
    status.data ?? null,
    prescriptionOn(weeks, todayIso),
    todayIso,
  );

  return (
    <>
      <DateHeading>
        {longDate(todayIso)} {weekdayName(todayIso)}曜
      </DateHeading>
      <div className="nx-today">
        <Loaded label="今日のメニュー" query={menu}>
          {(data) => (
            <>
              <Today
                weeks={data}
                status={status.data ?? null}
                runs={runs}
                todayIso={todayIso}
              />
              <Tomorrow weeks={data} todayIso={todayIso} />
            </>
          )}
        </Loaded>
      </div>
      <Section
        title="走る距離と体調"
        link={<NextLink to="/condition">体調をくわしく見る</NextLink>}
      >
        {plan.isPending || activities.isPending ? (
          <Waiting />
        ) : (
          <>
            {next.error != null && (
              <Failed
                label="来月の計画"
                onRetry={() => void next.refetch()}
              />
            )}
            <Body weeks={weeks} runs={runs} todayIso={todayIso} />
          </>
        )}
      </Section>
      <Loaded label="ラン" query={activities}>
        {(data) => <LastRun run={data[0]} todayIso={todayIso} />}
      </Loaded>
      <NoteMissing />
      <Loaded label="今週" query={plan}>
        {(data) => <ThisWeek plan={data} onHold={onHold} todayIso={todayIso} />}
      </Loaded>
      <Loaded label="目標" query={goal}>
        {(data) => (
          <>
            <Race
              goals={data.goals}
              readiness={readiness.data ?? null}
              todayIso={todayIso}
            />
            {readiness.error != null && (
              <Failed
                label="レースの予測"
                onRetry={() => void readiness.refetch()}
              />
            )}
          </>
        )}
      </Loaded>
    </>
  );
}
