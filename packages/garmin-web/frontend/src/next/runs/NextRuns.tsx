import { Link, useSearchParams } from "react-router-dom";
import { useActivities } from "../../api/hooks";
import { usePageTitle } from "../../hooks/usePageTitle";
import type { ActivitySummary } from "../../types";
import {
  formatBpmValue,
  formatDuration,
  formatPaceValue,
  toIsoDate,
} from "../../utils/format";
import { raceTime } from "../../utils/raceTime";
import { runLabel, runNote } from "../../utils/runKind";
import { longDate, shortDate, weekdayName } from "../dates";
import { nextPath } from "../links";
import {
  Choices,
  DateHeading,
  Failed,
  Leads,
  Prose,
  Statement,
  Waiting,
} from "../parts";
import { toneOf } from "./bars";
import DistanceFigure from "./DistanceFigure";
import {
  DEFAULT_PERIOD,
  filterRuns,
  groupRuns,
  KINDS,
  kmText,
  longestText,
  optionOf,
  PERIODS,
  periodStart,
  periodText,
  sumKm,
  type Kind,
  type Period,
  type RunGroup,
  weekOf,
} from "./runs";

const NAME_CLASSES = {
  race: "nx-run-name nx-run-race",
  hard: "nx-run-name nx-run-hard",
  soft: "nx-run-name",
} as const;

/** One run: when, what and where, then its numbers in columns. */
function RunRow({
  run,
  inMonth,
  endsWeek,
}: {
  run: ActivitySummary;
  inMonth: boolean;
  /** The next row down is a run of an earlier week. */
  endsWeek: boolean;
}) {
  const day = run.activity_date.slice(0, 10);
  const label = runLabel(run);
  const tone = toneOf(run);
  const time = tone === "race" ? raceTime(run, run.total_time_seconds) : null;
  const km = run.total_distance_km;
  const pace = run.avg_pace_seconds_per_km;
  const heart = run.avg_heart_rate;
  const note = runNote(run).split(" · ").join("　");
  const clock =
    time == null
      ? null
      : `${formatDuration(time.seconds)}${time.mark == null ? "" : `（${time.mark}）`}`;
  return (
    <li className={endsWeek ? "nx-run-week" : undefined}>
      <Link
        to={nextPath(`/activities/${run.activity_id}`)}
        className={
          run.race_name == null ? "nx-run-row" : "nx-run-row nx-run-long"
        }
        aria-label={[
          `${longDate(day)} ${weekdayName(day)}曜`,
          run.race_name,
          label,
          clock,
          note,
          km != null && `${km.toFixed(1)}km`,
          pace != null && `1kmあたり${formatPaceValue(pace)}`,
          heart != null && `心拍${formatBpmValue(heart)}`,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <span>
          {inMonth ? Number(day.slice(8)) : shortDate(day)} {weekdayName(day)}
        </span>
        <span className="nx-run-what">
          <span className={NAME_CLASSES[tone]}>{run.race_name ?? label}</span>
          <small>
            {clock != null && <strong>{clock}</strong>}
            {[run.race_name != null ? label : "", note]
              .filter((part) => part !== "")
              .join("　")}
          </small>
        </span>
        <span>{pace == null ? "–" : formatPaceValue(pace)}</span>
        <span>{heart == null ? "–" : formatBpmValue(heart)}</span>
        <span className="nx-run-km">{km == null ? "–" : km.toFixed(1)}</span>
      </Link>
    </li>
  );
}

function GroupHead({
  group,
  underYear = false,
}: {
  group: RunGroup;
  /** Its year is stated above it. */
  underYear?: boolean;
}) {
  const Title = underYear ? "h3" : "h2";
  return (
    <div className="nx-month-head">
      <Title>{underYear ? group.title.replace(/^.*年/, "") : group.title}</Title>
      <span>
        {group.running && "ここまで　"}
        {group.runs.length}本
      </span>
      <strong>
        {kmText(sumKm(group.runs))}
        <small>km</small>
      </strong>
    </div>
  );
}

function GroupRows({ group }: { group: RunGroup }) {
  return (
    <>
      <div className="nx-run-head" aria-hidden="true">
        <span />
        <span />
        <span>ペース</span>
        <span>心拍</span>
        <span>距離</span>
      </div>
      <ul>
        {group.runs.map((run, index) => (
          <RunRow
            key={run.activity_id}
            run={run}
            inMonth={group.key !== "4w"}
            endsWeek={
              index + 1 < group.runs.length &&
              weekOf(group.runs[index + 1].activity_date) !==
                weekOf(run.activity_date)
            }
          />
        ))}
      </ul>
    </>
  );
}

/** The large numbers and the figure of the runs that are listed. */
function Summary({
  runs,
  kind,
  text,
  period,
  from,
  today,
}: {
  runs: ActivitySummary[];
  kind: Kind;
  text: string;
  period: Period;
  from: string | null;
  today: string;
}) {
  const longest = kind === "race" ? "" : longestText(runs, period === "all" ? "" : today);
  return (
    <>
      <Leads
        items={[
          { label: "走った距離", value: kmText(sumKm(runs)), unit: "km" },
          {
            label: "本数",
            value: runs.length.toLocaleString("en-US"),
            unit: "本",
          },
        ]}
      />
      {longest !== "" && <Statement>{longest}</Statement>}
      <DistanceFigure
        // A pick belongs to the bars it was made on.
        key={`${period} ${kind} ${text}`}
        runs={runs}
        from={from ?? runs[runs.length - 1].activity_date}
        today={today}
        byMonth={period === "1y" || period === "all"}
      />
    </>
  );
}

type Change = { range?: Period; kind?: Kind; q?: string; open?: string[] };

/** Nothing to list: what was asked for, and what to change to find runs. */
function Nothing({
  runs,
  kind,
  period,
  text,
  onChange,
}: {
  /** The runs of the period, before the other two filters. */
  runs: ActivitySummary[];
  kind: Kind;
  period: Period;
  text: string;
  onChange: (change: Change) => void;
}) {
  const words = text.trim();
  if (runs.length === 0 && period === "all") {
    return <Prose>ランの記録はまだありません。</Prose>;
  }
  const kindName =
    kind === "all" ? "" : KINDS.find(({ value }) => value === kind)?.label;
  const ways = [
    {
      label: "種類をすべてにする",
      count: kind === "all" ? 0 : filterRuns(runs, "all", text).length,
      change: { kind: "all" } as Change,
    },
    {
      label: `「${words}」を消す`,
      count: words === "" ? 0 : filterRuns(runs, kind, "").length,
      change: { q: "" } as Change,
    },
  ].filter(({ count }) => count > 0);
  if (ways.length === 0 && runs.length > 0) {
    ways.push({
      label: "絞り込みをやめる",
      count: runs.length,
      change: { kind: "all", q: "" },
    });
  }
  return (
    <>
      <Prose>
        {PERIODS.find(({ value }) => value === period)?.words}
        {words !== "" && `「${words}」の`}
        {kindName === "" ? "ラン" : kindName}はありません。
      </Prose>
      <ul className="nx-list">
        {period !== "all" && (
          <li>
            <button
              type="button"
              className="nx-button"
              onClick={() => onChange({ range: "all" })}
            >
              全期間から探す
            </button>
          </li>
        )}
        {ways.map(({ label, count, change }) => (
          <li key={label}>
            <button
              type="button"
              className="nx-button"
              onClick={() => onChange(change)}
            >
              {label}（{count}本）
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

/** ラン: what has been run? Every run, under its month. */
export default function NextRuns({
  now = new Date(),
}: {
  /** Injectable clock for tests. */
  now?: Date;
}) {
  usePageTitle("ラン一覧");
  // The filters live in the URL, so they survive a reload, the way back from
  // a run and a bookmark.
  const [params, setParams] = useSearchParams();
  const period = optionOf(PERIODS, params.get("range"), DEFAULT_PERIOD);
  const kind = optionOf(KINDS, params.get("kind"), "all");
  const text = params.get("q") ?? "";
  const today = toIsoDate(now);
  const from = periodStart(period, now);
  const query = useActivities(from == null ? {} : { from });
  const all = query.data ?? [];
  const runs = filterRuns(all, kind, text);
  const groups = groupRuns(runs, period, from, today);
  // A year or more is a table of months that open in place; what a filter
  // leaves is short enough to stand open.
  const folded =
    (period === "1y" || period === "all") && kind === "all" && text.trim() === "";
  // Over all the years, each year states its total above its months.
  const yearOf = ({ key }: RunGroup) =>
    period === "all" ? key.slice(0, 4) : "";
  const years = [...new Set(groups.map(yearOf))].map(
    (year) => [year, groups.filter((group) => yearOf(group) === year)] as const,
  );
  const open = params.get("open")?.split(",") ?? [groups[0]?.key ?? ""];

  const change = (next: Change, replace = false) => {
    const nextParams = new URLSearchParams(params);
    const put = (name: string, value: string, fallback: string) =>
      value === fallback ? nextParams.delete(name) : nextParams.set(name, value);
    if (next.range != null) {
      put("range", next.range, DEFAULT_PERIOD);
      nextParams.delete("open");
    }
    if (next.kind != null) {
      put("kind", next.kind, "all");
    }
    if (next.q != null) {
      put("q", next.q, "");
    }
    if (next.open != null) {
      nextParams.set("open", next.open.join(","));
    }
    setParams(nextParams, { replace });
  };
  const toggle = (key: string) =>
    change(
      {
        open: open.includes(key)
          ? open.filter((other) => other !== key)
          : [...open, key].filter((other) => other !== ""),
      },
      true,
    );

  return (
    <>
      <div className="nx-topline">
        <DateHeading>{periodText(period, from, today)}</DateHeading>
        <Choices
          label="期間"
          options={PERIODS}
          value={period}
          onChange={(range) => change({ range })}
        />
      </div>
      <div className="nx-kinds">
        <Choices
          label="種類"
          options={KINDS.map((option) => ({
            ...option,
            note:
              query.data === undefined
                ? undefined
                : String(filterRuns(all, option.value, text).length),
          }))}
          value={kind}
          onChange={(value) => change({ kind: value })}
        />
      </div>
      <input
        type="search"
        value={text}
        aria-label="名前や場所で探す"
        placeholder="名前や場所で探す"
        // Typing replaces the entry, so "back" does not walk through letters.
        onChange={(event) => change({ q: event.target.value }, true)}
        className="nx-search"
      />
      {runs.length > 0 && (
        <Summary
          runs={runs}
          kind={kind}
          text={text}
          period={period}
          from={from}
          today={today}
        />
      )}
      {query.error != null ? (
        <Failed label="ランの記録" onRetry={() => void query.refetch()} />
      ) : query.data === undefined ? (
        <Waiting />
      ) : runs.length === 0 ? (
        <Nothing
          runs={all}
          kind={kind}
          period={period}
          text={text}
          onChange={change}
        />
      ) : folded ? (
        years.map(([year, months]) => (
        <section key={year} className="nx-month">
          {year !== "" && (
            <GroupHead
              group={{
                key: year,
                title: `${year}年`,
                running: year === today.slice(0, 4),
                runs: months.flatMap((month) => month.runs),
              }}
            />
          )}
          {months.map((group) => (
            <details
              key={group.key}
              open={open.includes(group.key)}
              className="nx-month-fold"
            >
              <summary
                onClick={(event) => {
                  event.preventDefault();
                  toggle(group.key);
                }}
              >
                <GroupHead group={group} underYear={year !== ""} />
              </summary>
              {open.includes(group.key) && <GroupRows group={group} />}
            </details>
          ))}
        </section>
        ))
      ) : (
        groups.map((group) => (
          <section
            key={group.key}
            className={
              group.key === "4w" ? "nx-month nx-run-dated" : "nx-month"
            }
          >
            {/* The one block of four weeks is what the page opens with. */}
            {group.key !== "4w" && <GroupHead group={group} />}
            <GroupRows group={group} />
          </section>
        ))
      )}
    </>
  );
}
