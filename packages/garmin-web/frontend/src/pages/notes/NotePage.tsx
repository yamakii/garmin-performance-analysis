import { Link } from "react-router-dom";
import type {
  NarratedWeek,
  NoteBlock,
  NotePageContent,
  NoteRecords,
  RunRecord,
} from "../../api/trends";
import SectionBlock from "../../components/SectionBlock";
import {
  CURRENT_BAR_COLOR,
  READING_DOT_COLOR,
} from "../../components/chartTheme";
import {
  formatBpm,
  formatDistanceKm,
  formatPace,
  MISSING,
} from "../../utils/format";
import { shortDate } from "../../utils/planLabels";
import PaceCompareChart from "./PaceCompareChart";
import { Prose } from "./Prose";
import { MorningsSection, WeekDistanceSection } from "./WeekFigures";

/** "12/27 の30km", as one would say it: whole kilometres from ten up. */
function runName(run: Pick<RunRecord, "activity_date" | "distance_km">): string {
  const day = shortDate(run.activity_date);
  if (run.distance_km == null) {
    return `${day} のラン`;
  }
  const km = Number(run.distance_km.toFixed(run.distance_km >= 10 ? 0 : 1));
  return `${day} の${km}km`;
}

function rounded(value: number | null, unit: string): string {
  return value == null ? MISSING : `${Math.round(value)}${unit}`;
}

const COMPARED: [label: string, value: (run: RunRecord) => string][] = [
  ["距離", (run) => formatDistanceKm(run.distance_km, 1)],
  ["平均ペース", (run) => formatPace(run.pace_s_per_km)],
  ["平均心拍", (run) => formatBpm(run.heart_rate)],
  ["気温", (run) => rounded(run.temp_c, "°C")],
  [
    "風",
    ({ wind_mps }) => (wind_mps == null ? MISSING : `${wind_mps.toFixed(1)} m/s`),
  ],
  ["その週に先に走った距離", (run) => rounded(run.week_km_before, " km")],
];

function RunComparison({ run, other }: { run: RunRecord; other: RunRecord }) {
  return (
    <div className="flex max-w-[720px] flex-col gap-4">
      <PaceCompareChart run={run} other={other} />
      <table aria-label="2本のランの比較" className="w-full text-[15px]">
        <thead>
          <tr className="border-b border-hairline font-mono text-[13px]">
            <td />
            {(
              [
                [run, CURRENT_BAR_COLOR],
                [other, READING_DOT_COLOR],
              ] as const
            ).map(([{ activity_id, activity_date }, color]) => (
              <th
                key={activity_id}
                scope="col"
                className="py-2 pl-3 text-right font-normal"
              >
                {/* The run's line in the chart above. */}
                <span
                  aria-hidden="true"
                  className="mr-2 inline-block h-0.5 w-4 align-middle"
                  style={{ backgroundColor: color }}
                />
                <Link to={`/activities/${activity_id}`}>
                  {shortDate(activity_date)}
                </Link>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {COMPARED.map(([label, value]) => (
            <tr key={label} className="border-b border-hairline">
              <th
                scope="row"
                className="py-2 text-left text-[13px] font-normal text-ink-muted"
              >
                {label}
              </th>
              <td className="py-2 pl-3 text-right font-mono whitespace-nowrap text-ink">
                {value(run)}
              </td>
              <td className="py-2 pl-3 text-right font-mono whitespace-nowrap text-ink-soft">
                {value(other)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Block({
  block,
  records,
  week,
}: {
  block: NoteBlock;
  records: NoteRecords;
  week: NarratedWeek;
}) {
  switch (block.type) {
    case "mornings":
      return <MorningsSection week={week} comment={block.comment} />;
    case "week_distance":
      return <WeekDistanceSection week={week} comment={block.comment} />;
    case "run_compare": {
      const run = records.runs[block.activity_id];
      const other = records.runs[block.other_activity_id];
      return (
        <SectionBlock
          title={other != null ? `${runName(other)}と比べて` : "ランの比較"}
          stacked
        >
          <Prose className="mb-4">{block.comment}</Prose>
          {run != null && other != null ? (
            <RunComparison run={run} other={other} />
          ) : (
            <p className="text-sm text-ink-muted">比べたランの記録がありません</p>
          )}
        </SectionBlock>
      );
    }
    case "quote": {
      const said = records.quotes[block.context_id];
      return (
        <figure className="max-w-[720px] border-t border-b border-t-ink border-b-hairline py-4">
          <blockquote className="text-[17px] leading-[1.7] text-ink">
            「{block.text}」
          </blockquote>
          {said != null && (
            <figcaption className="mt-2 text-[13px] text-ink-muted">
              {runName(said)}のあと
            </figcaption>
          )}
        </figure>
      );
    }
    case "next_session": {
      const day = shortDate(block.date);
      const session = records.sessions[block.date];
      return (
        // The one block about what comes next, so it stands out from the rest.
        <div className="max-w-[720px] bg-accent-tint p-4">
          <SectionBlock
            title={
              session != null ? `次は ${day} の${session.title}` : `次は ${day}`
            }
            stacked
          >
            <Prose>{block.comment}</Prose>
          </SectionBlock>
        </div>
      );
    }
    case "text":
      return (
        <SectionBlock title={block.title} stacked>
          <Prose>{block.text}</Prose>
        </SectionBlock>
      );
  }
}

/**
 * A note the coach made of blocks (#1889): the order and the remarks are the
 * coach's, every figure, date and heading of a run comes from the records.
 */
export default function NotePage({
  page,
  records,
  week,
}: {
  page: NotePageContent;
  records: NoteRecords;
  week: NarratedWeek;
}) {
  return (
    <>
      <div className="flex max-w-[720px] flex-col gap-3">
        <h1 className="text-[28px] leading-[1.35] font-bold text-balance text-ink">
          {page.headline}
        </h1>
        <Prose>{page.lead}</Prose>
      </div>
      {page.blocks.map((block, index) => (
        // The blocks of a saved version never move.
        // eslint-disable-next-line react-x/no-array-index-key
        <Block key={index} block={block} records={records} week={week} />
      ))}
    </>
  );
}
