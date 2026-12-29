import { lazy, Suspense, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { fetchTimeSeries } from "../../api/client";
import {
  useActivities,
  useActivityDetail,
  useGoal,
  useMonthPlan,
  useRunReport,
  useSections,
  useSectionVersions,
  useSimilarRun,
  useSplitAnomalies,
  useTimeSeries,
  useTrack,
} from "../../api/hooks";
import MarkdownText from "../../components/report/MarkdownText";
import { parseRunNote } from "../../components/run/CoachReview";
import { usePageTitle } from "../../hooks/usePageTitle";
import type {
  ActivityDetailResponse,
  RunReport,
  SectionsResponse,
} from "../../types";
import { formatTimeOfDay, toIsoDate } from "../../utils/format";
import { splitLead } from "../../utils/leadSentence";
import { earlierAtDistance, raceOf } from "../../utils/raceDay";
import { rawPoints } from "../../utils/runFlowSeries";
import { ownName, runTitle } from "../../utils/runHeader";
import { isRun } from "../../utils/planDay";
import { flaggedSplitMetrics } from "../../utils/splits";
import { prescriptionOn } from "../../utils/verdict";
import { longDate, weekdayName } from "../dates";
import {
  Caption,
  Failed,
  Fold,
  NextLink,
  Prose,
  Section,
  Statement,
  Waiting,
} from "../parts";
import { CoachNote, Scenes, Versions } from "./Coach";
import { longOver, smoothed, type Stretch } from "./flowPoints";
import {
  isLong,
  lapNames,
  lapsOf,
  legLength,
  legsOf,
  shownLaps,
  spansOver,
  type Lap,
} from "./laps";
import LapTable from "./LapTable";
import OldAnalysis from "./OldAnalysis";
import { ungraded } from "./oldPassages";
import Plan from "./Plan";
import { EarlierRaces, RaceName, RaceTop } from "./Race";
import { amongOwn } from "./raceWords";
import RunFigure, { type Earlier } from "./RunFigure";
import {
  againstSimilar,
  conditionsText,
  hasMore,
  nextText,
  setText,
} from "./sentences";
import { capIsPartial, repBands, repsOf } from "./sets";
import SetTable from "./SetTable";
import Usual from "./Usual";
import { durationWords, kmText } from "./words";

// The map brings its own library; it loads when the map is opened.
const MapPanel = lazy(() => import("../../components/MapPanel"));

const LINES = ["speed", "heart_rate", "elevation"];
/** Enough readings to time a stretch over the cap to a few seconds. */
const FINE_POINTS = 5000;

const FORM_NAMES: Record<string, string> = {
  gct: "接地時間",
  vo: "上下動",
  vr: "上下動比",
};

type Activity = ActivityDetailResponse["activity"];

/** "3月29日 日曜 8:05 見本市"; the year too when it is not this one. */
function whenText(activity: Activity, today: string): string {
  const day = activity.activity_date.slice(0, 10);
  const year =
    day.slice(0, 4) === today.slice(0, 4) ? "" : `${day.slice(0, 4)}年`;
  const started = activity.start_time_local;
  return [
    `${year}${longDate(day)} ${weekdayName(day)}曜`,
    formatTimeOfDay(typeof started === "string" ? started : null),
    activity.location_name,
  ]
    .filter((part) => typeof part === "string" && part !== "")
    .join("\u3000");
}

/** What the run was: the plan's word for it, or the name it was given. */
function kindText(activity: Activity, report: RunReport | null): string {
  const purpose = report?.purpose;
  if (purpose == null || purpose.id === "unknown" || purpose.label_ja === "") {
    return ownName(activity);
  }
  // Reps go by the plan's own name for them, which the coach uses too; the
  // category would be a second name for the same session.
  const title = report?.plan?.title.replace(/（[^）]*）$/, "").trim() ?? "";
  return purpose.id === "intervals" && title !== ""
    ? title
    : purpose.label_ja.replace(/（.*）$/, "");
}

function extrasOf(lap: Lap): string[] {
  const { form } = lap;
  return [
    lap.maxHr != null ? `最高心拍${Math.round(lap.maxHr)}` : null,
    lap.up ? `上り${Math.round(lap.up)}m` : null,
    lap.down ? `下り${Math.round(lap.down)}m` : null,
    form.gct != null ? `接地${Math.round(form.gct)}ms` : null,
    form.cadence != null ? `ピッチ${Math.round(form.cadence)}` : null,
    form.power != null ? `パワー${Math.round(form.power)}W` : null,
  ].filter((part) => part != null);
}

/** Lap numbers whose way of running moved a lot, in words. */
function movedText(
  flagged: Map<number, string[]>,
  laps: Lap[],
  names: string[],
): string {
  const moved = laps.flatMap((lap, at) => {
    const metrics = flagged.get(lap.index);
    return metrics == null
      ? []
      : [
          `${names[at]}km（${metrics.map((m) => FORM_NAMES[m] ?? m).join("、")}）`,
        ];
  });
  return moved.length === 0
    ? ""
    : `走り方の数値が大きく動いたのは${moved.join("、")}です。`;
}

interface RunProps {
  id: string;
  detail: ActivityDetailResponse;
  report: RunReport | null;
  sections: SectionsResponse | null;
  today: string;
  /** Shown where the report or the note should have been. */
  failures: React.ReactNode;
  coachTools: React.ReactNode;
}

function Run({
  id,
  detail,
  report,
  sections,
  today,
  failures,
  coachTools,
}: RunProps) {
  const { activity } = detail;
  const goals = useGoal();
  const race = raceOf(activity, goals.data?.goals ?? []);
  // One line across the run would mark steps the cap was never set for.
  const cap = capIsPartial(report)
    ? null
    : (report?.plan?.hr_ceiling?.bpm ?? null);
  const lines = useTimeSeries(id, LINES);
  const fine = useQuery({
    queryKey: ["timeSeries", id, "heart_rate", FINE_POINTS],
    queryFn: () => fetchTimeSeries(id, ["heart_rate"], FINE_POINTS),
    enabled: cap != null,
  });
  const similar = useSimilarRun(id).data?.similar_run ?? null;
  const similarId =
    race == null && similar != null ? String(similar.activity_id) : undefined;
  const similarDetail = useActivityDetail(similarId).data;
  const anomalies = useSplitAnomalies(id);
  const track = useTrack(id);
  const activities = useActivities(undefined, race != null);
  const [mapOpen, setMapOpen] = useState(false);
  usePageTitle(race?.race_name ?? runTitle(activity, report));

  const flow = report?.flow ?? null;
  const allLaps = useMemo(() => lapsOf(detail.splits), [detail.splits]);
  const steps = flow?.steps ?? [];
  const reps = repsOf(steps);
  const isSet = reps.length > 0;
  const laps = isSet
    ? allLaps.filter((lap) => lap.km > 0)
    : shownLaps(allLaps, flow);
  const names = lapNames(laps);
  const spans = useMemo(() => spansOver(fine.data, cap), [fine.data, cap]);
  const note = parseRunNote(sections?.run_note);
  const oldSummary = sections?.summary?.data?.summary;
  const story =
    note?.story ?? (typeof oldSummary === "string" ? ungraded(oldSummary) : "");
  // A race is read as its result first, so the coach's account of it is not
  // cut after a sentence that may only say what the race was for.
  const storyTold = race != null && note != null;
  const lead = storyTold ? story : splitLead(story).lead;
  const more = note != null && hasMore(note, storyTold);
  const moments = note?.report_moments ?? report?.moments ?? [];
  const textOf = new Map(
    (note?.timeline ?? []).map((item) => [item.moment_id, item.text]),
  );
  const told = moments.filter(
    (moment) =>
      (textOf.get(moment.id) ?? "") !== "" ||
      moment.policy?.verdict === "concern",
  );
  const flags = report?.headline.flag_labels ?? [];
  const bands = repBands(reps, report?.plan ?? null);

  const byTime = flow?.axis === "time";
  const stretches: Stretch[] = byTime
    ? flow.segments.map((segment) => {
        const step = steps.find(({ id: stepId }) => stepId === segment.step_id);
        const covered = allLaps.filter(
          ({ index }) =>
            index >= segment.split_from && index <= segment.split_to,
        );
        return {
          name:
            step == null
              ? "区間"
              : step.role === "recovery"
                ? "つなぎ"
                : step.label_ja,
          from: segment.start_s / 60,
          to: segment.end_s / 60,
          pace: segment.pace_s_per_km,
          hr: segment.avg_hr,
          extras:
            covered.length === 1
              ? extrasOf(covered[0])
              : segment.max_hr != null
                ? [`最高心拍${Math.round(segment.max_hr)}`]
                : [],
          rep: step?.rep_no != null,
        };
      })
    : laps.map((lap, at) => ({
        name: names[at].includes("–") ? `${names[at]}km` : `${names[at]}km目`,
        from: lap.startKm,
        to: lap.endKm,
        pace: lap.pace,
        hr: lap.hr,
        extras: extrasOf(lap),
        rep: false,
      }));
  const total = byTime
    ? flow.total_s / 60
    : Math.max(...allLaps.map(({ endKm }) => endKm), 0);
  const maxHr = activity.max_heart_rate;
  const earlier: Earlier | null =
    similar == null || similarDetail == null || byTime
      ? null
      : {
          label: longDate(similar.activity_date),
          pace: similarDetail.activity.avg_pace_seconds_per_km,
          steps: lapsOf(similarDetail.splits)
            .filter((lap) => lap.km >= 0.4 && lap.startKm < total)
            .map((lap) => ({
              from: lap.startKm,
              to: Math.min(lap.endKm, total),
              pace: lap.pace,
            })),
        };
  const points = (key: string) =>
    flow == null ? [] : rawPoints(flow, lines.data ?? null, key);
  // The watch's pace swings from second to second; over 200 m it can be read
  // beside the kilometres. Inside a rep the swings are what the line is for.
  const paceReadings = byTime
    ? points("speed")
    : smoothed(points("speed"), 0.1);
  const beats = points("heart_rate");
  const heartReadings = beats.some(([, value]) => value != null) ? beats : [];
  const hasHeart =
    heartReadings.length > 0 || laps.some(({ hr }) => hr != null);
  const legKm = byTime ? null : legLength(total);
  const legs = legKm == null ? [] : legsOf(laps, legKm);
  const similarWords = similar == null ? null : againstSimilar(similar);
  const times = { official: race ?? {}, watch: activity.total_time_seconds };
  const earlierRaces =
    race == null
      ? []
      : earlierAtDistance(activities.data ?? [], race, activity, Infinity);
  const among = race == null ? null : amongOwn(earlierRaces, times);
  const hasLong = spans.some(isLong);
  const next =
    report?.next_session != null && report.next_session.source !== "same_type"
      ? report.next_session
      : null;
  // The plan knows what the session is for, which the report leaves out.
  const planned = next?.source === "prescription" ? next.date : null;
  const month = useMonthPlan(planned?.slice(0, 7), planned != null);
  const session =
    planned == null ? null : prescriptionOn(month.data?.weeks ?? [], planned);
  const conditions =
    report?.conditions == null ? "" : conditionsText(report.conditions);
  const distance = activity.total_distance_km;

  const grey =
    earlier != null
      ? `灰色の線は${earlier.label}の${kmText(similar?.distance_km ?? 0)}km`
      : paceReadings.length > 0
        ? byTime
          ? "灰色の線は実測のペース"
          : "灰色の線は、時計のペースを約200mの幅でならしたもの"
        : null;
  const figureNotes = [
    grey == null ? "" : `${grey}。`,
    isSet && bands.size > 0 ? "灰色の帯は目標のペース。" : "",
    isSet ? "ペースの図は速く走る区間に合わせていて、つなぎは入りません。" : "",
    legs.length > 0 ? `下の数字は${legKm}kmごとの平均で、ペースと心拍。` : "",
    hasHeart ? "" : "心拍の記録はありません。",
    cap != null && hasLong ? "赤は、上限を3分以上続けて超えたところ。" : "",
  ].join("");
  const lapNotes = [
    "縦の青い線はペースの流れで、右ほど遅い。灰色は平均。",
    laps.some(({ form }) => Object.values(form).some((v) => v != null))
      ? "最後の列は、接地時間（ms）・ピッチ・パワー（W）・上下動（cm）・上下動比（%）から選べます。"
      : "",
    cap != null && fine.data != null && hasHeart
      ? `「${cap}超え」は心拍が${cap}を超えていた時間で、赤は3分以上続いたところ。`
      : "",
    cap != null &&
    fine.data != null &&
    (report?.plan?.hr_ceiling?.seconds_over ?? 0) > 0
      ? "止まった直後なども数えるので、下の「計画と実際」の合計とは少し違う。"
      : "",
    movedText(flaggedSplitMetrics(anomalies.data), laps, names),
    !isSet && flow != null && flow.fragments.count > 0
      ? `1kmに満たない端数${flow.fragments.count}本（合わせて${flow.fragments.distance_km.toFixed(2)}km）は、図と表から除いています。`
      : "",
  ].join("");
  const lapTable = (
    <>
      <LapTable
        laps={laps}
        cap={hasHeart ? cap : null}
        spans={spans}
        caption={isSet ? "記録されたラップ" : "1kmごとの記録"}
      />
      <Caption>{lapNotes}</Caption>
    </>
  );
  const plan = report != null && (
    <Section
      id="section-plan"
      title="計画と実際"
      link={
        report.plan != null && (
          <span className="nx-muted">{report.headline.plan_label}</span>
        )
      }
    >
      <Plan report={report} />
    </Section>
  );
  const usual = report != null && report.signals.length > 0 && (
    <Section
      id="section-signals"
      title="いつもと比べて"
      link={<NextLink to="/performance#form">長期の推移を見る</NextLink>}
    >
      <Usual
        signals={report.signals}
        zones={report.zones}
        notes={note?.notes ?? []}
      />
    </Section>
  );

  return (
    <>
      <p className="nx-date">{whenText(activity, today)}</p>
      <h1 className="nx-title">
        {race != null ? (
          <RaceName name={race.race_name ?? ownName(activity)} />
        ) : (
          <>
            {distance != null && (
              <span className="nx-title-number">
                {distance.toFixed(1)}
                <small>km</small>
              </span>
            )}
            <span>{kindText(activity, report)}</span>
          </>
        )}
      </h1>
      {race != null ? (
        <RaceTop race={race} times={times} />
      ) : (
        activity.total_time_seconds != null && (
          <Statement>
            {durationWords(activity.total_time_seconds)}
          </Statement>
        )
      )}
      {among != null && <Prose>{among}</Prose>}
      {failures}
      {lead !== "" ? (
        <Prose>
          <MarkdownText inline>{lead}</MarkdownText>
          {more && (
            <>
              {" "}
              <a href="#section-review" className="nx-link">
                総評の続き
              </a>
            </>
          )}
        </Prose>
      ) : (
        sections != null && <Caption>このランの総評はまだありません。</Caption>
      )}
      {flags.length > 0 && (
        <Prose>
          <strong className="nx-strong">気になる所：{flags.join("、")}</strong>
        </Prose>
      )}
      {race == null && similar != null && similarWords != null && (
        <Prose>
          前回の同じくらいの距離のラン、
          <NextLink to={`/activities/${similar.activity_id}`}>
            {longDate(similar.activity_date)}の{kmText(similar.distance_km)}km
          </NextLink>
          {similarWords}
        </Prose>
      )}

      {stretches.length > 0 && total > 0 && (
        <>
          <RunFigure
            axis={byTime ? "time" : "distance"}
            total={total}
            stretches={stretches}
            average={{
              pace: activity.avg_pace_seconds_per_km,
              hr: activity.avg_heart_rate,
              maxHr: typeof maxHr === "number" ? maxHr : null,
            }}
            earlier={earlier}
            paceReadings={paceReadings}
            heartReadings={heartReadings}
            elevation={points("elevation")}
            climb={report?.conditions.elevation_gain_m ?? null}
            cap={cap}
            over={longOver(spans, flow, allLaps)}
            bands={reps.map((rep) => bands.get(rep.id) ?? null)}
            goalPace={
              race?.target_time_seconds != null && race.distance_km != null
                ? race.target_time_seconds / race.distance_km
                : null
            }
            legs={legs}
          />
          {figureNotes !== "" && <Caption>{figureNotes}</Caption>}
          {lines.error != null && (
            <Failed label="実測の線" onRetry={() => void lines.refetch()} />
          )}
          {fine.error != null && (
            <Failed
              label="上限を超えた時間"
              onRetry={() => void fine.refetch()}
            />
          )}
        </>
      )}

      {isSet && (
        <Section title="1本ごと">
          <Prose>{setText(reps)}</Prose>
          <SetTable steps={steps} bands={bands} />
          {laps.length > 0 && (
            <Fold title={`記録されたラップ${laps.length}本`}>{lapTable}</Fold>
          )}
        </Section>
      )}
      {!isSet && (
        <Section
          title={names.slice(0, -1).some((name) => name.includes("–")) ? "ラップごと" : "1kmごと"}
        >
          {laps.length > 0 ? (
            lapTable
          ) : (
            <Prose>ラップの記録がありません。</Prose>
          )}
          {steps.length > 1 && (
            <Fold title="アップ・本編・ダウンごとの平均">
              <SetTable steps={steps} bands={bands} />
            </Fold>
          )}
        </Section>
      )}

      {earlierRaces.length > 0 && (
        <Section title="同じ距離のこれまで">
          <EarlierRaces runs={earlierRaces.slice(0, 3)} times={times} />
        </Section>
      )}

      {told.length > 0 && (
        <Section title="どう進んだか">
          <Scenes moments={told} textOf={textOf} />
        </Section>
      )}

      {note != null && more ? (
        <Section id="section-review" title="コーチから">
          <CoachNote note={note} storyTold={storyTold} />
          {coachTools}
        </Section>
      ) : (
        coachTools
      )}

      {race != null && report != null ? (
        <Fold title="計画と実際、いつもと比べて">
          {plan}
          {usual}
        </Fold>
      ) : (
        <>
          {plan}
          {usual}
        </>
      )}

      {(conditions !== "" ||
        track.error != null ||
        (track.data?.points.length ?? 0) > 0) && (
        <Section id="section-course" title="条件とコース">
          {conditions !== "" && <Prose>{conditions}</Prose>}
          {track.error != null ? (
            <Failed label="コースの地図" onRetry={() => void track.refetch()} />
          ) : (
            (track.data?.points.length ?? 0) > 0 && (
              <Fold title="コースの地図" onOpen={() => setMapOpen(true)}>
                {mapOpen && (
                  <div className="nx-map">
                    <Suspense fallback={<Waiting />}>
                      <MapPanel points={track.data?.points ?? []} ends />
                    </Suspense>
                    <Caption>白い丸が出発、黒い点が到着です。</Caption>
                  </div>
                )}
              </Fold>
            )
          )}
        </Section>
      )}

      {next != null && (
        <Section
          title="このランの次の予定"
          link={<NextLink to="/plan">計画</NextLink>}
        >
          {month.isLoading ? (
            <Waiting />
          ) : (
            <Prose>
              {nextText(next, session != null && isRun(session) ? session : null)}
            </Prose>
          )}
        </Section>
      )}

      {sections != null && <OldAnalysis sections={sections} />}
    </>
  );
}

/** ラン: how did this run go? One run, whatever kind it was (#1898). */
export default function NextRun({
  today = toIsoDate(new Date()),
}: {
  /** Injectable clock for tests. */
  today?: string;
}) {
  const { id } = useParams<{ id: string }>();
  // null = the latest writing of the coach's note.
  const [runId, setRunId] = useState<number | null>(null);
  const detail = useActivityDetail(id);
  const report = useRunReport(id);
  const sections = useSections(id, runId ?? undefined);
  const versions = useSectionVersions(id);
  // Whether it was a race decides the heading, so the page waits for the goals.
  const goals = useGoal();

  if (detail.error != null) {
    return <Failed label="ラン" onRetry={() => void detail.refetch()} />;
  }
  if (
    id == null ||
    detail.data === undefined ||
    report.isPending ||
    goals.isPending ||
    (sections.isPending && runId == null)
  ) {
    return <Waiting />;
  }
  return (
    <Run
      key={id}
      id={id}
      detail={detail.data}
      report={report.data ?? null}
      sections={sections.data ?? null}
      today={today}
      failures={
        <>
          {report.error != null && (
            <Failed
              label="計画やいつもとの比較"
              onRetry={() => void report.refetch()}
            />
          )}
          {sections.error != null && (
            <Failed
              label="コーチの総評"
              onRetry={() => void sections.refetch()}
            />
          )}
        </>
      }
      coachTools={
        <Versions
          versions={versions.data ?? []}
          runId={runId}
          onChange={setRunId}
        />
      }
    />
  );
}
