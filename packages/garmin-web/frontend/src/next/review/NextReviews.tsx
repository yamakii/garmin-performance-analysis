import { Link } from "react-router-dom";
import { useActivities, useWeeklyReviews } from "../../api/hooks";
import { usePageTitle } from "../../hooks/usePageTitle";
import type { ActivitySummary, WeeklyReview } from "../../types";
import { formatDuration, toIsoDate } from "../../utils/format";
import { raceTime } from "../../utils/raceTime";
import { addDays } from "../dates";
import { nextPath } from "../links";
import {
  Caption,
  DateHeading,
  Failed,
  Fold,
  Loaded,
  NextLink,
  Prose,
  Waiting,
} from "../parts";
import { sentences } from "../text";
import { careWord } from "../week/sessions";
import { markText, plain, weekName, weekRuns, type WeekRuns } from "./week";

/** Every review on record: one a week, for years. */
const ALL = 500;
/** Weeks shown before the rest folds: a season. */
const SHOWN = 12;

/** Days the coach marked for care that are still to be run. */
function careDays(
  review: WeeklyReview,
  lastRun: string | null,
  todayIso: string,
): number {
  const isAhead = (date: string) =>
    date > todayIso || (date === todayIso && lastRun !== todayIso);
  const verdict = review.review_data?.verdict ?? [];
  return new Set(
    verdict
      .filter((row) => careWord(row.rating) !== "")
      .filter(({ date }) => date == null || isAhead(date))
      .map((row) => row.date),
  ).size;
}

/** "みなと10K 48:20", with what the time is where it is not the final one. */
function raceText(race: ActivitySummary | null): string {
  const time = race == null ? null : raceTime(race, race.total_time_seconds);
  return [
    race?.race_name ?? "",
    time == null ? "" : `${formatDuration(time.seconds)}${markText(time.mark)}`,
  ]
    .join(" ")
    .trim();
}

function Row({
  review,
  runs,
  tallest,
  todayIso,
}: {
  review: WeeklyReview;
  /** null while the runs are missing. */
  runs: WeekRuns | null;
  tallest: number;
  todayIso: string;
}) {
  const start = review.week_start_date;
  const first = sentences(plain(review.review_data?.overall ?? ""))[0];
  const open = addDays(start, 6) >= todayIso;
  const care = open ? careDays(review, runs?.lastDate ?? null, todayIso) : 0;
  const long = runs?.longest?.total_distance_km ?? 0;
  const facts = [
    runs != null && runs.count > 0
      ? `${runs.count}本、いちばん長いラン${long.toFixed(1)}km`
      : "",
    raceText(runs?.race ?? null),
    care > 0 ? `注意して走る日が${care}日` : "",
  ].filter((part) => part !== "");
  const share = (km: number) => (km / tallest) * 100;
  return (
    <li>
      <Link
        to={nextPath(`/weekly-reviews/${start}`)}
        className="nx-review-row"
      >
        <span className="nx-review-dates">
          {weekName(start, todayIso)}
          {open && <small>{start > todayIso ? "これから" : "途中"}</small>}
        </span>
        <span className="nx-review-km">
          {runs != null && (
            <>
              {runs.km.toFixed(1)}
              <small>km</small>
            </>
          )}
        </span>
        {runs != null && (
          <svg
            className="nx-review-bar"
            viewBox="0 0 100 8"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <rect
              width={share(runs.km)}
              height={8}
              className="nx-f-run-soft"
            />
            <rect width={share(long)} height={8} className="nx-f-run" />
          </svg>
        )}
        <span>{first ?? "まとめの文は残っていません。"}</span>
        {facts.length > 0 && (
          <span className="nx-review-facts nx-muted">
            {facts.map((fact) => (
              <span key={fact}>{fact}</span>
            ))}
          </span>
        )}
      </Link>
    </li>
  );
}

function Weeks({
  reviews,
  runs,
  todayIso,
}: {
  reviews: WeeklyReview[];
  runs: ActivitySummary[] | null;
  todayIso: string;
}) {
  if (reviews.length === 0) {
    return (
      <Prose>
        週のレビューはまだありません。
        <code className="nx-command">/weekly-review</code> で作れます。
      </Prose>
    );
  }
  const weeks = reviews.map((review) => ({
    review,
    runs: runs == null ? null : weekRuns(runs, review.week_start_date),
  }));
  const tallest = Math.max(1, ...weeks.map((week) => week.runs?.km ?? 0));
  const list = (part: typeof weeks) => (
    <ul>
      {part.map((week) => (
        <Row
          key={week.review.week_start_date}
          {...week}
          tallest={tallest}
          todayIso={todayIso}
        />
      ))}
    </ul>
  );
  return (
    <>
      {list(weeks.slice(0, SHOWN))}
      {weeks.length > SHOWN && (
        <Fold title="それより前の週" note={`${weeks.length - SHOWN}週`}>
          {list(weeks.slice(SHOWN))}
        </Fold>
      )}
      <Caption>
        {runs != null &&
          "棒はその週に走った距離で、濃いところがいちばん長いランです。"}
      </Caption>
    </>
  );
}

/** 週のレビューの一覧: every reviewed week, the latest version of each. */
export default function NextReviews({
  todayIso = toIsoDate(new Date()),
}: {
  /** Injectable clock for tests. */
  todayIso?: string;
}) {
  usePageTitle("週のレビュー");
  const reviews = useWeeklyReviews(ALL);
  const activities = useActivities();
  return (
    <>
      <div className="nx-topline">
        <DateHeading>これまでの週のレビュー</DateHeading>
        <NextLink to="/plan">計画</NextLink>
      </div>
      {activities.error != null && (
        <Failed label="ラン" onRetry={() => void activities.refetch()} />
      )}
      {activities.isPending ? (
        <Waiting />
      ) : (
        <Loaded label="週のレビュー" query={reviews}>
          {(data) => (
            <Weeks
              reviews={data}
              runs={activities.data ?? null}
              todayIso={todayIso}
            />
          )}
        </Loaded>
      )}
    </>
  );
}
