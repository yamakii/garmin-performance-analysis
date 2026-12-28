import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  useDurabilityTrend,
  useEasyPaceTrend,
  useFormTrend,
  useIntensityTrend,
  useObjectiveFitnessTrend,
  useTrendNarration,
  useVolumeTrend,
  useWeightEconomyCoupling,
} from "../api/hooks";
import type { EasyPacePoint, IntensityMonth } from "../api/trends";
import QueryBoundary from "../components/QueryBoundary";
import SectionBlock from "../components/SectionBlock";
import Segment, { type SegmentOption } from "../components/Segment";
import SectionNav from "../components/SectionNav";
import NarrationNotice from "../components/NarrationNotice";
import VerdictLine from "../components/VerdictLine";
import VitalsRow, { type VitalItem } from "../components/VitalsRow";
import { dayTime, shortDay } from "../components/timeAxis";
import { usePageTitle } from "../hooks/usePageTitle";
import type { DurabilityActivity } from "../types";
import { formatPaceValue, toIsoDate } from "../utils/format";
import { formatSigned } from "../utils/formatNumber";
import {
  EASY_PACE_MOVE_PCT,
  VDOT_MOVE,
  performanceVerdict,
} from "../utils/verdict";
import DurabilityBlock, {
  FADE_LINE_PCT,
  isReference,
} from "./trends/DurabilityBlock";
import EasyPaceBlock, { monthText } from "./trends/EasyPaceBlock";
import FitnessBlock from "./trends/FitnessBlock";
import FormBlock from "./trends/FormBlock";
import IntensityBlock from "./trends/IntensityBlock";
import VolumeBlock from "./trends/VolumeBlock";
import {
  type Change,
  easyPaceChange,
  intensityBars,
  monthlyPaces,
  paceMonthsBefore,
  periodWindow,
  vdotChange,
  type Period,
} from "./trends/performanceSeries";

/**
 * "速くなっているか?" — the longitudinal performance read (#1121, #1771).
 *
 * The page opens with the verdict and what moved in four weeks, then the
 * four numbers behind it, then one section per question: how fast, how fast at
 * the same heart rate, how much, how hard, how well it holds, and the form. One
 * period switch moves every chart, so the sections can be read against each
 * other. What only refines an answer is folded away under its section.
 *
 * Each block owns its query and failure via `QueryBoundary`.
 */

/** The comparison window of the verdict and the "4週で" note. */
const FOUR_WEEKS_DAYS = 28;

const DAY_MS = 86_400_000;

/**
 * Days the heat model is fitted on. Under a year it has no summer to set
 * against a winter, and the trend of the training passes for the weather; over
 * five years the API refuses.
 */
const HEAT_MIN_DAYS = 366;
const HEAT_MAX_DAYS = 1825;

const PERIOD_OPTIONS: SegmentOption<Period>[] = [
  { value: "half", label: "半年" },
  { value: "year", label: "1年" },
  { value: "all", label: "全期間" },
];

/** Days from `from` to `to`, both ISO days. */
function daysBetween(from: string, to: string): number {
  return Math.round((dayTime(to) - dayTime(from)) / DAY_MS);
}

/**
 * The verdict's reason in words (#1842): what each of its two measures did. The
 * coach's weekly write-up took this place, but it is about one week and runs to
 * a paragraph. The pace is given as a difference: its four-week value is not the
 * month's median shown just below, and two near-equal paces read as an error.
 */
function changeSentence(vdot: Change | null, pace: Change | null): string {
  const parts: string[] = [];
  if (vdot != null) {
    const [from, to] = [vdot.from.toFixed(1), vdot.to.toFixed(1)];
    parts.push(
      Math.abs(vdot.to - vdot.from) <= VDOT_MOVE
        ? `実走からのVDOTは ${to} でほぼ同じです。`
        : `実走からのVDOTは ${from} から ${to} になりました。`,
    );
  }
  if (pace != null) {
    const seconds = Math.round(Math.abs(pace.to - pace.from));
    parts.push(
      Math.abs(pace.from / pace.to - 1) * 100 <= EASY_PACE_MOVE_PCT
        ? "心拍140のペースはほぼ同じです。"
        : `心拍140のペースは1kmあたり${seconds}秒${pace.to < pace.from ? "速く" : "遅く"}なりました。`,
    );
  }
  return parts.length > 0 ? `4週で、${parts.join("")}` : "";
}

/** The four numbers the page is read for, each linked to its section. */
function vitalsItems({
  vdot,
  vdotDelta,
  easyPace,
  intensity,
  longRuns,
  today,
}: {
  vdot: number | null;
  vdotDelta: number | null;
  easyPace: EasyPacePoint[];
  intensity: IntensityMonth[];
  longRuns: DurabilityActivity[];
  today: string;
}): VitalItem[] {
  const paces = monthlyPaces(easyPace);
  const pace = paces[paces.length - 1];
  const halfYearAgo =
    pace != null ? paceMonthsBefore(paces, pace.month, 6) : null;
  const month = intensityBars(
    intensity,
    "year",
    periodWindow("year", today, null),
  )
    .filter((bar) => bar.easyPct != null)
    .at(-1);
  const long = longRuns[longRuns.length - 1];
  const faded =
    long != null && !isReference(long) && long.decoupling_pct > FADE_LINE_PCT;
  return [
    {
      label: "実走からのVDOT",
      value: vdot != null ? vdot.toFixed(1) : "—",
      note:
        vdotDelta != null ? `4週で ${formatSigned(vdotDelta)}` : "直近90日の最高",
      to: "#fitness",
    },
    {
      label: "心拍140のペース",
      value: pace != null ? formatPaceValue(pace.pace) : "—",
      unit: pace != null ? "/km" : undefined,
      note:
        pace == null
          ? "イージーのラン"
          : halfYearAgo != null
            ? `${monthText(pace.month)}・半年前は ${formatPaceValue(halfYearAgo.pace)}`
            : `${monthText(pace.month)}の真ん中の値`,
      to: "#easy-pace",
    },
    {
      label: "低い強度の割合",
      value: month?.easyPct != null ? month.easyPct.toFixed(0) : "—",
      unit: month != null ? "%" : undefined,
      note: month != null ? `${monthText(month.key)}・時間の割合` : "時間の割合",
      to: "#intensity",
    },
    {
      label: "後半の落ち",
      value: long != null ? formatSigned(long.decoupling_pct) : "—",
      unit: long != null ? "%" : undefined,
      note:
        long != null
          ? `${shortDay(long.activity_date)} ${long.distance_km.toFixed(0)}km・目安は${FADE_LINE_PCT}%以下`
          : `目安は${FADE_LINE_PCT}%以下`,
      noteTone: faded ? "warn" : "muted",
      to: "#durability",
    },
  ];
}

export default function Performance() {
  usePageTitle("走力");
  const [period, setPeriod] = useState<Period>("year");
  const today = toIsoDate(new Date());

  const volumeQuery = useVolumeTrend("week");
  const fitnessQuery = useObjectiveFitnessTrend();
  const easyPaceQuery = useEasyPaceTrend();
  const intensityQuery = useIntensityTrend();
  const formQuery = useFormTrend();
  const weightEconomyQuery = useWeightEconomyCoupling();
  const narrationQuery = useTrendNarration("week");

  const firstDay = volumeQuery.data?.[0]?.bucket ?? null;
  const window = useMemo(
    () => periodWindow(period, today, firstDay),
    [period, today, firstDay],
  );
  const days = daysBetween(window.from, today);
  const durabilityQuery = useDurabilityTrend(days);

  // The verdict and the vitals row read whatever has landed: a missing block is
  // an em dash in one cell, not an error banner over the page. The blocks
  // themselves still surface their own failures through `QueryBoundary`.
  const narration = narrationQuery.data ?? null;
  const curve = fitnessQuery.data?.objective_curve ?? [];
  const vdotMove = vdotChange(curve, FOUR_WEEKS_DAYS);
  const vdotDelta = vdotMove != null ? vdotMove.to - vdotMove.from : null;
  const paceMove = easyPaceChange(
    easyPaceQuery.data ?? [],
    today,
    FOUR_WEEKS_DAYS,
  );
  const verdict = performanceVerdict(narration, {
    vdotDelta4w: vdotDelta,
    easyPaceDeltaPct4w:
      paceMove != null ? (paceMove.from / paceMove.to - 1) * 100 : null,
  });
  const lead = changeSentence(vdotMove, paceMove);

  // One list drives both the in-page table of contents and the blocks, so the
  // nav can never point at an anchor that is not rendered.
  const sections: { id: string; label: string; content: ReactNode }[] = [
    {
      id: "fitness",
      label: "走力",
      content: (
        <QueryBoundary label="走力" query={fitnessQuery}>
          {(data) => <FitnessBlock data={data} window={window} />}
        </QueryBoundary>
      ),
    },
    {
      id: "easy-pace",
      label: "同じ心拍でのペース",
      content: (
        <QueryBoundary label="同じ心拍でのペース" query={easyPaceQuery}>
          {(data) => (
            <EasyPaceBlock
              data={data}
              window={window}
              weightEconomy={weightEconomyQuery.data ?? null}
              heatDays={Math.min(
                Math.max(days, HEAT_MIN_DAYS),
                HEAT_MAX_DAYS,
              )}
            />
          )}
        </QueryBoundary>
      ),
    },
    {
      id: "volume",
      label: "走行量",
      content: (
        <QueryBoundary label="走行量" query={volumeQuery}>
          {(data) => <VolumeBlock data={data} window={window} period={period} />}
        </QueryBoundary>
      ),
    },
    {
      id: "intensity",
      label: "強度の配分",
      content: (
        <QueryBoundary label="強度の配分" query={intensityQuery}>
          {(data) => (
            <IntensityBlock data={data} window={window} period={period} />
          )}
        </QueryBoundary>
      ),
    },
    {
      id: "durability",
      label: "後半の落ち",
      content: (
        <QueryBoundary label="後半の落ち" query={durabilityQuery}>
          {(data) => <DurabilityBlock runs={data.activities} window={window} />}
        </QueryBoundary>
      ),
    },
    {
      id: "form",
      label: "フォーム",
      content: (
        <QueryBoundary label="フォーム" query={formQuery}>
          {(data) => <FormBlock data={data} window={window} />}
        </QueryBoundary>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-12">
      <div className="flex flex-col gap-4">
        <VerdictLine
          verdict={verdict.verdict}
          verdictTone={verdict.tone}
          rest={verdict.rest}
          lead={lead !== "" ? lead : undefined}
        />
        {narration != null && (
          <Link
            to={`/weekly-notes/${narration.period_start}`}
            className="flex min-h-11 items-center self-start font-mono text-[13px] hover:underline md:min-h-0"
          >
            {shortDay(narration.period_start)}〜{shortDay(narration.period_end)}{" "}
            のコーチ解説 →
          </Link>
        )}
        <NarrationNotice />
      </div>

      <VitalsRow
        ariaLabel="客観指標"
        items={vitalsItems({
          vdot: curve[curve.length - 1]?.vdot ?? null,
          vdotDelta,
          easyPace: easyPaceQuery.data ?? [],
          intensity: intensityQuery.data ?? [],
          longRuns: durabilityQuery.data?.activities ?? [],
          today,
        })}
      />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Segment
          options={PERIOD_OPTIONS}
          value={period}
          onChange={setPeriod}
          ariaLabel="期間"
        />
        <p className="text-[13px] text-ink-muted">
          下のグラフの期間が切り替わります
        </p>
      </div>

      <SectionNav items={sections.map(({ id, label }) => ({ id, label }))} />

      {sections.map(({ id, label, content }) => (
        <SectionBlock key={id} id={id} title={label} stacked>
          {content}
        </SectionBlock>
      ))}
    </div>
  );
}
