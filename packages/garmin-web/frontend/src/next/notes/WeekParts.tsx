import { useActivities, useMornings, useVolumeTrend } from "../../api/hooks";
import type { NarratedWeek, VolumeTrendPoint } from "../../api/trends";
import { volumeWeeks } from "../../pages/trends/performanceSeries";
import { longDate } from "../dates";
import {
  Caption,
  Leads,
  Loaded,
  Paragraphs,
  Prose,
  Section,
  Waiting,
  type LeadItem,
} from "../parts";
import { isBelowBand, sevenDays } from "./mornings";
import MorningsFigure from "./MorningsFigure";
import WeeksFigure from "./WeeksFigure";

/** The week and the eight before it: two months of context, one phone wide. */
const WEEKS_SHOWN = 9;

/** Up to and including the week the note is on. */
function weeksUpTo(data: VolumeTrendPoint[], week: NarratedWeek) {
  return volumeWeeks(data, week.period_end)
    .filter(({ start }) => start <= week.period_start)
    .slice(-WEEKS_SHOWN);
}

interface PartProps {
  week: NarratedWeek;
  /** What the coach reads from the figure, above it. */
  comment?: string;
}

/** The week's mornings, drawn from the records and not by the coach. */
export function MorningsPart({ week, comment }: PartProps) {
  const mornings = useMornings(week.period_start, week.period_end);
  // The runs only stand over the mornings: when they fail the rest is drawn, but
  // it waits for them, so that their row does not push the page down later.
  const runs = useActivities({ from: week.period_start, to: week.period_end });
  const kmOn = (date: string) =>
    (runs.data ?? [])
      .filter((run) => run.activity_date.startsWith(date))
      .reduce((sum, run) => sum + (run.total_distance_km ?? 0), 0);
  return (
    <Section title="朝の回復">
      {comment != null && <Paragraphs text={comment} />}
      <Loaded label="朝の回復" query={mornings}>
        {(data) =>
          runs.isPending ? (
            <Waiting />
          ) : data.length === 0 ? (
            <Prose>この週の朝の記録はありません。</Prose>
          ) : (
            <>
              <div className="nx-home-figure">
                <MorningsFigure
                  days={sevenDays(week.period_start, data, kmOn)}
                />
              </div>
              <Caption>
                HRVと安静時心拍は、その日に走る前の朝の値です。
                {data.some(isBelowBand) &&
                  "赤は、HRVがいつもの範囲より低かった朝です。"}
              </Caption>
            </>
          )
        }
      </Loaded>
    </Section>
  );
}

/** The week's distance beside the weeks before it, drawn from the records. */
export function DistancePart({ week, comment }: PartProps) {
  const volume = useVolumeTrend("week");
  return (
    <Section title="週の距離">
      {comment != null && <Paragraphs text={comment} />}
      <Loaded label="週の距離" query={volume}>
        {(data) => {
          const weeks = weeksUpTo(data, week);
          return weeks.length === 0 ? (
            <Prose>走った記録がありません。</Prose>
          ) : (
            <WeeksFigure weeks={weeks} />
          );
        }}
      </Loaded>
    </Section>
  );
}

/**
 * The two numbers a note of text only opens with. A reading that fails leaves
 * its number out: the text under them is what the page is opened for.
 */
export function WeekLeads({ week }: { week: NarratedWeek }) {
  const mornings = useMornings(week.period_start, week.period_end).data;
  const volume = useVolumeTrend("week").data;
  const weeks = volume == null ? [] : weeksUpTo(volume, week);
  const [before, own] = [weeks.at(-2), weeks.at(-1)];
  const measured = (mornings ?? []).filter(
    (morning) =>
      morning.hrv_overnight_ms != null && morning.hrv_baseline_low != null,
  );
  const low = measured.filter(isBelowBand);
  const items: LeadItem[] = [
    ...(own != null
      ? [
          {
            label: "走った距離",
            value: own.km.toFixed(1),
            unit: "km",
            notes: before != null ? [`前の週は${before.km.toFixed(1)}km`] : [],
          },
        ]
      : []),
    ...(measured.length > 0
      ? [
          {
            label: "HRVが低かった朝",
            value: String(low.length),
            unit: "日",
            notes: low.length > 0 && low.length <= 3
              ? [low.map(({ date }) => longDate(date)).join("、")]
              : [],
          },
        ]
      : []),
  ];
  return items.length === 0 ? null : <Leads items={items} />;
}
