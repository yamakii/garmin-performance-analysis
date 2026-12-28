import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { QueryLike } from "../components/QueryBoundary";
import { nextPath } from "./links";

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
export function Leads({ items }: { items: LeadItem[] }) {
  return (
    <dl className="nx-leads">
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

/** How to read the figure above it. */
export function Caption({ children }: { children: ReactNode }) {
  return <p className="nx-caption">{children}</p>;
}

/** A link that opens the /next page once there is one (see `links.ts`). */
export function NextLink({ to, children }: { to: string; children: ReactNode }) {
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
