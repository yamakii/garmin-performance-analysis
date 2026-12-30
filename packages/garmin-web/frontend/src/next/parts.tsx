import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { QueryLike } from "../components/QueryBoundary";
import { formatDateTime } from "../utils/format";
import { useWaiting } from "./arrival";
import { cutText } from "./text";

/** Parts two halves of one line, where a comma would join them. */
export const WIDE_SPACE = "\u3000";

/** The page's heading: the day (or the run, the race) it is about. */
export function DateHeading({ children }: { children: ReactNode }) {
  return <h1 className="nx-date">{children}</h1>;
}

export interface LeadItem {
  label: string;
  /** null reads as "–". */
  value: string | null;
  unit?: string;
  /** Outside the usual range on the bad side. */
  out?: boolean;
  /** Short lines under the number: how long, and what is usual. */
  notes?: string[];
}

/** The numbers a page opens with, large enough to be read before any text. */
export function Leads({
  items,
  small = false,
}: {
  items: LeadItem[];
  /** For numbers inside a section, which must not outweigh the page's own. */
  small?: boolean;
}) {
  return (
    <dl className={small ? "nx-leads nx-leads-small" : "nx-leads"}>
      {items.map(({ label, value, unit, out, notes = [] }) => (
        <div key={label} className="nx-lead">
          <dt>{label}</dt>
          <dd className={out ? "nx-out" : undefined}>
            {value ?? "–"}
            {unit != null && value != null && <small>{unit}</small>}
          </dd>
          {notes.map((note) => (
            <dd key={note} className="nx-lead-note">
              {note}
            </dd>
          ))}
        </div>
      ))}
    </dl>
  );
}

export function Prose({ children }: { children: ReactNode }) {
  return <p className="nx-prose">{children}</p>;
}

/** One line under the large numbers: what they come to. */
export function Statement({ children }: { children: ReactNode }) {
  return <p className="nx-statement">{children}</p>;
}

/** A row that opens in place; `note` hints at what is inside while closed. */
export function Fold({
  title,
  note,
  onOpen,
  children,
}: {
  title: string;
  note?: string;
  /** For content that should not load before it is wanted. */
  onOpen?: () => void;
  children: ReactNode;
}) {
  return (
    <details
      className="nx-fold"
      onToggle={(event) => {
        if (event.currentTarget.open) {
          onOpen?.();
        }
      }}
    >
      <summary>
        <span className="nx-fold-title">{title}</span>
        {note != null && <span className="nx-fold-note">{note}</span>}
      </summary>
      {children}
    </details>
  );
}

/** Saved words, whole, with the paragraphs they were written in. */
export function Paragraphs({ text }: { text: string }) {
  return (
    <div className="nx-paragraphs">
      {text.split(/\n+/).map((paragraph) => (
        <Prose key={paragraph}>{paragraph}</Prose>
      ))}
    </div>
  );
}

/** Longest saved text shown whole, in characters: about ten lines on a phone. */
const TEXT_LIMIT = 240;

/** The coach's saved words: a long text opens with its start, the rest folds. */
export function LongText({ text }: { text: string }) {
  const [start, rest] = cutText(text, TEXT_LIMIT);
  return (
    <>
      <Paragraphs text={start} />
      {rest !== "" && (
        <Fold title="続きを読む">
          <Paragraphs text={rest} />
        </Fold>
      )}
    </>
  );
}

/** A row of words, one of them chosen: a period, a kind. */
export function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  /** `note` follows the word, small: how many there are. */
  options: { value: T; label: string; note?: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="nx-periods">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="nx-button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
          {option.note != null && <small>{option.note}</small>}
        </button>
      ))}
    </div>
  );
}

/** Which saved version is on screen; nothing to pick with only one. */
export function Versions({
  stamps,
  picked,
  onPick,
}: {
  /** When each was written, newest first. */
  stamps: (string | null)[];
  picked: number;
  onPick: (index: number) => void;
}) {
  if (stamps.length < 2) {
    return null;
  }
  return (
    <label className="nx-muted nx-versions">
      {picked === 0 ? "書いた日時 " : "前に書いたもの "}
      <select
        className="nx-select"
        value={picked}
        onChange={(event) => onPick(Number(event.target.value))}
      >
        {stamps.map((stamp, index) => (
          // eslint-disable-next-line react-x/no-array-index-key -- a version is its place in the list
          <option key={index} value={index}>
            {formatDateTime(stamp)}
            {index === 0 ? "（最新）" : ""}
          </option>
        ))}
      </select>
    </label>
  );
}

/** How to read the figure above it. */
export function Caption({ children }: { children: ReactNode }) {
  return <p className="nx-caption">{children}</p>;
}

/** A link in the ink-blue of the look. */
export function NextLink({
  to,
  children,
}: {
  to: string;
  children: ReactNode;
}) {
  return (
    <Link to={to} className="nx-link">
      {children}
    </Link>
  );
}

export function Section({
  id,
  title,
  link,
  children,
}: {
  id?: string;
  title: string;
  /** Sits at the right end of the heading. */
  link?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} className="nx-section">
      <div className="nx-section-head">
        <h2>{title}</h2>
        {link}
      </div>
      {children}
    </section>
  );
}

/** The place of a part that has not come; see `useArrival` for what is below. */
export function Waiting() {
  useWaiting();
  return (
    <p role="status" className="nx-wait">
      読み込んでいます
    </p>
  );
}

export function Failed({
  label,
  onRetry,
}: {
  label: string;
  onRetry: () => void;
}) {
  return (
    <p role="alert" className="nx-wait">
      {label}を読み込めませんでした。{" "}
      <button type="button" className="nx-button" onClick={onRetry}>
        もう一度読み込む
      </button>
    </p>
  );
}

/** One reading's three states, so a failed one leaves the rest of the page. */
export function Loaded<T>({
  label,
  query,
  children,
}: {
  label: string;
  query: QueryLike<T>;
  children: (data: T) => ReactNode;
}) {
  if (query.error != null) {
    return <Failed label={label} onRetry={() => void query.refetch()} />;
  }
  return query.data === undefined ? <Waiting /> : <>{children(query.data)}</>;
}
