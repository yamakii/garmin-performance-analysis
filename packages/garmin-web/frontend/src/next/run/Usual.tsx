import type { RunNoteSignalNote, RunSignal, RunZoneShare } from "../../types";
import { Caption } from "../parts";
import { unjudgedText, usualText } from "./sentences";

const DIGITS: Record<string, number> = { ms: 0, bpm: 0, spm: 0 };
const TRACK = { left: 20, width: 70, all: 110 };

function plain(signal: RunSignal, value: number): string {
  return value.toFixed(DIGITS[signal.unit] ?? 1).replace("-", "−");
}

/** Where the reading sits on its track; the report says whether it is outside. */
function dotX(signal: RunSignal): number | null {
  const { today, normal_low: low, normal_high: high, status } = signal;
  if (today == null || low == null || high == null || high <= low) {
    return null;
  }
  const share = (today - low) / (high - low);
  // The range is served rounded, so a reading just outside can land on its
  // edge: it is moved clear of the band the report says it is not in.
  const placed =
    status !== "outside"
      ? Math.min(1, Math.max(0, share))
      : share < 0.5
        ? Math.max(-0.2, Math.min(share, -0.1))
        : Math.min(1.2, Math.max(share, 1.1));
  return TRACK.left + placed * TRACK.width;
}

function Track({ signal }: { signal: RunSignal }) {
  const x = dotX(signal);
  return (
    <svg width={TRACK.all} height={16} aria-hidden="true">
      {x != null && (
        <>
          <rect
            x={TRACK.left}
            y={1}
            width={TRACK.width}
            height={14}
            className="nx-f-usual"
          />
          <path d={`M0 8H${TRACK.all}`} className="nx-s-mean" />
          <circle
            cx={x}
            cy={8}
            r={4}
            className={
              signal.status === "outside" && signal.adverse
                ? "nx-f-out"
                : "nx-f-ink"
            }
          />
        </>
      )}
    </svg>
  );
}

/** Every metric of the run on the athlete's own usual range (#1898). */
export default function Usual({
  signals,
  zones,
  notes,
}: {
  signals: RunSignal[];
  zones: RunZoneShare[];
  notes: RunNoteSignalNote[];
}) {
  const noteOf = new Map(notes.map(({ signal, text }) => [signal, text]));
  const shares = zones.filter(({ pct }) => Math.round(pct) > 0);
  return (
    <>
      <ul className="nx-usual">
        {signals.map((signal) => {
          const { metric, today, normal_low: low, normal_high: high } = signal;
          const note = signal.adverse ? noteOf.get(metric) : undefined;
          return (
            <li key={metric}>
              <span>{signal.label_ja}</span>
              <Track signal={signal} />
              <b
                className={
                  signal.status === "outside" && signal.adverse
                    ? "nx-out"
                    : undefined
                }
              >
                {today == null ? "–" : `${plain(signal, today)}${signal.unit}`}
              </b>
              <small>
                {low != null && high != null
                  ? `${plain(signal, low)}–${plain(signal, high)}`
                  : ""}
              </small>
              {note != null && <p className="nx-usual-note">{note}</p>}
            </li>
          );
        })}
      </ul>
      <Caption>
        {usualText(signals)}
        {unjudgedText(signals)}
        {shares.length > 0 &&
          `心拍ゾーンは、${shares
            .map(({ zone, pct }) => `Z${zone}が${Math.round(pct)}%`)
            .join("、")}。`}
      </Caption>
    </>
  );
}
