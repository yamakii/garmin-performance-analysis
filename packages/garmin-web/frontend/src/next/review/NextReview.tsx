import { useState } from "react";
import { useParams } from "react-router-dom";
import {
  useActivities,
  useMonthPlan,
  useWeeklyReviewVersions,
} from "../../api/hooks";
import { usePageTitle } from "../../hooks/usePageTitle";
import type {
  ActivitySummary,
  MonthPlan,
  PlanWeek,
  WeeklyReview,
} from "../../types";
import {
  formatDateTime,
  formatDuration,
  toIsoDate,
} from "../../utils/format";
import { distanceRun, isPrescribed, ladderStepOn } from "../../utils/planDay";
import { earlierAtDistance } from "../../utils/raceDay";
import { raceTime } from "../../utils/raceTime";
import { addDays, longDate } from "../dates";
import {
  Caption,
  DateHeading,
  Failed,
  Fold,
  Leads,
  LongText,
  NextLink,
  Prose,
  Section,
  Statement,
  Waiting,
  WIDE_SPACE,
  type LeadItem,
} from "../parts";
import { amongOwn } from "../run/raceWords";
import { weekOfBlock } from "../week/block";
import WeekTable, { WeekLines } from "../week/WeekTable";
import Material from "./Material";
import {
  blankDays,
  dayName,
  figureDays,
  hasEstimate,
  isDate,
  markText,
  plain,
  runDays,
  weekName,
  weekResult,
  weekRuns,
  writtenRows,
  type FigureDay,
} from "./week";
import WeekFigure from "./WeekFigure";

function Heading({ start, todayIso }: { start: string; todayIso: string }) {
  return (
    <div className="nx-topline">
      <DateHeading>{weekName(start, todayIso)}の週</DateHeading>
      <nav aria-label="週の移動" className="nx-steps">
        <NextLink to={`/weekly-reviews/${addDays(start, -7)}`}>前の週</NextLink>
        <NextLink to={`/weekly-reviews/${addDays(start, 7)}`}>次の週</NextLink>
      </nav>
    </div>
  );
}

/** "18", or "約9" where a time was turned into a distance. */
function plannedText(km: number): string {
  const exact = Number(km.toFixed(1));
  return Math.abs(exact - km) < 1e-9 ? String(exact) : `約${Math.round(km)}`;
}

/** How far the week went, or is to go, and its longest run. */
function leadsOf(
  week: PlanWeek,
  figure: FigureDay[],
  runs: ActivitySummary[] | undefined,
  todayIso: string,
): LeadItem[] {
  const km = distanceRun(week.days);
  const ran = week.days.some((day) => day.activities.length > 0);
  const left = figure.reduce((sum, day) => sum + day.openKm, 0);
  const before =
    runs == null || runs.length === 0
      ? null
      : weekRuns(runs, addDays(week.week_start, -7)).km;
  const notes = [
    ...(ran && left > 0 ? [`予定の残りは${plannedText(left)}km`] : []),
    ...(before != null ? [`前の週は${before.toFixed(1)}km`] : []),
  ];
  const sizeOf = (day: FigureDay) => (ran ? day.km : day.openKm);
  const longest = figure.reduce((best, day) =>
    sizeOf(day) > sizeOf(best) ? day : best,
  );
  const open = figure.filter((day) => day.ahead);
  const next = open.reduce(
    (best, day) => (day.openKm > best.openKm ? day : best),
    longest,
  );
  const aheadLead = {
    label: "これからいちばん走る日",
    value: plannedText(next.openKm),
    unit: "km",
    notes: [dayName(next.date)],
  };
  return ran
    ? [
        { label: "走った距離", value: km.toFixed(1), unit: "km", notes },
        next !== longest && next.openKm > longest.km
          ? aheadLead
          : {
              label: "いちばん走った日",
              value: longest.km.toFixed(1),
              unit: "km",
              notes: [
                dayName(longest.date),
                ...(longest.runs > 1 ? [`${longest.runs}本の合計`] : []),
              ],
            },
      ]
    : left > 0
      ? [
          {
            label: "予定の距離",
            value: plannedText(left),
            unit: "km",
            notes,
          },
          { ...aheadLead, label: "いちばん走る日" },
        ]
      : // Nothing to say of a week that is neither run nor planned.
        week.week_start > todayIso
        ? []
        : [{ label: "走った距離", value: "0", unit: "km", notes }];
}

/** The race of the week: its time, and what that is among the runner's own. */
function RaceOfWeek({
  race,
  runs,
}: {
  race: ActivitySummary;
  runs: ActivitySummary[];
}) {
  const times = { official: race, watch: race.total_time_seconds };
  const time = raceTime(times.official, times.watch);
  const among =
    race.total_distance_km == null
      ? null
      : amongOwn(
          earlierAtDistance(
            runs,
            { distance_km: race.total_distance_km },
            race,
            Infinity,
          ),
          times,
        );
  return (
    <Prose>
      <NextLink to={`/activities/${race.activity_id}`}>
        {race.race_name}
      </NextLink>
      {time != null &&
        `は${formatDuration(time.seconds)}${markText(time.mark)}でした。`}
      {among}
    </Prose>
  );
}

/** Which saved version is on screen; nothing to pick with only one. */
function Versions({
  versions,
  picked,
  onPick,
}: {
  versions: WeeklyReview[];
  picked: number;
  onPick: (index: number) => void;
}) {
  if (versions.length < 2) {
    return null;
  }
  return (
    <label className="nx-muted nx-versions">
      {picked === 0 ? "書いた日時 " : "前に書いたもの "}
      <select
        className="nx-select"
        value={picked}
        onChange={(event) => onPick(Number(event.target.value))}
      >
        {versions.map((version, index) => (
          <option key={version.review_id} value={index}>
            {formatDateTime(version.created_at ?? version.review_date)}
            {index === 0 ? "（最新）" : ""}
          </option>
        ))}
      </select>
    </label>
  );
}

/** What the coach made of the week when the review was written. */
function Coach({
  versions,
  picked,
  onPick,
}: {
  versions: WeeklyReview[];
  picked: number;
  onPick: (index: number) => void;
}) {
  const review = versions[picked];
  const written = review.created_at ?? review.review_date;
  const { overall, revision_note: revised } = review.review_data ?? {};
  return (
    <Section
      title={
        written == null
          ? "コーチの見立て"
          : `コーチの見立て${WIDE_SPACE}${longDate(written)}`
      }
      link={<NextLink to="/weekly-reviews">これまでの週</NextLink>}
    >
      {overall != null && overall !== "" ? (
        <LongText text={plain(overall)} />
      ) : (
        <Prose>この版には、まとめの文が残っていません。</Prose>
      )}
      <Versions versions={versions} picked={picked} onPick={onPick} />
      {typeof revised === "string" && revised !== "" && (
        <Fold title="この版で直したこと" note={plain(revised)}>
          <LongText text={plain(revised)} />
        </Fold>
      )}
    </Section>
  );
}

/** Advice shown before the rest folds. */
const ADVICE_SHOWN = 3;

function Advice({ items }: { items: string[] }) {
  const list = (part: string[], start: number) => (
    <ol className="nx-rules" start={start}>
      {part.map((item, index) => (
        // eslint-disable-next-line react-x/no-array-index-key -- a saved list
        <li key={index}>{plain(item)}</li>
      ))}
    </ol>
  );
  // A fold for a single line would cost a press and save nothing.
  const cut = items.length > ADVICE_SHOWN + 1 ? ADVICE_SHOWN : items.length;
  return (
    <Section title="申し送り">
      {list(items.slice(0, cut), 1)}
      {cut < items.length && (
        <Fold title={`残りの${items.length - cut}件`}>
          {list(items.slice(cut), cut + 1)}
        </Fold>
      )}
    </Section>
  );
}

/**
 * Whether the plan on record is not the one this review speaks of: an earlier
 * version, or a week from before sessions were recorded one by one.
 */
function asWritten(
  week: PlanWeek | null,
  review: WeeklyReview | undefined,
  isOld: boolean,
): boolean {
  const verdict = review?.review_data?.verdict ?? [];
  return isOld || (verdict.length > 0 && (week == null || !isPrescribed(week)));
}

function SevenDays({
  plan,
  week,
  figure,
  review,
  isOld,
  onLatest,
  todayIso,
}: {
  plan: MonthPlan | undefined;
  week: PlanWeek | null;
  figure: FigureDay[];
  review: WeeklyReview | undefined;
  /** An earlier version: its plan is not the one that was in force. */
  isOld: boolean;
  onLatest: () => void;
  todayIso: string;
}) {
  const block =
    plan == null || week == null ? null : weekOfBlock(plan.blocks, week);
  const verdict = review?.review_data?.verdict ?? [];
  const written = asWritten(week, review, isOld);
  const days = week?.days ?? blankDays(review?.week_start_date ?? todayIso);
  const drawn = figure.some((day) => day.km + day.plannedKm > 0);
  return (
    <Section
      title={block == null ? "7日間" : `7日間${WIDE_SPACE}${block.title}`}
      link={<NextLink to="/plan">計画</NextLink>}
    >
      {drawn && (
        <>
          <div className="nx-home-figure">
            <WeekFigure days={figure} todayIso={todayIso} />
          </div>
          <Caption>
            {[
              figure.some((day) => day.ahead) && "白い棒はこれからの予定、",
              figure.some(
                (day) => !day.ahead && day.km === 0 && day.plannedKm > 0,
              ) && "点線の棒は走らなかった予定、",
            ]
              .filter(Boolean)
              .join("")
              .replace(/、$/, "です。")}
            {week != null &&
              !written &&
              hasEstimate(week.days) &&
              "時間で決めた予定は、ペースから距離に直しています。"}
            {figure.some((day) => day.hrOut) &&
              "赤は、平均心拍が上限を超えた日です。"}
          </Caption>
        </>
      )}
      {isOld && (
        <Prose>
          {verdict.length > 0
            ? "下の予定は、この版に残っているものです。"
            : "この版には予定が残っていないので、走ったランだけを出しています。"}{" "}
          <button type="button" className="nx-button" onClick={onLatest}>
            最新の版に戻る
          </button>
        </Prose>
      )}
      {written ? (
        <WeekLines
          label="7日間"
          rows={writtenRows(days, verdict, todayIso)}
          comments
        />
      ) : (
        week != null && (
          <WeekTable
            label="7日間"
            days={week.days}
            todayIso={todayIso}
            ladderOn={(date) => ladderStepOn(week, date, todayIso)}
            comments
          />
        )
      )}
      {(verdict.length > 0 || (!isOld && week != null && isPrescribed(week))) && (
        <Caption>
          ひとことは、予定を立てたときにコーチが書いたものです。
          {written && "走った結果との照合はしていません。"}
        </Caption>
      )}
    </Section>
  );
}

function WeekPage({ start, todayIso }: { start: string; todayIso: string }) {
  usePageTitle(`${longDate(start)}の週のレビュー`);
  const [picked, setPicked] = useState(0);
  const saved = useWeeklyReviewVersions(start);
  const plan = useMonthPlan(start.slice(0, 7));
  const activities = useActivities();
  // The runs give the easy pace and the week before; without them the page
  // still stands, so only a pending answer holds it back.
  if (saved.isPending || plan.isPending || activities.isPending) {
    return <Waiting />;
  }
  const versions = saved.data ?? [];
  const at = Math.min(picked, Math.max(0, versions.length - 1));
  const review = versions.at(at);
  const isOld = at > 0;
  const week =
    plan.data?.weeks.find((candidate) => candidate.week_start === start) ??
    null;
  const runs = activities.data ?? [];
  const figure =
    week == null
      ? []
      : asWritten(week, review, isOld)
        ? runDays(week.days, runs, todayIso)
        : figureDays(week.days, runs, todayIso, (date) =>
            ladderStepOn(week, date, todayIso),
          );
  const { race } = weekRuns(runs, start);
  const leads =
    week == null ? [] : leadsOf(week, figure, activities.data, todayIso);
  const result = week == null
      ? null
      : weekResult(
          // An earlier version is not held against the plan that replaced it.
          isOld
            ? week.days.map((day) => ({ ...day, prescriptions: [] }))
            : week.days,
          todayIso,
        );
  const advice = review?.review_data?.recommendations ?? [];
  return (
    <>
      {week != null && (
        <>
          {leads.length > 0 && <Leads items={leads} />}
          {result != null && <Statement>{result.statement}</Statement>}
          {race != null && <RaceOfWeek race={race} runs={runs} />}
          {result != null && result.detail !== "" && (
            <Prose>{result.detail}</Prose>
          )}
        </>
      )}
      {plan.error != null && (
        <Failed label="予定と記録" onRetry={() => void plan.refetch()} />
      )}
      {activities.error != null && (
        <Failed label="前の週のラン" onRetry={() => void activities.refetch()} />
      )}
      {saved.error != null ? (
        <Failed label="レビュー" onRetry={() => void saved.refetch()} />
      ) : versions.length === 0 ? (
        <Section
          title="コーチの見立て"
          link={<NextLink to="/weekly-reviews">これまでの週</NextLink>}
        >
          <Prose>
            この週のレビューはまだありません。
            {addDays(start, 6) >= todayIso && (
              <>
                <code className="nx-command">/weekly-review</code> で作れます。
              </>
            )}
          </Prose>
        </Section>
      ) : (
        <Coach versions={versions} picked={at} onPick={setPicked} />
      )}
      {(week != null || review != null) && (
        <SevenDays
          plan={plan.data}
          week={week}
          figure={figure}
          review={review}
          isOld={isOld}
          onLatest={() => setPicked(0)}
          todayIso={todayIso}
        />
      )}
      {advice.length > 0 && <Advice items={advice} />}
      {review?.review_data != null && <Material data={review.review_data} />}
    </>
  );
}

/** 週のレビュー: how one week went, and what the coach said about it (#1903). */
export default function NextReview({
  todayIso = toIsoDate(new Date()),
}: {
  /** Injectable clock for tests. */
  todayIso?: string;
}) {
  const { weekStart } = useParams<{ weekStart: string }>();
  if (!isDate(weekStart)) {
    return (
      <>
        <DateHeading>週のレビュー</DateHeading>
        <Prose>
          この日付の週は開けません。
          <NextLink to="/weekly-reviews">これまでの週</NextLink>
        </Prose>
      </>
    );
  }
  return (
    <>
      <Heading start={weekStart} todayIso={todayIso} />
      {/* Keyed, so a version picked in one week does not follow to the next. */}
      <WeekPage key={weekStart} start={weekStart} todayIso={todayIso} />
    </>
  );
}
