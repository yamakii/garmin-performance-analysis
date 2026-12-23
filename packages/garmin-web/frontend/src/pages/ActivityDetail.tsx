import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  useActivities,
  useActivityDetail,
  useGoal,
  useRunReport,
  useSections,
  useSectionVersions,
  useSimilarRun,
  useSplitAnomalies,
  useTimeSeries,
  useTrack,
} from "../api/hooks";
import { INK_COLOR, METRIC_COLORS } from "../components/chartTheme";
import Disclosure from "../components/Disclosure";
import MapPanel from "../components/MapPanel";
import { ErrorPanel, PageError, PageLoading } from "../components/PageState";
import SectionBlock from "../components/SectionBlock";
import VerdictLine from "../components/VerdictLine";
import CoachReview, { parseRunNote } from "../components/run/CoachReview";
import KmTable from "../components/run/KmTable";
import NextSessionCard from "../components/run/NextSessionCard";
import NormalRangeRows from "../components/run/NormalRangeRows";
import PlanCheck, { formatOverTime } from "../components/run/PlanCheck";
import RaceResult, { RaceTime } from "../components/run/RaceResult";
import RunFlow, {
  DEFAULT_FLOW_METRICS,
  FLOW_METRICS,
} from "../components/run/RunFlow";
import SimilarRunLine from "../components/run/SimilarRunLine";
import StepsTable from "../components/run/StepsTable";
import EfficiencyReport from "../components/report/EfficiencyReport";
import EnvironmentReport from "../components/report/EnvironmentReport";
import FallbackFields from "../components/report/FallbackFields";
import PhaseTimeline from "../components/report/PhaseTimeline";
import ReportCard from "../components/report/ReportCard";
import SplitNarrative from "../components/report/SplitNarrative";
import SummaryReport from "../components/report/SummaryReport";
import VersionSelect from "../components/VersionSelect";
import VitalsRow, { type VitalItem } from "../components/VitalsRow";
import { usePageTitle } from "../hooks/usePageTitle";
import type {
  ActivityDetailResponse,
  RunPhaseRow,
  RunReport,
  TimeSeriesResponse,
} from "../types";
import { conditionsParts } from "../utils/conditions";
import {
  formatBpmValue,
  formatDistanceKmValue,
  formatDuration,
  formatPace,
  formatPaceValue,
  humanizeKey,
  PACE_UNIT,
} from "../utils/format";
import { earlierAtDistance, raceLegs, raceOf } from "../utils/raceDay";
import { runTitle, runWhen } from "../utils/runHeader";
import {
  drawnSplitIndices,
  flaggedSplitMetrics,
  fragmentNote,
  lapPositions,
  stepLabels,
} from "../utils/splits";

/** The readings every run's chart draws; the rest load when asked for. */
const BASE_SERIES = ["speed", "heart_rate", "elevation"];
const EXTRA_SERIES = FLOW_METRICS.map(({ key }) => key).filter(
  (key) => !BASE_SERIES.includes(key),
);
const NO_SERIES: string[] = [];

/**
 * Toggles offered up front on a wide screen. A phone offers pace and heart
 * rate only, and everything else is behind "その他".
 */
const WIDE_METRICS = ["cadence", "ground_contact_time", "power"];

/**
 * Section types the legacy disclosure has a dedicated component for, plus the
 * coach's note, which is not a legacy section at all — it is the page.
 */
const KNOWN_SECTION_TYPES = [
  "run_note",
  "summary",
  "split",
  "phase",
  "efficiency",
  "environment",
];

/** The five sections the run report and the coach's note replaced (#1247). */
const LEGACY_SECTION_TYPES = [
  "summary",
  "split",
  "phase",
  "efficiency",
  "environment",
];

/**
 * Japanese heading for a section type. Analyses saved with a type this build
 * has no component for still get a readable title instead of the raw wire key
 * ("next_run_target" -> "next run target", Issue #915).
 */
const SECTION_TITLES: Record<string, string> = {
  summary: "総合評価",
  split: "スプリット",
  phase: "フェーズ評価",
  efficiency: "効率",
  environment: "環境影響",
};

export function sectionTitle(type: string): string {
  return SECTION_TITLES[type] ?? humanizeKey(type);
}

/** Japanese name per phase of a run, in the order a run executes them. */
const PHASE_LABELS: Record<string, string> = {
  warmup: "ウォームアップ",
  run: "ラン",
  stride: "流し",
  recovery: "リカバリー",
  cooldown: "クールダウン",
};

/**
 * The four numbers of the run, with the prescribed cap read against them.
 *
 * Both the cap and the time spent above it come from the report, which reads
 * the seconds off the HR zones the run already carries — no regex over the
 * analyst's prose and no scan of the time series (#1252).
 */
function kpiItems(
  detail: ActivityDetailResponse,
  report: RunReport | null,
): VitalItem[] {
  const { activity } = detail;
  const ceiling = report?.plan?.hr_ceiling ?? null;
  const over = ceiling != null && ceiling.seconds_over > 0;
  const ceilingNote =
    ceiling == null
      ? undefined
      : over
        ? `上限 ${ceiling.bpm} · 超過 ${formatOverTime(ceiling.seconds_over)}`
        : `上限 ${ceiling.bpm}`;
  return [
    {
      label: "距離",
      value: formatDistanceKmValue(activity.total_distance_km),
      unit: "km",
    },
    {
      label: "時間",
      value: formatDuration(activity.total_time_seconds),
    },
    {
      label: "平均ペース",
      value: formatPaceValue(activity.avg_pace_seconds_per_km),
      unit: PACE_UNIT,
    },
    {
      label: "平均心拍",
      value: formatBpmValue(activity.avg_heart_rate),
      unit: "bpm",
      note: ceilingNote,
      noteTone: over ? "warn" : "muted",
    },
  ];
}

/** How the run was structured, when it had more than one phase. */
function PhasesTable({ phases }: { phases: RunPhaseRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full font-mono text-sm">
        <caption className="sr-only">フェーズ別のペースと心拍</caption>
        <thead>
          <tr className="border-b border-ink text-[11px] tracking-[0.04em] text-ink-muted">
            {["フェーズ", "ペース", "平均心拍"].map((column, index) => (
              <th
                key={column}
                scope="col"
                className={`py-2 font-medium ${
                  index === 0 ? "text-left" : "text-right"
                }`}
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {phases.map((phase) => (
            <tr key={phase.phase} className="border-b border-hairline">
              <td className="py-2 text-left text-ink-muted">
                {PHASE_LABELS[phase.phase] ?? phase.phase}
              </td>
              <td className="py-2 text-right">
                {formatPace(phase.pace_s_per_km)}
              </td>
              <td className="py-2 text-right">
                {formatBpmValue(phase.avg_hr)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The metric switches above the chart: which panels it draws. */
function MetricToggles({
  selected,
  showAll,
  onToggle,
  onShowAll,
}: {
  selected: string[];
  showAll: boolean;
  onToggle: (key: string) => void;
  onShowAll: () => void;
}) {
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2">
      {FLOW_METRICS.map(({ key, label }) => {
        const checked = selected.includes(key);
        const always = DEFAULT_FLOW_METRICS.includes(key) || checked || showAll;
        if (!always && !WIDE_METRICS.includes(key)) {
          return null;
        }
        return (
          <label
            key={key}
            className={`min-h-11 cursor-pointer items-center gap-1.5 rounded-sm border px-3 text-[13px] md:min-h-8 ${
              always ? "inline-flex" : "hidden md:inline-flex"
            } ${
              checked
                ? "border-ink text-ink"
                : "border-hairline text-ink-muted hover:bg-surface"
            }`}
          >
            <input
              type="checkbox"
              className="sr-only"
              checked={checked}
              onChange={() => onToggle(key)}
            />
            {/* The bar is the colour of the panel's line, so the switch and
                the line name each other. */}
            {checked ? (
              <span
                aria-hidden="true"
                className="inline-block h-0.5 w-3.5"
                style={{ backgroundColor: METRIC_COLORS[key] ?? INK_COLOR }}
              />
            ) : (
              <span aria-hidden="true">＋</span>
            )}
            {label}
          </label>
        );
      })}
      {!showAll && (
        <button
          type="button"
          onClick={onShowAll}
          className="min-h-11 px-1 text-[13px] text-accent hover:underline md:min-h-8"
        >
          その他の指標
        </button>
      )}
    </div>
  );
}

/**
 * One run, read in the order the questions come (#1247, #1766): what it was
 * and how it went, what the coach makes of it, how it unfolded kilometre by
 * kilometre, whether it matched the plan, whether it was normal for this
 * athlete, where it was run, and what comes next.
 *
 * No stars, no points, no per-section grades. What went to plan or sat in the
 * usual range is one line; only what did not is laid out.
 */
export default function ActivityDetail() {
  const { id } = useParams<{ id: string }>();
  const [selectedMetrics, setSelectedMetrics] =
    useState<string[]>(DEFAULT_FLOW_METRICS);
  const [showAllMetrics, setShowAllMetrics] = useState(false);
  // null = latest; otherwise pin sections to a past analysis batch's created_at.
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null);

  const detailQuery = useActivityDetail(id);
  // The deterministic report: the verdict, the signals, the scenes and the
  // conditions. A failure degrades the blocks built on it rather than the
  // page — the splits below them are served by the detail query.
  const reportQuery = useRunReport(id);
  const versionsQuery = useSectionVersions(id);
  const sectionsQuery = useSections(id, selectedRunId ?? undefined);
  // Two queries, so that the page never waits for what it may not draw. The
  // second asks for every extra at once: a key that grew with each switch
  // blanked the added panels while the longer list loaded.
  const extraMetrics = selectedMetrics.some(
    (metric) => !BASE_SERIES.includes(metric),
  )
    ? EXTRA_SERIES
    : NO_SERIES;
  const seriesQuery = useTimeSeries(id, BASE_SERIES);
  const extraSeriesQuery = useTimeSeries(id, extraMetrics);
  const trackQuery = useTrack(id);
  // Both decorate the page; a failure leaves the line or the tint out.
  const similarQuery = useSimilarRun(id);
  const splitAnomaliesQuery = useSplitAnomalies(id);
  // A race is recognised by the goals. The page waits for them, so that its
  // title does not change under the reader; without them a run is a run.
  const goalQuery = useGoal();

  // One response shape for the chart: both queries sample the same rows.
  const base = seriesQuery.data;
  const extra = extraSeriesQuery.data;
  const series = useMemo((): TimeSeriesResponse | null => {
    if (base == null) {
      return null;
    }
    return { ...base, metrics: { ...extra?.metrics, ...base.metrics } };
  }, [base, extra]);

  const runNote = useMemo(
    () => parseRunNote(sectionsQuery.data?.run_note),
    [sectionsQuery.data],
  );
  const report = reportQuery.data ?? null;
  // One scene list for the whole page (#1328): the scenes the coach's note
  // was written against when it carries them, so its timeline stays on the
  // scenes it describes after scene detection changes; the live report's for
  // a note saved before #1328 or a run without a note.
  const moments = useMemo(
    () => runNote?.report_moments ?? report?.moments ?? [],
    [runNote, report],
  );

  const loading =
    goalQuery.isLoading ||
    detailQuery.isPending || sectionsQuery.isPending || reportQuery.isPending;
  // A failed activity / sections fetch is fatal (full-page error); the
  // report, time-series and track panels degrade individually instead.
  const fatalError = detailQuery.error ?? sectionsQuery.error;
  const detail = detailQuery.data ?? null;
  const sections = sectionsQuery.data ?? null;
  const race =
    detail != null ? raceOf(detail.activity, goalQuery.data?.goals ?? []) : null;
  const activitiesQuery = useActivities(undefined, race != null);
  const title =
    detail != null
      ? (race?.race_name ?? runTitle(detail.activity, report))
      : undefined;
  // The run names the tab; until it lands the previous title stands.
  usePageTitle(title);
  const versions = versionsQuery.data ?? [];
  // The selected run index: 0 (latest) unless a past run_id is pinned.
  const selectedVersionIndex =
    selectedRunId == null
      ? 0
      : Math.max(
          0,
          versions.findIndex((v) => v.run_id === selectedRunId),
        );

  const handleVersionChange = (index: number) => {
    // Index 0 is the newest run → clear the pin so we always track "latest".
    setSelectedRunId(index === 0 ? null : versions[index].run_id);
  };

  const toggleMetric = (key: string) => {
    setSelectedMetrics((current) =>
      current.includes(key)
        ? current.filter((metric) => metric !== key)
        : [...current, key],
    );
  };

  if (loading) {
    return <PageLoading />;
  }
  if (fatalError) {
    return (
      <PageError
        error={fatalError}
        // Either fetch can be the failing one, and both are required for the
        // page to render — so a retry re-runs the pair.
        onRetry={() => {
          void detailQuery.refetch();
          void sectionsQuery.refetch();
        }}
      />
    );
  }
  if (!detail) {
    return (
      <p className="rounded-md border border-hairline px-4 py-12 text-center text-sm text-ink-muted">
        アクティビティが見つかりません
      </p>
    );
  }

  const { splits } = detail;
  const flagged = flaggedSplitMetrics(splitAnomaliesQuery.data);
  const track = trackQuery.data?.points ?? [];
  const seriesFailed = seriesQuery.error ?? extraSeriesQuery.error;
  // What the chart draws and which laps back it: decided once, in the report.
  const flow = report?.flow ?? null;
  const flagLabels = report?.headline.flag_labels ?? [];
  const legacySectionTypes = sections
    ? LEGACY_SECTION_TYPES.filter((type) => sections[type])
    : [];
  const unknownSectionTypes = sections
    ? Object.keys(sections).filter(
        (type) => !KNOWN_SECTION_TYPES.includes(type),
      )
    : [];
  const conditions =
    report?.conditions != null ? conditionsParts(report.conditions) : [];
  const phases = report?.phases ?? [];
  // Only a session the plan names is "next"; a projection of today's run is
  // not a plan (#1358).
  const next =
    report?.next_session != null && report.next_session.source !== "same_type"
      ? report.next_session
      : null;

  // A session with more than one step is recorded as its steps; the raw laps
  // stay, folded away, because one rep is routinely two laps (#1269).
  const steps = flow?.steps ?? [];
  const multiStep = steps.length > 1;
  // On a single-step run the table lists exactly what the chart drew: a
  // fragment has no bar, no line and no row, and the note below says so.
  const drawn = drawnSplitIndices(flow);
  const listedSplits =
    !multiStep && drawn.size > 0
      ? splits.filter((split) => drawn.has(split.split_index))
      : splits;
  const positions = multiStep ? null : lapPositions(flow);
  const recordTitle = multiStep
    ? "区間ごとの記録"
    : positions != null
      ? "ラップごとの記録"
      : "1kmごとの記録";
  const splitsNote = multiStep ? null : fragmentNote(flow);
  const raceTimes =
    race != null
      ? { official: race, watch: detail.activity.total_time_seconds }
      : null;

  const planCheck = (
    <PlanCheck
      id="section-plan"
      plan={report?.plan ?? null}
      purpose={report?.purpose ?? null}
      judgedShare={report?.judged_share ?? null}
    />
  );
  const normalRange = (
    <NormalRangeRows
      id="section-signals"
      signals={report?.signals ?? []}
      zones={report?.zones ?? []}
      notes={runNote?.notes ?? []}
    />
  );

  return (
    <div className="flex flex-col gap-8 md:gap-10">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
          <Link
            to="/activities"
            className="inline-flex min-h-11 items-center text-[13px] md:min-h-0"
          >
            ← 一覧へ
          </Link>
          {/* Analysis version picker — shown only when a re-analysis exists (#720) */}
          <VersionSelect
            id="section-version-select"
            options={versions.map((version) => ({
              key: String(version.run_id),
              stamp: version.created_at,
            }))}
            selectedIndex={selectedVersionIndex}
            onSelect={handleVersionChange}
          />
        </div>
        <p className="text-[13px] text-ink-muted md:mt-2">
          {runWhen(detail.activity)}
        </p>
        <h1 className="text-[26px] leading-tight font-bold text-ink md:text-[32px]">
          {title}
        </h1>
        {/* The verdict line: how the day's plan went, and what — if anything —
            is worth a second look. No stars: a run is not a score (#1247).
            Left out when nothing was asked and nothing was found (#1833). */}
        {raceTimes != null && (
          <RaceTime
            times={raceTimes}
            target={race?.target_time_seconds ?? null}
          />
        )}
        {raceTimes == null &&
          report != null &&
          (report.plan != null || flagLabels.length > 0) && (
          <VerdictLine
            size="sub"
            verdict={report.headline.plan_label}
            rest={
              flagLabels.length === 0 ? (
                <> · 特記なし</>
              ) : (
                <>
                  {" · "}
                  <span className="text-status-warn">
                    注意 {flagLabels.length}件: {flagLabels.join(" · ")}
                  </span>
                </>
              )
            }
          />
        )}
        <div className="mt-3 flex flex-col gap-3">
          {race != null && (
            <h2 className="-mb-1 text-[15px] font-bold text-ink">
              時計で見た走り
            </h2>
          )}
          <VitalsRow
            ariaLabel="このランの数値"
            columns={race != null ? 3 : 4}
            oneRow={race != null}
            // A race has its time in the line above.
            items={kpiItems(detail, report).filter(
              ({ label }) => race == null || label !== "時間",
            )}
          />
          {race == null && (
            <SimilarRunLine similar={similarQuery.data?.similar_run ?? null} />
          )}
        </div>
      </header>

      {race != null && raceTimes != null && (
        <RaceResult
          times={raceTimes}
          legs={raceLegs(splits, race.distance_km ?? 0)}
          earlier={earlierAtDistance(
            activitiesQuery.data ?? [],
            race,
            detail.activity,
          )}
        />
      )}

      <CoachReview
        id="section-review"
        note={runNote}
        legacySummary={sections?.summary}
      />

      <RunFlow
        id="section-flow"
        flow={flow}
        moments={moments}
        timeline={runNote?.timeline ?? []}
        hrCeiling={report?.plan?.hr_ceiling?.bpm ?? null}
        purpose={report?.purpose ?? null}
        series={series}
        metrics={selectedMetrics}
        toolbar={
          <MetricToggles
            selected={selectedMetrics}
            showAll={showAllMetrics}
            onToggle={toggleMetric}
            onShowAll={() => setShowAllMetrics(true)}
          />
        }
        notice={
          seriesFailed != null && (
            <ErrorPanel
              message={`実測の線を読み込めませんでした: ${seriesFailed.message}`}
              onRetry={() => {
                void seriesQuery.refetch();
                if (extraMetrics.length > 0) {
                  void extraSeriesQuery.refetch();
                }
              }}
            />
          )
        }
      >
        {splits.length > 0 && (
          <div className="mt-6">
            <h3 className="mb-2 text-[15px] font-bold text-ink">
              {recordTitle}
            </h3>
            {multiStep ? (
              <>
                <StepsTable steps={steps} />
                <Disclosure
                  className="mt-3"
                  title={`記録されたラップ ${splits.length} 本を見る`}
                >
                  <KmTable
                    splits={splits}
                    flagged={flagged}
                    steps={stepLabels(flow)}
                    caption="記録されたラップ"
                  />
                </Disclosure>
              </>
            ) : (
              <KmTable
                splits={listedSplits}
                flagged={flagged}
                positions={positions}
                caption={recordTitle}
              />
            )}
            {splitsNote != null && (
              <p className="mt-2 text-xs text-ink-muted">{splitsNote}</p>
            )}
          </div>
        )}
      </RunFlow>

      {/* A race is read by its own goal; how it sat against the plan's bands and
          against ordinary runs is there for whoever asks (#1840). */}
      {race != null ? (
        report != null && <Disclosure title="計画との照合・いつもと比べて">
          <div className="flex flex-col gap-8">
            {planCheck}
            {normalRange}
          </div>
        </Disclosure>
      ) : (
        planCheck
      )}

      <div
        className={`grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-8 ${
          race == null ? "lg:grid-cols-2" : ""
        }`}
      >
        {race == null && normalRange}

        {/* The map is omitted when the activity has no GPS data (a successful
            empty fetch), and an error panel when the fetch failed. */}
        {(track.length > 0 ||
          trackQuery.error != null ||
          conditions.length > 0) && (
          <SectionBlock id="section-course" title="コースと条件" stacked>
            <div className="flex flex-col gap-3">
              {conditions.length > 0 && (
                <p className="text-sm text-ink-soft">
                  {conditions.join(" · ")}
                </p>
              )}
              {trackQuery.error != null ? (
                <ErrorPanel
                  message={`読み込みに失敗しました: ${trackQuery.error.message}`}
                  onRetry={() => {
                    void trackQuery.refetch();
                  }}
                />
              ) : (
                track.length > 0 && <MapPanel points={track} />
              )}
            </div>
          </SectionBlock>
        )}
      </div>

      {next != null && <NextSessionCard session={next} />}

      {/* What the page no longer says up front, kept readable: the phase
          averages the steps replaced, and the five graded sections. */}
      {(phases.length > 1 ||
        legacySectionTypes.length > 0 ||
        unknownSectionTypes.length > 0) && (
        <div className="flex flex-col gap-2">
          {phases.length > 1 && (
            <Disclosure title="フェーズ別の平均">
              <PhasesTable phases={phases} />
            </Disclosure>
          )}
          {(legacySectionTypes.length > 0 ||
            unknownSectionTypes.length > 0) && (
            <Disclosure title="以前の分析（旧形式）">
              <div className="flex flex-col gap-8">
                <SummaryReport section={sections?.summary} />
                <SplitNarrative section={sections?.split} />
                <PhaseTimeline section={sections?.phase} />
                <EfficiencyReport
                  section={sections?.efficiency}
                  formEvaluations={detail.form_evaluations}
                />
                <EnvironmentReport section={sections?.environment} />
                {/* Unknown section types degrade to key-value cards */}
                {sections &&
                  unknownSectionTypes.map((type) => (
                    <ReportCard
                      key={type}
                      title={sectionTitle(type)}
                      section={sections[type]}
                    >
                      {(data) => (
                        <FallbackFields data={data} exclude={["metadata"]} />
                      )}
                    </ReportCard>
                  ))}
              </div>
            </Disclosure>
          )}
        </div>
      )}
    </div>
  );
}
