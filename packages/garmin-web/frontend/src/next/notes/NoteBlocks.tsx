import type { ReactNode } from "react";
import type {
  NarratedWeek,
  NoteBlock,
  NotePageContent,
  NoteRecords,
  RunRecord,
} from "../../api/trends";
import { longDate } from "../dates";
import { NextLink, Paragraphs, Prose, Section } from "../parts";
import { kmText, paceText, wholeText } from "../run/words";
import PaceFigure from "./PaceFigure";
import { DistancePart, MorningsPart } from "./WeekParts";

/** "4月5日の30km", as one would say it: whole kilometres from ten up. */
function runName(
  run: Pick<RunRecord, "activity_date" | "distance_km">,
): string {
  const day = longDate(run.activity_date);
  if (run.distance_km == null) {
    return `${day}のラン`;
  }
  const km =
    run.distance_km >= 10
      ? String(Math.round(run.distance_km))
      : kmText(run.distance_km);
  return `${day}の${km}km`;
}

function withUnit(value: string, unit: string) {
  return value === "–" ? (
    value
  ) : (
    <>
      {value}
      <small>{unit}</small>
    </>
  );
}

const COMPARED: {
  label: string;
  value: (run: RunRecord) => string;
  unit: string;
}[] = [
  {
    label: "平均ペース",
    value: (run) => paceText(run.pace_s_per_km),
    unit: "/km",
  },
  { label: "平均心拍", value: (run) => wholeText(run.heart_rate), unit: "" },
  {
    label: "距離",
    value: (run) => run.distance_km?.toFixed(1) ?? "–",
    unit: "km",
  },
  { label: "気温", value: (run) => wholeText(run.temp_c), unit: "℃" },
  { label: "風", value: (run) => run.wind_mps?.toFixed(1) ?? "–", unit: "m/s" },
  {
    label: "その週に先に走った距離",
    value: (run) => wholeText(run.week_km_before),
    unit: "km",
  },
];

/** Two runs side by side, with the conditions each was run in. */
function Comparison({ run, other }: { run: RunRecord; other: RunRecord }) {
  const runs = [
    { record: run, line: "nx-s-run" },
    { record: other, line: "nx-s-past" },
  ];
  return (
    <>
      <PaceFigure run={run} other={other} />
      <table
        aria-label="2本のランの比較"
        className="nx-table nx-compare"
      >
        <thead>
          <tr>
            <td />
            {runs.map(({ record, line }) => (
              <th key={record.activity_id} scope="col">
                {/* The run's line in the figure above. */}
                <svg width={16} height={8} aria-hidden="true">
                  <path d="M0 4H16" className={line} />
                </svg>
                <NextLink to={`/activities/${record.activity_id}`}>
                  {longDate(record.activity_date)}
                </NextLink>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {COMPARED.map(({ label, value, unit }) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              {runs.map(({ record }) => (
                <td key={record.activity_id}>
                  {withUnit(value(record), unit)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Block({
  block,
  isNext,
  records,
  week,
}: {
  block: NoteBlock;
  /** The first session to come of the note; one after it is not "next". */
  isNext: boolean;
  records: NoteRecords;
  week: NarratedWeek;
}) {
  switch (block.type) {
    case "mornings":
      return <MorningsPart week={week} comment={block.comment} />;
    case "week_distance":
      return <DistancePart week={week} comment={block.comment} />;
    case "run_compare": {
      const run = records.runs[block.activity_id];
      const other = records.runs[block.other_activity_id];
      return (
        <Section
          title={other != null ? `${runName(other)}と比べて` : "ランの比較"}
        >
          <Paragraphs text={block.comment} />
          {run != null && other != null ? (
            <Comparison run={run} other={other} />
          ) : (
            <Prose>比べたランの記録が見つかりません。</Prose>
          )}
        </Section>
      );
    }
    case "quote": {
      const said = records.quotes[block.context_id];
      return (
        <figure className="nx-quote">
          <blockquote>「{block.text}」</blockquote>
          {said != null && (
            <figcaption>
              <NextLink to={`/activities/${said.activity_id}`}>
                {runName(said)}
              </NextLink>
              のあと
            </figcaption>
          )}
        </figure>
      );
    }
    case "next_session": {
      const day = longDate(block.date);
      const session = records.sessions[block.date];
      const name = session != null ? `${day}の${session.title}` : day;
      return (
        <Section
          title={isNext ? `次は${name}` : name}
          link={<NextLink to="/plan">計画</NextLink>}
        >
          <Paragraphs text={block.comment} />
        </Section>
      );
    }
    case "text":
      return (
        <Section title={block.title}>
          <Paragraphs text={block.text} />
        </Section>
      );
  }
}

/**
 * A note the coach made of blocks (#1889): the order and the remarks are the
 * coach's, every figure, date and heading of a run comes from the records.
 */
export default function NoteBlocks({
  page,
  records,
  week,
  versions,
}: {
  page: NotePageContent;
  records: NoteRecords;
  week: NarratedWeek;
  /** The picker of saved versions, under the coach's first words. */
  versions: ReactNode;
}) {
  const nextAt = page.blocks.findIndex(({ type }) => type === "next_session");
  return (
    <>
      <h2 className="nx-headline">{page.headline}</h2>
      <Paragraphs text={page.lead} />
      {versions}
      {page.blocks.map((block, index) => (
        <Block
          // eslint-disable-next-line react-x/no-array-index-key -- the blocks of a saved version never move
          key={index}
          block={block}
          isNext={index === nextAt}
          records={records}
          week={week}
        />
      ))}
    </>
  );
}
