import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { QueryLike } from "../components/QueryBoundary";
import { nextPath } from "./links";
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

/** Longest saved text shown whole, in characters: about ten lines on a phone. */
const TEXT_LIMIT = 240;

/** The coach's saved words: a long text opens with its start, the rest folds. */
export function LongText({ text }: { text: string }) {
  const [start, rest] = cutText(text, TEXT_LIMIT);
  const paragraphs = (part: string) =>
    part
      .split(/\n+/)
      .map((paragraph) => <Prose key={paragraph}>{paragraph}</Prose>);
  return (
    <>
      {paragraphs(start)}
      {rest !== "" && <Fold title="続きを読む">{paragraphs(rest)}</Fold>}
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

/** How to read the figure above it. */
export function Caption({ children }: { children: ReactNode }) {
  return <p className="nx-caption">{children}</p>;
}

/** A link that opens the /next page once there is one (see `links.ts`). */
export function NextLink({
  to,
  children,
}: {
  to: string;
  children: ReactNode;
}) {
  return (
    <Link to={nextPath(to)} className="nx-link">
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

export function Waiting() {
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
