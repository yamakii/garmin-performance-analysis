import type { ReactNode } from "react";
import {
  useBodyCompositionTrend,
  useEnergyBalance,
  useFormAnomalyFlags,
  useRecoveryStatus,
  useRecoveryTrend,
  useTrainingLoad,
  useWellnessBaselineDeviation,
} from "../api/hooks";
import QueryBoundary, { type QueryLike } from "../components/QueryBoundary";
import SectionBlock from "../components/SectionBlock";
import VerdictLine from "../components/VerdictLine";
import VitalsRow, { type VitalItem } from "../components/VitalsRow";
import { usePageTitle } from "../hooks/usePageTitle";
import type {
  AcwrStatus,
  AcwrTrend,
  EnergyBalance,
  MetricBaseline,
  RecoveryStatus,
  RecoveryTrend,
  WellnessBaselineDeviation,
} from "../types";
import { baselineBand, hrvNote } from "../utils/baselineZ";
import { shortDay } from "../components/timeAxis";
import { formatNumber } from "../utils/formatNumber";
import { conditionVerdict } from "../utils/verdict";
import BodyCompositionChart from "./trends/BodyCompositionChart";
import EnergyBalancePanel from "./trends/EnergyBalancePanel";
import { monthDay } from "./trends/energyBalanceLabels";
import FormAnomalyFlagsCard from "./trends/FormAnomalyFlagsCard";
import RecoveryPanel from "./trends/RecoveryPanel";
import TrainingLoadBlock from "./trends/TrainingLoadBlock";

/** The three endpoints behind the vitals row, as one block's worth of data. */
interface VitalsData {
  load: AcwrTrend | null;
  recovery: RecoveryTrend | null;
  status: RecoveryStatus | null;
}

const ACWR_LABELS: Record<AcwrStatus, string> = {
  undertraining: "負荷不足",
  optimal: "最適",
  caution: "注意",
  high_risk: "高リスク",
  insufficient_data: "データ不足",
};

/** ACWR status → note tone; only 注意 and 高リスク get a colour. */
const ACWR_TONE: Partial<Record<AcwrStatus, "warn" | "bad">> = {
  caution: "warn",
  high_risk: "bad",
};

/** A number, or the em dash that stands in for a missing reading. */
function reading(value: number | null | undefined, digits = 0): string {
  return value != null ? formatNumber(value, digits) : "—";
}

/** "基準 44–48" / "基準外 44–48" — where the reading sits in its own band. */
function bandNote(metric: MetricBaseline | null, label: string): string {
  const band = baselineBand(metric);
  if (band == null) {
    return "基準データなし";
  }
  return `${metric?.adverse === true ? "基準外" : label} ${band}`;
}

/** "MM/DD – MM/DD" of the energy-balance window, once the data has landed. */
function energyWindowNote(data: EnergyBalance | undefined): string | undefined {
  const days = data?.days.filter((day) => day.in_window) ?? [];
  if (days.length === 0) {
    return undefined;
  }
  return `${monthDay(days[0].date)} – ${monthDay(days[days.length - 1].date)}`;
}

/**
 * Why there is no energy balance to draw, or null when the panel has something
 * to show. A thin window of a logbook still being kept stays a panel: which
 * days are missing, and why, is the useful part then.
 */
function energyQuietText(data: EnergyBalance): string | null {
  const { window, logging } = data;
  const stopped = logging.lapsed && window.status !== "ok";
  if (window.status !== "no_logging" && !stopped) {
    return null;
  }
  // An empty window is not an empty logbook: say when the records ended.
  return logging.last_logged_date != null
    ? `食事の記録が ${shortDay(logging.last_logged_date)} で止まっているので、計算していません。`
    : "食事の記録がありません。";
}

/**
 * A section with nothing to report: its heading and one sentence on one line.
 * It keeps the anchor and the heading of the full section, so a jump and a
 * screen reader find it either way.
 */
function QuietLine({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className="flex scroll-mt-[60px] flex-wrap items-baseline gap-x-3 gap-y-1"
    >
      <h2 className="text-sm font-bold text-ink">{title}</h2>
      <div className="min-w-0 text-sm [&_p]:text-sm">{children}</div>
    </section>
  );
}

/** The four readings the morning turns on, in the order the verdict used them. */
function vitalsItems(
  { load, recovery, status }: VitalsData,
  baseline: WellnessBaselineDeviation | null,
): VitalItem[] {
  const hrv = recovery?.hrv ?? null;
  const rhr = recovery?.rhr ?? null;
  const acwr = load?.current ?? null;
  const hrvLine = hrvNote(baseline?.hrv ?? null, hrv);
  const rhrBaseline = baseline?.rhr ?? null;
  const readiness = baseline?.readiness ?? null;

  return [
    {
      label: "HRV 夜間",
      value: reading(hrv?.latest_ms),
      unit: "ms",
      note: hrvLine.note,
      noteTone: hrvLine.warn ? "warn" : "muted",
    },
    {
      // Last night's reading, because that is what the note judges. The 7-day
      // median stands in only when the night was not recorded (#1758).
      label: "安静時心拍",
      value: reading(rhrBaseline?.today ?? rhr?.median_7d),
      unit: "bpm",
      note: bandNote(rhrBaseline, "基準"),
      noteTone: rhrBaseline?.adverse === true ? "warn" : "muted",
    },
    {
      label: "睡眠 / 準備度 / BB",
      value: (
        <>
          {reading(status?.sleep_score)}
          <span className="mx-1.5 text-[13px] text-ink-muted">/</span>
          {reading(status?.training_readiness)}
          <span className="mx-1.5 text-[13px] text-ink-muted">/</span>
          {reading(status?.body_battery_high)}
        </>
      ),
      // The verdict names 準備度 when it is out of band, and no chart below
      // draws it, so this cell is where its band is stated.
      note:
        readiness?.adverse === true
          ? `準備度 ${bandNote(readiness, "基準")}`
          : "睡眠スコア / 準備度 / Body Battery",
      noteTone: readiness?.adverse === true ? "warn" : "muted",
    },
    {
      label: "負荷 ACWR",
      value:
        acwr?.acwr != null && acwr.status !== "insufficient_data"
          ? formatNumber(acwr.acwr, 2)
          : "—",
      note:
        acwr != null
          ? `${ACWR_LABELS[acwr.status]} · 直近7日 ${formatNumber(acwr.acute_load_7d, 1)}km`
          : "直近7日 —",
      noteTone: acwr != null ? (ACWR_TONE[acwr.status] ?? "muted") : "muted",
    },
  ];
}

/**
 * "今の体の状態は?" — the morning's recovery read, as a brief.
 *
 * The page opens with the verdict (how recovered the body is, what is out of
 * band), states the four numbers
 * behind it once, and then spends one section on each supporting reading: the
 * recovery trend against the personal baseline, the training load and body
 * composition. This week's cautions and the logged energy balance (#1439) close
 * the page, as one line each on a day they have nothing to say (#1768).
 *
 * The `form-anomaly` / `recovery` / `training-load` anchors are the home vitals
 * row's deep-link targets and the `/trends` redirect's, so they sit on the
 * sections themselves and exist from first paint — a jump must land even while
 * the data is still loading.
 *
 * Every section owns its query behind a `QueryBoundary`: a pending query is a
 * skeleton and a failed one a retryable in-card alert, so a single broken
 * endpoint no longer blanks the page behind an all-or-nothing banner.
 */
export default function Condition() {
  usePageTitle("体調");
  const formAnomalyFlagsQuery = useFormAnomalyFlags();
  const recoveryStatusQuery = useRecoveryStatus();
  const recoveryQuery = useRecoveryTrend();
  const wellnessBaselineQuery = useWellnessBaselineDeviation();
  const trainingLoadQuery = useTrainingLoad();
  const bodyCompositionQuery = useBodyCompositionTrend();
  const energyBalanceQuery = useEnergyBalance();

  // Supplementary readings: they qualify the verdict and the recovery band but
  // must not fail either, so they are read off the query rather than awaited.
  const baseline = wellnessBaselineQuery.data ?? null;
  const flags = formAnomalyFlagsQuery.data ?? null;

  // The heading is the first thing read, so it appears once and whole: it waits
  // for the baseline it names, or for that to fail (#1835).
  const verdictQuery: QueryLike<RecoveryStatus> = {
    data: wellnessBaselineQuery.isPending
      ? undefined
      : recoveryStatusQuery.data,
    error: recoveryStatusQuery.error,
    refetch: recoveryStatusQuery.refetch,
  };

  // The vitals row reads as one block, so it gets one boundary. Each of its
  // three endpoints also owns a section below, which reports its own failure —
  // so the row only fails when *every* reading is gone, and otherwise renders
  // what landed with an em dash in place of what did not. Restating one dead
  // endpoint as two alerts would make a single outage look like two.
  const vitalsErrors = [
    trainingLoadQuery.error,
    recoveryQuery.error,
    recoveryStatusQuery.error,
  ];
  const vitalsQuery: QueryLike<VitalsData> = {
    data:
      trainingLoadQuery.data === undefined &&
      recoveryQuery.data === undefined &&
      recoveryStatusQuery.data === undefined
        ? undefined
        : {
            load: trainingLoadQuery.data ?? null,
            recovery: recoveryQuery.data ?? null,
            status: recoveryStatusQuery.data ?? null,
          },
    error: vitalsErrors.every((error) => error != null)
      ? vitalsErrors[0]
      : null,
    refetch: () => {
      trainingLoadQuery.refetch();
      recoveryQuery.refetch();
      recoveryStatusQuery.refetch();
    },
  };

  const flagsNote =
    flags != null
      ? `直近${flags.weeks}週 · ${flags.scanned}本を走査${
          flags.limited ? "（上限により一部）" : ""
        }`
      : undefined;

  // A failed query is not quiet: it keeps the section and its retry button.
  const energyQuiet =
    energyBalanceQuery.error != null
      ? null
      : energyBalanceQuery.data != null
        ? energyQuietText(energyBalanceQuery.data)
        : "読み込んでいます…";

  return (
    <div className="flex flex-col gap-12">
      {/* ① 判定: 体はどこまで回復しているか */}
      <QueryBoundary label="回復判定" query={verdictQuery}>
        {(status) => {
          const verdict = conditionVerdict(status, baseline);
          return (
            <VerdictLine
              verdict={verdict.verdict}
              verdictTone={verdict.tone}
              rest={verdict.rest}
              lead={status.reasons[0] ?? null}
            />
          );
        }}
      </QueryBoundary>

      {/* ② 今朝の数値: 判定を支える4つの読み */}
      <QueryBoundary label="今朝の数値" query={vitalsQuery}>
        {(vitals) => (
          <VitalsRow
            id="today"
            ariaLabel="今朝の数値"
            items={vitalsItems(vitals, baseline)}
          />
        )}
      </QueryBoundary>

      {/* ③ 回復の推移: RHR と HRV を個人の基準に重ねて */}
      <SectionBlock id="recovery" title="回復の推移" stacked>
        <QueryBoundary label="回復の推移" query={recoveryQuery}>
          {(data) => <RecoveryPanel data={data} baseline={baseline} />}
        </QueryBoundary>
        {/* Without the baseline the charts still draw, but the reader has to
            know that the missing band is a failure and not an all-clear. */}
        {wellnessBaselineQuery.error != null && (
          <div className="mt-4">
            <QueryBoundary label="個人の基準" query={wellnessBaselineQuery}>
              {() => null}
            </QueryBoundary>
          </div>
        )}
      </SectionBlock>

      {/* ④ 訓練の負荷: 週の距離と急性 / 慢性の比 */}
      <SectionBlock id="training-load" title="訓練の負荷" stacked>
        <QueryBoundary label="訓練の負荷" query={trainingLoadQuery}>
          {(data) => <TrainingLoadBlock data={data} />}
        </QueryBoundary>
      </SectionBlock>

      {/* ⑤ 体組成: 体重の内訳 */}
      <SectionBlock title="体組成" stacked>
        <QueryBoundary label="体組成" query={bodyCompositionQuery}>
          {(data) => <BodyCompositionChart data={data} />}
        </QueryBoundary>
      </SectionBlock>

      {/* ⑥⑦ 伝えることが無い日は1行で済む2つ */}
      <div className="flex flex-col gap-4 border-t border-hairline pt-4">
        {flags != null && flags.flags.length > 0 ? (
          <SectionBlock
            id="form-anomaly"
            title="今週の注意点"
            note={flagsNote}
            noteMono
            stacked
          >
            <FormAnomalyFlagsCard data={flags} />
          </SectionBlock>
        ) : (
          <QuietLine id="form-anomaly" title="今週の注意点">
            {flags == null && formAnomalyFlagsQuery.error == null ? (
              <p role="status" className="text-ink-muted">
                直近のランを調べています…
              </p>
            ) : (
              <QueryBoundary label="今週の注意点" query={formAnomalyFlagsQuery}>
                {(data) => <FormAnomalyFlagsCard data={data} />}
              </QueryBoundary>
            )}
          </QuietLine>
        )}

        {energyQuiet != null ? (
          <QuietLine id="energy-balance" title="エネルギー収支">
            <p
              role={energyBalanceQuery.data == null ? "status" : undefined}
              className="text-ink-muted"
            >
              {energyQuiet}
            </p>
          </QuietLine>
        ) : (
          <SectionBlock
            id="energy-balance"
            title="エネルギー収支"
            note={energyWindowNote(energyBalanceQuery.data)}
            noteMono
            stacked
          >
            <QueryBoundary label="エネルギー収支" query={energyBalanceQuery}>
              {(data) => <EnergyBalancePanel data={data} />}
            </QueryBoundary>
          </SectionBlock>
        )}
      </div>
    </div>
  );
}
