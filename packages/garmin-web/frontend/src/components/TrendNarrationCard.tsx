import { useState } from "react";
import { useTrendNarration, useTrendNarrationVersions } from "../api/hooks";
import type { Granularity } from "../api/trends";
import Disclosure from "./Disclosure";
import { shortDay } from "./timeAxis";
import VersionSelect from "./VersionSelect";

/**
 * The coach's longitudinal write-up, folded away (#791, restyled in #1121).
 *
 * `/performance` opens with the verdict and the numbers behind it; the whole
 * write-up, and the picker for past versions of it, lives behind this
 * disclosure. Its trigger names the period, because the text says 今週 about a
 * week that trails the charts (#1758). The free-form
 * `analysis_data` payload is rendered as it comes: string values become
 * paragraphs, string arrays become bullet lists. Renders nothing until a
 * narration exists (a 404 / empty table simply hides it).
 */

interface TrendNarrationCardProps {
  granularity: Granularity;
}

function NarrativeBody({ data }: { data: Record<string, unknown> }) {
  const entries = Object.entries(data);
  return (
    <div className="flex flex-col gap-3 text-[15px] leading-[1.7] text-ink-soft">
      {entries.map(([key, value]) => {
        if (typeof value === "string") {
          return (
            <p key={key} className="whitespace-pre-line">
              {value}
            </p>
          );
        }
        if (
          Array.isArray(value) &&
          value.every((item) => typeof item === "string")
        ) {
          return (
            <ul key={key} className="list-disc space-y-1 pl-5 text-ink-muted">
              {(value as string[]).map((item, i) => (
                // eslint-disable-next-line react-x/no-array-index-key
                <li key={i}>{item}</li>
              ))}
            </ul>
          );
        }
        return null;
      })}
    </div>
  );
}

export default function TrendNarrationCard({
  granularity,
}: TrendNarrationCardProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const narrationQuery = useTrendNarration(granularity);
  const periodStart = narrationQuery.data?.period_start;
  const versionsQuery = useTrendNarrationVersions(granularity, periodStart);

  const versions = versionsQuery.data ?? [];
  const hasVersions = versions.length > 0;
  const selected = hasVersions
    ? versions[Math.min(selectedIndex, versions.length - 1)]
    : narrationQuery.data;

  // Still fetching: render nothing. Holding the space made sense when this
  // card carried the write-up's opening paragraph, but the lead moved to the
  // page (`Performance.tsx` reads it from the narration itself), so all that
  // is left here is a disclosure — and a "——" skeleton for it was landing
  // between the verdict line and the vitals row, in the middle of the two
  // things the page is read for (#1193).
  if (narrationQuery.isPending) {
    return null;
  }

  // No narration saved yet (404 / empty) — hide it entirely.
  if (selected == null) {
    return null;
  }

  return (
    <section aria-label="トレンド解説">
      <Disclosure title={`${shortDay(selected.period_start)}〜${shortDay(selected.period_end)} のコーチ解説`}>
        <div className="flex flex-col gap-4">
          {versions.length > 1 && (
            <VersionSelect
              id="trend-narration-version-select"
              options={versions.map((v, i) => ({
                key: v.created_at ?? String(i),
                stamp: v.created_at,
              }))}
              selectedIndex={selectedIndex}
              onSelect={setSelectedIndex}
            />
          )}
          <NarrativeBody data={selected.analysis_data} />
        </div>
      </Disclosure>
    </section>
  );
}
