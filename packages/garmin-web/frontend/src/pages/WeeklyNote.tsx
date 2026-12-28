import { useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { useNarratedWeeks, useTrendNarrationVersions } from "../api/hooks";
import type { NarratedWeek } from "../api/trends";
import EmptyState from "../components/EmptyState";
import { PageError, PageLoading } from "../components/PageState";
import QueryBoundary from "../components/QueryBoundary";
import SectionBlock from "../components/SectionBlock";
import SectionHeading from "../components/SectionHeading";
import VersionSelect from "../components/VersionSelect";
import { shortDay } from "../components/timeAxis";
import { usePageTitle } from "../hooks/usePageTitle";
import NotePage from "./notes/NotePage";
import { Prose } from "./notes/Prose";
import { MorningsSection, WeekDistanceSection } from "./notes/WeekFigures";

/** "12/21〜12/27" */
function weekLabel(week: NarratedWeek): string {
  return `${shortDay(week.period_start)}〜${shortDay(week.period_end)}`;
}

/**
 * The weeks either side and a picker for any other. Only weeks that have a note
 * are offered, so a week that was never written is stepped over.
 */
function WeekNav({ weeks, index }: { weeks: NarratedWeek[]; index: number }) {
  const navigate = useNavigate();
  // Newest first: the week before is the next entry.
  const previous = weeks[index + 1];
  const next = weeks[index - 1];
  const years = [...new Set(weeks.map((week) => week.period_start.slice(0, 4)))];
  const linkClass = "flex min-h-11 shrink-0 items-center";
  return (
    <nav
      aria-label="週の移動"
      className="flex max-w-[720px] items-center justify-between gap-3 border-y border-hairline font-mono text-[13px]"
    >
      {previous != null ? (
        <Link to={`/weekly-notes/${previous.period_start}`} className={linkClass}>
          ← 前の週
        </Link>
      ) : (
        <span className={`${linkClass} text-ink-muted`}>最初の週</span>
      )}
      <select
        aria-label="週を選ぶ"
        value={weeks[index].period_start}
        onChange={(e) => void navigate(`/weekly-notes/${e.target.value}`)}
        // 16px: iOS zooms the page into a smaller field.
        className="min-h-9 rounded-sm border border-hairline bg-paper px-2 font-mono text-base text-ink focus-visible:border-ink focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none"
      >
        {years.map((year) => (
          <optgroup key={year} label={`${year}年`}>
            {weeks
              .filter((week) => week.period_start.startsWith(year))
              .map((week) => (
                <option key={week.period_start} value={week.period_start}>
                  {weekLabel(week)}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
      {next != null ? (
        <Link to={`/weekly-notes/${next.period_start}`} className={linkClass}>
          次の週 →
        </Link>
      ) : (
        <span className={`${linkClass} text-ink-muted`}>最新の週</span>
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
    <SectionBlock title={title} stacked>
      <ul className="max-w-[720px] wrap-anywhere list-disc space-y-2 pl-5 text-[15px] leading-[1.8] text-ink-soft">
        {items.map((item) => (
          <li key={String(item)}>{String(item)}</li>
        ))}
      </ul>
    </SectionBlock>
  );
}

function Note({ weeks, index }: { weeks: NarratedWeek[]; index: number }) {
  const week = weeks[index];
  const [selectedIndex, setSelectedIndex] = useState(0);
  const versionsQuery = useTrendNarrationVersions("week", week.period_start);
  const version = versionsQuery.data?.[selectedIndex];
  const note = version?.analysis_data;
  const page = note?.page;
  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-4">
        <Link to="/performance" className="self-start font-mono text-[13px]">
          ← 走力へ
        </Link>
        {/* A page of blocks brings its own headline. */}
        {page != null ? (
          <p className="font-mono text-[13px] text-ink-muted">
            {weekLabel(week)} の解説
          </p>
        ) : (
          <SectionHeading title={`${weekLabel(week)} の解説`} />
        )}
        <WeekNav weeks={weeks} index={index} />
        <VersionSelect
          id="weekly-note-version-select"
          options={(versionsQuery.data ?? []).map((version, i) => ({
            key: `${i}`,
            stamp: version.created_at,
          }))}
          selectedIndex={selectedIndex}
          onSelect={setSelectedIndex}
        />
      </div>
      {page != null && version?.page_records != null ? (
        <NotePage page={page} records={version.page_records} week={week} />
      ) : (
        <>
          {/* The text is what the page is opened for, so the figures follow it. */}
          <SectionBlock title="コーチの解説" stacked>
            <QueryBoundary label="解説" query={versionsQuery}>
              {(versions) => (
                <Prose>
                  {String(
                    versions[selectedIndex].analysis_data.narrative ??
                      "この版に解説の文章はありません",
                  )}
                </Prose>
              )}
            </QueryBoundary>
          </SectionBlock>
          <MorningsSection week={week} />
          <WeekDistanceSection week={week} />
          <NoteList title="分かったこと" items={note?.key_learnings} />
          <NoteList title="次に向けて" items={note?.recommendations} />
        </>
      )}
    </div>
  );
}

/**
 * The coach's note on one finished week, and the way to every earlier one
 * (#1888). `/performance` used to unfold the latest note only.
 */
export default function WeeklyNote() {
  const { weekStart } = useParams<{ weekStart: string }>();
  const weeksQuery = useNarratedWeeks();
  const weeks = weeksQuery.data ?? [];
  const index = weeks.findIndex((week) => week.period_start === weekStart);
  usePageTitle(index >= 0 ? `${weekLabel(weeks[index])} の解説` : "週の解説");

  if (weeksQuery.isPending) {
    return <PageLoading />;
  }
  if (weeksQuery.error) {
    return (
      <PageError
        error={weeksQuery.error}
        onRetry={() => void weeksQuery.refetch()}
      />
    );
  }
  if (weekStart == null && weeks.length > 0) {
    return <Navigate to={`/weekly-notes/${weeks[0].period_start}`} replace />;
  }
  if (index < 0) {
    return (
      <div className="flex flex-col gap-4">
        <SectionHeading title="週の解説" />
        <EmptyState
          message={
            weekStart == null
              ? "週の解説はまだありません"
              : "この週の解説はありません"
          }
          hint={
            weeks.length > 0 && <Link to="/weekly-notes">最新の週の解説へ</Link>
          }
        />
      </div>
    );
  }
  // Keyed by the week, so a version picked in one does not follow to the next.
  return <Note key={weekStart} weeks={weeks} index={index} />;
}
