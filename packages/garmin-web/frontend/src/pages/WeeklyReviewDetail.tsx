import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMonthPlan, useWeeklyReviewVersions } from "../api/hooks";
import { CARD_CLASS } from "../components/Card";
import CoachNote from "../components/CoachNote";
import ClampedProse from "../components/ClampedProse";
import Disclosure from "../components/Disclosure";
import EmptyState from "../components/EmptyState";
import { ErrorPanel, PageError, PageLoading } from "../components/PageState";
import SectionHeading from "../components/SectionHeading";
import VitalsRow, { type VitalItem } from "../components/VitalsRow";
import VersionSelect from "../components/VersionSelect";
import WeekDays from "../components/plan/WeekDays";
import { distanceRun } from "../utils/planDay";
import { shortDate } from "../utils/planLabels";
import MarkdownText from "../components/report/MarkdownText";

import { usePageTitle } from "../hooks/usePageTitle";
import {
  formatDate,
  formatIntensityShare,
  intensityLabel,
  toIsoDate,
  weekEndIso,
} from "../utils/format";
import { formatNumber, formatSigned } from "../utils/formatNumber";
import type { WeeklyReviewEnergy } from "../types";
import { verdictText, verdictTone } from "./trends/energyBalanceLabels";

/**
 * One card. Its title is an h3 because the card lives inside a `Group` whose
 * title is the h2 (#912).
 */
function Section({
  id,
  title,
  children,
}: {
  id?: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      className={`scroll-mt-20 ${CARD_CLASS}`}
    >
      <h3 className="mb-3 text-base font-semibold text-ink">
        {title}
      </h3>
      {children}
    </section>
  );
}

/**
 * One meaning group: a Japanese heading above the member Section cards
 * (mirrors the TrendsDashboard regrouping pattern, #645). The `aria-label`
 * mirrors the title so the region (and its membership) is addressable in
 * tests and assistive tech.
 *
 * The title is the page's h2 and each member card is an h3 (#912): rendering
 * both as `<p>` left the page as an h1 followed by a flat run of h2 cards, so
 * the grouping existed visually but not in the heading outline. The English
 * eyebrow that used to sit above it is gone with the Morning Brief system
 * (#1116).
 */
function Group({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-4">
      <h2 className="text-lg font-bold text-ink">{title}</h2>
      {children}
    </section>
  );
}

/**
 * Clamp shared by every prose section on this page (#906): three lines carry
 * the verdict, the rest is one click away via `ClampedProse`'s toggle.
 */
const PROSE_CLAMP_LINES = 3;

/**
 * Every table on this page, wrapped so it scrolls on its own (#1144).
 *
 * Six columns of Japanese — date, session, target, status, rating, comment —
 * do not fit a 390px screen. Without the wrapper the columns were squeezed
 * until the badges broke into 登/録/済 and the comment column fell off the
 * page, with no way to scroll to it. `min-w` keeps the columns at a readable
 * width and the wrapper, not the page, takes the sideways scroll (the shape
 * `ActivityDetail`'s split table already uses).
 */
function ScrollTable({
  minWidthClass = "min-w-[640px]",
  children,
}: {
  minWidthClass?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-x-auto">
      <table className={`w-full ${minWidthClass} text-sm`}>{children}</table>
    </div>
  );
}

/** Badge and date cells must never wrap mid-label; prose cells may. */
const NOWRAP_CELL = "whitespace-nowrap";

/**
 * A measured number becomes a vitals cell; anything else is dropped.
 *
 * Raw payload numbers carry float noise (volume_km 42.5333…); one decimal is
 * all a weekly total needs (#915).
 */
function tile(label: string, value: unknown, unit?: string): VitalItem | null {
  return typeof value === "number" && Number.isFinite(value)
    ? { label, value: formatNumber(value, 1), unit }
    : null;
}

/**
 * The week's logged energy balance as one more weight cell (#1439): the mean,
 * with where it sits against the target band as the note — warn only when the
 * mean left the band. `energy` is JSON the /weekly-review skill writes, so each
 * field is checked before it is shown, and a missing mean drops the cell.
 */
function energyTile(energy: WeeklyReviewEnergy | null | undefined): VitalItem | null {
  const mean = energy?.mean_balance_kcal;
  if (typeof mean !== "number" || !Number.isFinite(mean)) {
    return null;
  }
  const verdict = typeof energy?.verdict === "string" ? energy.verdict : null;
  const days =
    typeof energy?.paired_days === "number" ? `${energy.paired_days}日分` : null;
  const note = [verdictText(verdict), days].filter(Boolean).join(" · ");
  return {
    label: "平均収支",
    value: formatSigned(mean, 0),
    unit: "kcal/日",
    note: note !== "" ? note : undefined,
    noteTone: verdictTone(verdict),
  };
}

/** The measured cells of one group, as the shared vitals row (#1187). */
function StatVitals({
  items,
  ariaLabel,
}: {
  items: (VitalItem | null)[];
  ariaLabel: string;
}) {
  const shown = items.filter((item): item is VitalItem => item !== null);
  if (shown.length === 0) {
    return null;
  }
  return <VitalsRow items={shown} ariaLabel={ariaLabel} columns={3} size="sm" />;
}

/** "Aレース（フルマラソン）まで 12週" countdown label, or null when unknown. */
function raceCountdown(
  label: string,
  race: string | null | undefined,
  weeks: number | null | undefined,
): string | null {
  if (race == null && weeks == null) {
    return null;
  }
  const name = race != null ? `（${race}）` : "";
  const remaining = typeof weeks === "number" ? `${weeks}週` : "残り週数 未確定";
  return `${label}レース${name}まで ${remaining}`;
}

/** The ISO day `days` after another; null for a string that is not a date. */
function shiftDay(iso: string | undefined, days: number): string | null {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * The week as the page's title, with the weeks either side and the list.
 * Shared with the empty state, so a week nobody reviewed is not a dead end.
 */
function PageHeader({ weekStart }: { weekStart: string | undefined }) {
  const end = shiftDay(weekStart, 6);
  const previous = shiftDay(weekStart, -7);
  const next = shiftDay(weekStart, 7);
  return (
    <div className="flex flex-col gap-3">
      <nav
        aria-label="週の移動"
        className="flex flex-wrap items-baseline gap-x-5 gap-y-1 font-mono text-[13px]"
      >
        <Link to="/weekly-reviews">← 一覧へ</Link>
        {previous != null && (
          <Link to={`/weekly-reviews/${previous}`}>前の週</Link>
        )}
        {next != null && <Link to={`/weekly-reviews/${next}`}>次の週</Link>}
      </nav>
      <SectionHeading
        title={
          weekStart != null && end != null
            ? `${shortDate(weekStart)}〜${shortDate(end)} の週`
            : "週次レビュー"
        }
      />
    </div>
  );
}

/** One week. Keyed by it, so a version picked in one does not follow to the next. */
export default function WeeklyReviewDetail() {
  const { weekStart } = useParams<{ weekStart: string }>();
  return <WeekPage key={weekStart} weekStart={weekStart} />;
}

function WeekPage({ weekStart }: { weekStart: string | undefined }) {
  usePageTitle(weekStart != null ? `${shortDate(weekStart)} の週` : "週次レビュー");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const versionsQuery = useWeeklyReviewVersions(weekStart);
  const versions = versionsQuery.data ?? [];
  // The week's structured prescriptions live in the month grid's payload
  // (#983); the review page shows them with the coach's verdict merged in.
  const monthPlanQuery = useMonthPlan(weekStart?.slice(0, 7));

  if (versionsQuery.isPending || monthPlanQuery.isLoading) {
    return <PageLoading />;
  }
  if (versionsQuery.error) {
    return (
      <PageError
        error={versionsQuery.error}
        onRetry={() => void versionsQuery.refetch()}
      />
    );
  }
  // An unreviewed (or mistyped) week has no versions. It used to render
  // nothing at all — a white page with no explanation and no way back (#914).
  const planWeeks = monthPlanQuery.data?.weeks;
  const planWeek = Array.isArray(planWeeks)
    ? (planWeeks.find((week) => week.week_start === weekStart) ?? null)
    : null;
  const days = planWeek?.days ?? [];
  // Without the plan the week would read as one nobody ran.
  const planError = monthPlanQuery.error != null && (
    <ErrorPanel
      message={`予定と記録を読み込めませんでした: ${monthPlanQuery.error.message}`}
      onRetry={() => void monthPlanQuery.refetch()}
    />
  );
  const todayIso = toIsoDate(new Date());

  if (versions.length === 0) {
    const planned = days.some(
      (day) => day.prescriptions.length > 0 || day.activities.length > 0,
    );
    return (
      <div className="flex flex-col gap-8">
        <PageHeader weekStart={weekStart} />
        <EmptyState
          message="この週のレビューはありません"
          hint={
            <Link
              to="/weekly-reviews"
              className="font-medium text-accent underline underline-offset-2 hover:text-ink"
            >
              週次レビュー一覧へ
            </Link>
          }
        />
        {planError}
        {planned && (
          <WeekDays days={days} verdict={[]} asWritten={false} todayIso={todayIso} />
        )}
      </div>
    );
  }

  const review = versions[Math.min(selectedIndex, versions.length - 1)];
  const data = review.review_data;
  const written = review.created_at ?? review.review_date;
  const thisWeek = data?.this_week;
  const periodization = data?.periodization;
  const verdict = data?.verdict ?? [];
  const recommendations = data?.recommendations ?? [];
  const garminNextWeek = data?.garmin_next_week ?? [];
  // Only calendar items that contradict the block are saved (#980), so the
  // Garmin card states the conflicts. Reviews written before the block ledger
  // keep their raw planned-workout table.
  const garminConflicts = data?.garmin_conflicts ?? [];
  const showConflicts = garminConflicts.length > 0;
  const intensityDistribution = thisWeek?.intensity_distribution;
  const intensityEntries =
    intensityDistribution != null
      ? Object.entries(intensityDistribution).filter(
          ([, v]) => typeof v === "number" || typeof v === "string",
        )
      : [];
  const weightTracking = data?.weight_tracking;
  const recovery = data?.recovery;
  const weeklyRamp = data?.weekly_ramp;
  const expectedPhase = periodization?.expected_phase;
  const garminPhase = periodization?.garmin_phase;
  // The two phase chips already carry the comparison, so the gap sentence only
  // earns a line of its own when they disagree (or one of them is missing).
  const phaseGap = periodization?.gap;
  const showPhaseGap = phaseGap != null && expectedPhase !== garminPhase;
  const raceCountdowns = [
    raceCountdown("A", periodization?.a_race, periodization?.weeks_to_a_race),
    raceCountdown("B", periodization?.b_race, periodization?.weeks_to_b_race),
  ].filter((label): label is string => label != null);
  // `this_week` is always the *previous* week's actuals — the material the
  // plan week is judged against (the key keeps its old name for
  // compatibility). Labelling it 今週の実績 read as "this week" no matter which
  // week was open (#931), so the saved `actuals_week_start` names the week it
  // really covers. Older records without that field keep the bare label.
  const actualsWeekStart = data?.actuals_week_start;
  const actualsWeekEnd = weekEndIso(actualsWeekStart);
  const actualsTitle =
    actualsWeekStart != null && actualsWeekEnd != null
      ? `実績（${formatDate(actualsWeekStart)} 〜 ${formatDate(actualsWeekEnd)}）`
      : "実績";
  const [firstRecommendation, ...moreRecommendations] = recommendations;
  // An earlier version keeps the plan it was written for; only the latest one
  // goes with the prescriptions as they stand.
  const isStale = selectedIndex > 0;
  const reviewDays =
    days.length > 0
      ? days
      : verdict
          .filter((row) => row.date != null)
          .map((row) => ({
            date: row.date as string,
            in_month: true,
            prescriptions: [],
            activities: [],
          }))
          .filter(
            (day, index, all) =>
              all.findIndex((other) => other.date === day.date) === index,
          );
  const km = distanceRun(days);
  const runCount = days.flatMap((day) => day.activities).length;
  // The saved figures of the week before. Reviews that keep them only as free
  // notes have nothing to draw, and an empty card says less than none (#1839).
  const hasActuals =
    typeof thisWeek?.volume_km === "number" ||
    typeof thisWeek?.run_count === "number" ||
    thisWeek?.hr_discipline != null ||
    intensityEntries.length > 0 ||
    (Array.isArray(thisWeek?.highlights) && thisWeek.highlights.length > 0);
  const hasMaterial =
    hasActuals || weightTracking != null || typeof recovery === "string";
  const hasAssessment =
    data?.goal_alignment != null ||
    periodization != null ||
    typeof weeklyRamp === "string";
  const hasCarryOver =
    showConflicts || garminNextWeek.length > 0 || data?.continuity_note != null;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader weekStart={weekStart} />

      {isStale && (
        <p className="text-sm font-bold text-status-warn">
          前に保存した版のレビューです。
        </p>
      )}

      {data == null ? (
        <p className="py-4 text-center text-sm text-ink-muted">
          レビューデータがありません
        </p>
      ) : (
        <>
          {/* What the coach made of the week comes first (#1839). */}
          {data.overall != null && (
            <section
              aria-label="総評"
              className="flex max-w-[720px] flex-col gap-1"
            >
              {/* Written before the week was run, so it says when: on a week
                  gone by it would read as the verdict on the result. */}
              {written != null && (
                <p className="text-[13px] text-ink-muted">
                  コーチの見立て（{shortDate(written)} 時点）
                </p>
              )}
              <ClampedProse text={data.overall} lines={8} markdown />
            </section>
          )}

          <section aria-label="7日間" className="flex flex-col gap-3">
            <SectionHeading
              as="h2"
              title="7日間"
              note={
                runCount > 0
                  ? `走った ${formatNumber(km, 1)}km · ${runCount}回`
                  : undefined
              }
            />
            {planError}
            {reviewDays.length > 0 ? (
              <WeekDays
                days={reviewDays}
                verdict={verdict}
                asWritten={isStale}
                todayIso={todayIso}
              />
            ) : (
              !planError && (
                <p className="text-sm text-ink-muted">予定も記録もありません</p>
              )
            )}
          </section>

          {recommendations.length > 0 && (
            <section aria-label="申し送り" className="flex flex-col gap-3">
              <SectionHeading as="h2" title="申し送り" />
              {/* The lead action is the one to act on; the rest are folded
                  away so the block states a single next step (#906). */}
              <CoachNote>{firstRecommendation}</CoachNote>
              {moreRecommendations.length > 0 && (
                <Disclosure title={`残りの申し送り ${moreRecommendations.length}件`}>
                  <ul className="max-w-[720px] list-disc space-y-1 pl-5 text-sm leading-[1.7] text-ink-soft">
                    {moreRecommendations.map((rec, i) => (
                      // eslint-disable-next-line react-x/no-array-index-key
                      <li key={i}>
                        <MarkdownText inline>{rec}</MarkdownText>
                      </li>
                    ))}
                  </ul>
                </Disclosure>
              )}
            </section>
          )}

          {(hasMaterial || hasAssessment || hasCarryOver) && (
            <Disclosure title="レビューの材料">
              <div className="flex flex-col gap-8">
          {hasMaterial && (
          <Group title={actualsTitle}>
            {hasActuals && (
            <Section id="wr-actuals" title="実績サマリー">
              {thisWeek != null && (
                <div className="space-y-3 text-sm text-ink-soft">
                  <StatVitals
                    ariaLabel="今週の数値"
                    items={[
                      tile("走行距離", thisWeek.volume_km, "km"),
                      tile("ラン回数", thisWeek.run_count, "回"),
                    ]}
                  />
                  {/* HR discipline is a sentence, not a tag: as a chip it kept
                      its one line and ran past the content width (#1144). */}
                  {thisWeek.hr_discipline != null && (
                    <p className="font-mono text-xs break-words text-ink-soft">
                      {thisWeek.hr_discipline}
                    </p>
                  )}
                  {intensityEntries.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      {intensityEntries.map(([k, v]) => (
                        <span
                          key={k}
                          className="rounded-sm bg-well px-2.5 py-1 text-xs font-medium whitespace-nowrap text-ink-muted"
                        >
                          {typeof v === "number"
                            ? formatIntensityShare(k, v)
                            : `${intensityLabel(k)} ${String(v)}`}
                        </span>
                      ))}
                    </div>
                  )}
                  {Array.isArray(thisWeek.highlights) &&
                    thisWeek.highlights.length > 0 && (
                      <ul className="list-disc space-y-0.5 pl-5 text-ink-muted">
                        {thisWeek.highlights.map((h, i) => (
                          // eslint-disable-next-line react-x/no-array-index-key
                          <li key={i}>{h}</li>
                        ))}
                      </ul>
                    )}
                </div>
              )}
            </Section>
            )}

            {/* Weight tracking (#597) */}
            {weightTracking != null && (
              <Section id="wr-weight" title="体重トラッキング">
                <div className="space-y-3 text-sm text-ink-soft">
                  <StatVitals
                    ariaLabel="体重の数値"
                    items={[
                      tile("直近中央値", weightTracking.recent_median_kg, "kg"),
                      tile("BMI", weightTracking.bmi),
                      energyTile(weightTracking.energy),
                    ]}
                  />
                  {(weightTracking.trend != null ||
                    weightTracking.week_classification != null ||
                    weightTracking.flag != null) && (
                    /*
                      Trend and classification are descriptions, not states:
                      as badges they read like three alerts of equal weight
                      (#1187). They are one muted mono line now, and only the
                      flag — the agent actually raising a concern — is marked.
                    */
                    <p className="font-mono text-xs text-ink-soft">
                      {[
                        weightTracking.trend,
                        weightTracking.week_classification,
                      ]
                        .filter((part) => part != null)
                        .join(" · ")}
                      {weightTracking.flag != null && (
                        <>
                          {(weightTracking.trend != null ||
                            weightTracking.week_classification != null) &&
                            " · "}
                          <span className="font-bold text-status-warn">
                            {weightTracking.flag}
                          </span>
                        </>
                      )}
                    </p>
                  )}
                  {weightTracking.target_first != null && (
                    <p className="text-xs text-ink-muted">
                      第一目標: {weightTracking.target_first}
                    </p>
                  )}
                </div>
              </Section>
            )}

            {/* Recovery (#597) — string only for now */}
            {typeof recovery === "string" && (
              <Section id="wr-recovery" title="リカバリー">
                <ClampedProse
                  text={recovery}
                  lines={PROSE_CLAMP_LINES}
                  markdown
                />
              </Section>
            )}
          </Group>
          )}
          {hasAssessment && (
          <Group title="評価">
            {/* Goal alignment */}
            {data.goal_alignment != null && (
              <Section id="wr-goal" title="目標との整合">
                <ClampedProse
                  text={data.goal_alignment}
                  lines={PROSE_CLAMP_LINES}
                  markdown
                />
              </Section>
            )}

            {/* Periodization (#286) — render only when present */}
            {periodization != null && (
              <Section id="wr-periodization" title="目標逆算フェーズ">
                <div className="space-y-3 text-sm text-ink-soft">
                  {/* A countdown is a reading, not a state: one muted line
                      each, rather than a row of neutral badges (#1187). */}
                  {raceCountdowns.map((label) => (
                    <p key={label} className="font-mono text-xs text-ink-soft">
                      {label}
                    </p>
                  ))}
                  {/* The expected phase is often a whole sentence of reasoning
                      ("テーパー前の最終デロード。ロングを…"), so it wraps as
                      prose (#1144). The Garmin phase now reads as prose too,
                      and is marked only when it disagrees with the plan. */}
                  {expectedPhase != null && (
                    <p className="font-mono text-xs break-words text-ink-soft">
                      想定 {expectedPhase}
                    </p>
                  )}
                  {garminPhase != null && (
                    <p
                      className={`font-mono text-xs ${
                        showPhaseGap
                          ? "font-bold text-status-warn"
                          : "text-ink-soft"
                      }`}
                    >
                      Garmin {garminPhase}
                    </p>
                  )}
                  {showPhaseGap && phaseGap != null && (
                    <p className="text-xs text-ink-muted">
                      ギャップ: <MarkdownText inline>{phaseGap}</MarkdownText>
                    </p>
                  )}
                </div>
              </Section>
            )}

            {/* Weekly ramp (#597) — string only for now */}
            {typeof weeklyRamp === "string" && (
              <Section id="wr-ramp" title="週次ランプ">
                <ClampedProse
                  text={weeklyRamp}
                  lines={PROSE_CLAMP_LINES}
                  markdown
                />
              </Section>
            )}
          </Group>
          )}
          {hasCarryOver && (
            <Group title="Garmin と前回のレビュー">
              {/* Garmin conflicts (#980): only the calendar items that
                  contradict the block are worth acting on. */}
              {showConflicts && (
                <Section id="wr-garmin" title="Garmin との衝突">
                  <ScrollTable minWidthClass="min-w-[28rem]">
                    <thead>
                      <tr className="border-b border-ink font-mono text-[11px] tracking-[0.04em] text-ink-muted">
                        <th
                          scope="col"
                          className={`px-2 py-2 text-left font-medium ${NOWRAP_CELL}`}
                        >
                          日付
                        </th>
                        <th
                          scope="col"
                          className={`min-w-[8rem] px-2 py-2 text-left font-medium ${NOWRAP_CELL}`}
                        >
                          Garmin の予定
                        </th>
                        <th
                          scope="col"
                          className="px-2 py-2 text-left font-medium"
                        >
                          理由
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {garminConflicts.map((conflict, i) => (
                        // eslint-disable-next-line react-x/no-array-index-key
                        <tr key={i} className="hover:bg-surface">
                          <td
                            className={`px-2 py-2 text-left font-mono text-ink-soft ${NOWRAP_CELL}`}
                          >
                            {conflict.date ?? "-"}
                          </td>
                          <td className="min-w-[8rem] px-2 py-2 text-left text-ink-soft">
                            {conflict.garmin_title ?? "-"}
                          </td>
                          <td className="px-2 py-2 text-left text-ink-muted">
                            {conflict.reason ?? "-"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </ScrollTable>
                </Section>
              )}

              {/* Garmin next-week planned workouts (#597) — pre-ledger reviews */}
              {!showConflicts && garminNextWeek.length > 0 && (
                <Section id="wr-garmin" title="来週のGarminワークアウト">
                  <ScrollTable minWidthClass="min-w-[28rem]">
                    <thead>
                      <tr className="border-b border-ink font-mono text-[11px] tracking-[0.04em] text-ink-muted">
                        <th
                          scope="col"
                          className={`px-2 py-2 text-left font-medium ${NOWRAP_CELL}`}
                        >
                          日付
                        </th>
                        <th
                          scope="col"
                          className={`px-2 py-2 text-left font-medium ${NOWRAP_CELL}`}
                        >
                          種別
                        </th>
                        <th
                          scope="col"
                          className="px-2 py-2 text-left font-medium"
                        >
                          タイトル
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {garminNextWeek.map((w, i) => (
                        // eslint-disable-next-line react-x/no-array-index-key
                        <tr key={i} className="hover:bg-surface">
                          <td
                            className={`px-2 py-2 text-left font-mono text-ink-soft ${NOWRAP_CELL}`}
                          >
                            {w.date ?? "-"}
                          </td>
                          <td
                            className={`px-2 py-2 text-left text-ink-soft ${NOWRAP_CELL}`}
                          >
                            {w.type ?? "-"}
                          </td>
                          <td className="px-2 py-2 text-left text-ink-muted">
                            {w.title ?? "-"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </ScrollTable>
                </Section>
              )}

              {/* Continuity with the previous review (#597) */}
              {data.continuity_note != null && (
                <Section id="wr-continuity" title="前回からの継続性">
                  <ClampedProse
                    text={data.continuity_note}
                    lines={PROSE_CLAMP_LINES}
                    markdown
                  />
                </Section>
              )}
            </Group>
          )}
              </div>
            </Disclosure>
          )}
        </>
      )}

      <VersionSelect
        id="version-select"
        options={versions.map((v) => ({
          key: String(v.review_id),
          stamp: v.created_at ?? v.review_date,
        }))}
        selectedIndex={selectedIndex}
        onSelect={setSelectedIndex}
      />
    </div>
  );
}
