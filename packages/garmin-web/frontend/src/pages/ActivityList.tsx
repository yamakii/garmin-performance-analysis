import { Link, useSearchParams } from "react-router-dom";
import { useActivities, type ActivityRange } from "../api/hooks";
import EmptyState from "../components/EmptyState";
import RaceTimeValue from "../components/RaceTimeValue";
import { PageError, PageLoading } from "../components/PageState";
import SectionHeading from "../components/SectionHeading";
import { SESSION_FILL, SESSION_NAME } from "../components/plan/sessionLook";
import Segment, { type SegmentOption } from "../components/Segment";
import { usePageTitle } from "../hooks/usePageTitle";
import type { ActivitySummary } from "../types";
import {
  formatBpmValue,
  formatDateLabel,
  formatDistanceKm,
  formatDistanceKmValue,
  formatPaceValue,
  toIsoDate,
} from "../utils/format";
import type { SessionKind } from "../utils/planDay";
import { shortDate } from "../utils/planLabels";
import { raceTime } from "../utils/raceTime";
import { matchesText, runKind, runLabel, runNote } from "../utils/runKind";

/** "N本 · 合計 XX.X km" summary for a month heading (Issue #214). */
export function monthSummary(activities: ActivitySummary[]): string {
  const totalKm = activities.reduce(
    (sum, activity) => sum + (activity.total_distance_km ?? 0),
    0,
  );
  return `${activities.length}本 · 合計 ${formatDistanceKm(totalKm, 1)}`;
}

interface RunGroup {
  label: string;
  /** Said before the total when it is not yet the whole of the group. */
  note: string;
  activities: ActivitySummary[];
}

function groupByMonth(activities: ActivitySummary[], today: string): RunGroup[] {
  const groups = new Map<string, RunGroup>();
  for (const activity of activities) {
    const label = activity.activity_date.slice(0, 7); // YYYY-MM
    const group = groups.get(label);
    if (group) {
      group.activities.push(activity);
    } else {
      groups.set(label, {
        label,
        note: label === today.slice(0, 7) ? "ここまで " : "",
        activities: [activity],
      });
    }
  }
  return [...groups.values()];
}

/**
 * How far back each preset reaches, today's month or day included. The long
 * ones count calendar months, so every past month in the list is a whole one
 * and its heading total is the month's (#1878).
 */
const PRESET_SPAN = {
  "4w": { days: 28 },
  "3m": { months: 3 },
  "1y": { months: 12 },
  all: null,
} as const;

export type RangePreset = keyof typeof PRESET_SPAN;

/** The plan the reader is in; older runs are one press away (#1845). */
const DEFAULT_PRESET: RangePreset = "3m";

const PRESETS: SegmentOption<RangePreset>[] = [
  { value: "4w", label: "直近4週" },
  { value: "3m", label: "直近3ヶ月" },
  { value: "1y", label: "直近1年" },
  { value: "all", label: "全期間" },
];

/**
 * Turn a preset into the API's inclusive `from` bound, counted back from
 * `today` in local time (activity dates are local calendar days). "all" maps
 * to an empty range so the request stays unbounded.
 */
export function presetToRange(
  preset: RangePreset,
  today: Date = new Date(),
): ActivityRange {
  const span = PRESET_SPAN[preset];
  if (span == null) {
    return {};
  }
  const [year, month] = [today.getFullYear(), today.getMonth()];
  const from =
    "months" in span
      ? new Date(year, month - span.months + 1, 1)
      : new Date(year, month, today.getDate() - span.days + 1);
  return { from: toIsoDate(from) };
}

/** Read the `range` search param, falling back to the default on junk input. */
export function parsePreset(raw: string | null): RangePreset {
  return raw != null && raw in PRESET_SPAN
    ? (raw as RangePreset)
    : DEFAULT_PRESET;
}

type KindFilter = "all" | Extract<SessionKind, "long" | "quality" | "race">;

const KINDS: SegmentOption<KindFilter>[] = [
  { value: "all", label: "すべて" },
  { value: "long", label: "ロング" },
  { value: "quality", label: "ポイント練" },
  { value: "race", label: "レース" },
];

function parseKind(raw: string | null): KindFilter {
  return KINDS.find(({ value }) => value === raw)?.value ?? "all";
}

/** What the run was, in the plan's word and colour, then where or which race. */
function RunName({ activity }: { activity: ActivitySummary }) {
  const kind = runKind(activity);
  const time =
    kind === "race" ? raceTime(activity, activity.total_time_seconds) : null;
  return (
    <span className="col-span-2 row-start-2 flex min-w-0 items-baseline gap-2 text-sm sm:col-span-1 sm:col-start-2 sm:row-start-1">
      <span
        className={`shrink-0 font-bold ${SESSION_NAME[kind]} ${
          SESSION_FILL[kind] === "" ? "" : `px-1.5 ${SESSION_FILL[kind]}`
        }`}
      >
        {runLabel(activity)}
      </span>
      {activity.race_name != null ? (
        <span className="truncate font-bold text-ink">
          {activity.race_name}
        </span>
      ) : (
        <span className="truncate text-ink-muted">{runNote(activity)}</span>
      )}
      {/* The one number a race is remembered by. */}
      {time != null && (
        <span className="shrink-0 font-mono font-semibold text-ink">
          <RaceTimeValue time={time} />
        </span>
      )}
    </span>
  );
}

export default function ActivityList() {
  usePageTitle("ラン一覧");
  // The filter state lives in the URL so it survives a reload, a back
  // navigation and a bookmark — nothing is mirrored in component state.
  const [searchParams, setSearchParams] = useSearchParams();
  const preset = parsePreset(searchParams.get("range"));
  const kind = parseKind(searchParams.get("kind"));
  const search = searchParams.get("q") ?? "";

  // The date range is a server-side bound (fewer rows over the wire); the kind
  // and the text filter what came back, so neither triggers a refetch.
  const range = presetToRange(preset);
  const { data, isPending, error, refetch } = useActivities(range);
  const activities = data ?? [];
  const visible = activities.filter(
    (activity) =>
      (kind === "all" || runKind(activity) === kind) &&
      matchesText(activity, search),
  );
  const isFiltered = kind !== "all" || search.trim() !== "";

  function updateParams(
    next: { range?: RangePreset; kind?: KindFilter; q?: string },
    options?: { replace?: boolean },
  ) {
    const params = new URLSearchParams(searchParams);
    if (next.range !== undefined) {
      if (next.range === DEFAULT_PRESET) {
        params.delete("range");
      } else {
        params.set("range", next.range);
      }
    }
    if (next.kind !== undefined) {
      if (next.kind === "all") {
        params.delete("kind");
      } else {
        params.set("kind", next.kind);
      }
    }
    if (next.q !== undefined) {
      if (next.q === "") {
        params.delete("q");
      } else {
        params.set("q", next.q);
      }
    }
    setSearchParams(params, options);
  }

  const today = toIsoDate(new Date());
  // Four weeks never line up with months, so they stay one block with one
  // total instead of two part-months.
  const groups: RunGroup[] =
    preset === "4w" && range.from != null
      ? [
          {
            label: `${shortDate(range.from)}〜${shortDate(today)}`,
            note: "",
            activities: visible,
          },
        ]
      : groupByMonth(visible, today);
  const linkButton =
    "cursor-pointer font-medium text-accent underline underline-offset-2 hover:text-ink";
  const wholePeriod = (
    <button
      type="button"
      onClick={() => updateParams({ range: "all" })}
      className={linkButton}
    >
      全期間から探す
    </button>
  );

  return (
    <div>
      <div className="mb-6">
        <SectionHeading title="ラン一覧" />
      </div>

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Segment
          options={KINDS}
          value={kind}
          onChange={(value) => updateParams({ kind: value })}
          ariaLabel="種類"
        />
        {/*
          A preset change is a navigation step: pushed, so "back" returns to
          the previous range.
        */}
        <Segment
          options={PRESETS}
          value={preset}
          onChange={(range) => updateParams({ range })}
          ariaLabel="期間"
        />
        <input
          type="search"
          value={search}
          aria-label="名前や場所で検索"
          placeholder="名前や場所で検索"
          // Typing replaces the entry instead of pushing one per keystroke,
          // so "back" does not walk character by character.
          onChange={(event) =>
            updateParams({ q: event.target.value }, { replace: true })
          }
          className="w-full rounded-sm border border-hairline bg-paper px-3 py-1.5 font-mono text-[13px] text-ink focus-visible:border-ink focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none sm:ml-auto sm:w-56"
        />
      </div>

      {isPending ? (
        <PageLoading />
      ) : error ? (
        <PageError error={error} onRetry={() => void refetch()} />
      ) : visible.length === 0 ? (
        <div className="border border-hairline px-4 py-8">
          <EmptyState
            message={
              isFiltered
                ? "条件に一致するランがありません"
                : "この期間のランがありません"
            }
            hint={
              <span className="flex flex-wrap justify-center gap-x-6 gap-y-2">
                {preset !== "all" && wholePeriod}
                {isFiltered && (
                  <button
                    type="button"
                    onClick={() => updateParams({ kind: "all", q: "" })}
                    className={linkButton}
                  >
                    絞り込みを解除
                  </button>
                )}
              </span>
            }
          />
        </div>
      ) : (
        groups.map((group) => (
          <section key={group.label} className="mb-8">
            <h2 className="mb-2 flex items-baseline gap-3 border-b border-ink pb-2">
              <span className="font-mono text-[13px] font-semibold text-ink">
                {group.label}
              </span>
              <span className="font-mono text-xs text-ink-muted">
                {group.note}
                {monthSummary(group.activities)}
              </span>
            </h2>
            <ul>
              {group.activities.map((activity) => (
                <li key={activity.activity_id}>
                  {/*
                    A rule row, not a card: the month's runs read as one
                    ledger, and only the hairline under each row separates
                    them (#1185).

                    Below `sm` the date + metrics already fill the row, so the
                    name drops to its own second line spanning both columns
                    instead of being squeezed to 0px (#1145). From `sm` up it
                    is the middle column again.

                    `hover:no-underline` is still required: the row is an `<a>`
                    inside an `<li>` inside `<main>`, which the scoped body-link
                    rule (`main li a:hover`) still matches (#1195).
                  */}
                  <Link
                    to={`/activities/${activity.activity_id}`}
                    className="grid grid-cols-[72px_auto] items-baseline gap-x-4 gap-y-1 border-b border-hairline py-3 text-inherit hover:bg-surface hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink sm:grid-cols-[72px_minmax(0,1fr)_auto]"
                  >
                    <span className="col-start-1 row-start-1 font-mono text-xs text-ink-muted">
                      {formatDateLabel(activity.activity_date)}
                    </span>
                    <RunName activity={activity} />
                    {/*
                      Value and unit stay separate elements (#649): the figure
                      is what the eye scans down the column, the unit is a
                      muted suffix that must not join it into one text run.
                    */}
                    <span className="col-start-2 row-start-1 flex justify-self-end gap-4 font-mono text-sm text-ink sm:col-start-3">
                      <span>
                        <span>
                          {formatDistanceKmValue(activity.total_distance_km)}
                        </span>
                        <span className="ml-[3px] text-xs text-ink-muted">
                          km
                        </span>
                      </span>
                      <span>
                        <span>
                          {formatPaceValue(activity.avg_pace_seconds_per_km)}
                        </span>
                        <span className="ml-[3px] text-xs text-ink-muted">
                          /km
                        </span>
                      </span>
                      <span>
                        <span>{formatBpmValue(activity.avg_heart_rate)}</span>
                        <span className="ml-[3px] text-xs text-ink-muted">
                          bpm
                        </span>
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
