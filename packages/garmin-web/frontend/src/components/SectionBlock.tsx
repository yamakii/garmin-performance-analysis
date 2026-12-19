import type { JSX, ReactNode } from "react";

/**
 * A titled section of a brief (Morning Brief, #1117): the title (and its
 * caption) sit in a 160px label column at the left, the content fills the
 * rest. Below `md` the label stacks above the content.
 *
 * `scroll-mt-[60px]` keeps an in-page anchor clear of the sticky section nav,
 * so a jump lands on the heading rather than under it.
 */
export default function SectionBlock({
  id,
  title,
  note,
  noteMono = false,
  headingExtra,
  stacked = false,
  children,
}: {
  id?: string;
  title: string;
  /** Caption under the title: a window, a date range, a count. */
  note?: ReactNode;
  /** Set for mono captions (numbers, dates); prose notes stay sans. */
  noteMono?: boolean;
  /** Rendered inside the heading, e.g. a ★ rating. */
  headingExtra?: ReactNode;
  /**
   * Title and caption on one line above full-width content, at every width.
   * For a page whose sections are charts and tables: the label column would
   * take 190px from each of them (#1766).
   */
  stacked?: boolean;
  children: ReactNode;
}): JSX.Element {
  if (stacked) {
    return (
      <section
        id={id}
        className="flex min-w-0 scroll-mt-[60px] flex-col gap-3"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 className="text-lg font-bold text-ink">
            {title}
            {headingExtra}
          </h2>
          {note != null && (
            <p
              className={`text-[13px] text-ink-muted ${noteMono ? "font-mono" : ""}`}
            >
              {note}
            </p>
          )}
        </div>
        <div className="min-w-0">{children}</div>
      </section>
    );
  }
  return (
    <section
      id={id}
      className="grid scroll-mt-[60px] grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-4 md:grid-cols-[160px_minmax(0,1fr)]"
    >
      <div>
        <h2 className="text-lg font-bold text-ink">
          {title}
          {headingExtra}
        </h2>
        {note != null && (
          <p
            className={
              noteMono
                ? "mt-2 font-mono text-xs text-ink-muted"
                : "mt-2 text-[13px] leading-[1.6] text-ink-muted"
            }
          >
            {note}
          </p>
        )}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
