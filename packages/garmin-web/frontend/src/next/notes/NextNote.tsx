import { useState, type ReactNode } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { useNarratedWeeks, useTrendNarrationVersions } from "../../api/hooks";
import type { NarratedWeek, TrendNarration } from "../../api/trends";
import { usePageTitle } from "../../hooks/usePageTitle";
import { toIsoDate } from "../../utils/format";
import { nextPath } from "../links";
import {
  DateHeading,
  Loaded,
  NextLink,
  Paragraphs,
  Prose,
  Section,
  Versions,
} from "../parts";
import { weekName } from "../review/week";
import NoteBlocks from "./NoteBlocks";
import { DistancePart, MorningsPart, WeekLeads } from "./WeekParts";

const notePath = (start: string) => `/weekly-notes/${start}`;

/**
 * The weeks either side and a picker for any other. Only weeks that have a note
 * are offered, so a week that was never written is stepped over.
 */
function WeekNav({
  weeks,
  index,
  todayIso,
}: {
  weeks: NarratedWeek[];
  index: number;
  todayIso: string;
}) {
  const navigate = useNavigate();
  // Newest first: the week before is the next entry.
  const previous = weeks[index + 1];
  const next = weeks[index - 1];
  return (
    <nav aria-label="週の移動" className="nx-steps">
      {previous != null && (
        <NextLink to={notePath(previous.period_start)}>前の週</NextLink>
      )}
      {next != null && (
        <NextLink to={notePath(next.period_start)}>次の週</NextLink>
      )}
      {weeks.length > 1 && (
        <select
          aria-label="ほかの週を選ぶ"
          className="nx-select"
          value=""
          onChange={(event) =>
            void navigate(nextPath(notePath(event.target.value)))
          }
        >
          <option value="" disabled>
            ほかの週
          </option>
          {weeks.map(({ period_start: start }, at) => (
            <option key={start} value={start} disabled={at === index}>
              {weekName(start, todayIso)}
            </option>
          ))}
        </select>
      )}
    </nav>
  );
}

/** A titled list of the note, or nothing when it has no such items. */
function NoteList({ title, items }: { title: string; items: unknown }) {
  if (!Array.isArray(items) || items.length === 0) {
    return null;
  }
  return (
    <Section title={title}>
      <ol className="nx-rules">
        {items.map((item) => (
          <li key={String(item)}>{String(item)}</li>
        ))}
      </ol>
    </Section>
  );
}

/** A note saved as text only: the week in numbers, then the text whole. */
function TextNote({
  version,
  week,
  versions,
}: {
  version: TrendNarration;
  week: NarratedWeek;
  versions: ReactNode;
}) {
  const { narrative, key_learnings, recommendations } = version.analysis_data;
  return (
    <>
      <WeekLeads week={week} />
      <Section title="コーチの解説">
        <Paragraphs
          text={String(narrative ?? "この版に解説の文章はありません。")}
        />
        {versions}
      </Section>
      <NoteList title="分かったこと" items={key_learnings} />
      <NoteList title="次に向けて" items={recommendations} />
      <MorningsPart week={week} />
      <DistancePart week={week} />
    </>
  );
}

function Note({ week }: { week: NarratedWeek }) {
  const [picked, setPicked] = useState(0);
  const query = useTrendNarrationVersions("week", week.period_start);
  return (
    <>
      <Loaded label="解説" query={query}>
        {(versions) => {
          const version = versions.at(picked) ?? versions.at(0);
          if (version == null) {
            return <Prose>この週の解説はありません。</Prose>;
          }
          const { page } = version.analysis_data;
          const picker = (
            <Versions
              stamps={versions.map(({ created_at }) => created_at)}
              picked={picked}
              onPick={setPicked}
            />
          );
          return page != null && version.page_records != null ? (
            <NoteBlocks
              page={page}
              records={version.page_records}
              week={week}
              versions={picker}
            />
          ) : (
            <TextNote version={version} week={week} versions={picker} />
          );
        }}
      </Loaded>
      <Section title="この週をほかの画面で見る">
        <ul className="nx-steps">
          <li>
            <NextLink to={`/weekly-reviews/${week.period_start}`}>
              予定と走った結果
            </NextLink>
          </li>
          <li>
            <NextLink to="/performance">走力</NextLink>
          </li>
        </ul>
      </Section>
    </>
  );
}

/** 週の解説: what the coach wrote about one finished week (#1929). */
export default function NextNote({
  todayIso = toIsoDate(new Date()),
}: {
  /** Injectable clock for tests. */
  todayIso?: string;
}) {
  const { weekStart } = useParams<{ weekStart: string }>();
  const query = useNarratedWeeks();
  const index = (query.data ?? []).findIndex(
    (week) => week.period_start === weekStart,
  );
  usePageTitle(
    index >= 0
      ? `${weekName(weekStart as string, todayIso)}の解説`
      : "週の解説",
  );
  return (
    <Loaded label="週の解説" query={query}>
      {(weeks) => {
        if (weekStart == null && weeks.length > 0) {
          return (
            <Navigate to={nextPath(notePath(weeks[0].period_start))} replace />
          );
        }
        if (index < 0) {
          return (
            <>
              <DateHeading>週の解説</DateHeading>
              <Prose>
                {weekStart == null
                  ? "週の解説はまだありません。"
                  : "この週の解説はありません。"}
                {weeks.length > 0 && (
                  <NextLink to="/weekly-notes">最新の週の解説</NextLink>
                )}
              </Prose>
            </>
          );
        }
        const week = weeks[index];
        return (
          <>
            <div className="nx-topline nx-topline-wrap">
              <DateHeading>
                {weekName(week.period_start, todayIso)}の解説
              </DateHeading>
              <WeekNav weeks={weeks} index={index} todayIso={todayIso} />
            </div>
            {/* Keyed, so a version picked in one week does not follow. */}
            <Note key={week.period_start} week={week} />
          </>
        );
      }}
    </Loaded>
  );
}
