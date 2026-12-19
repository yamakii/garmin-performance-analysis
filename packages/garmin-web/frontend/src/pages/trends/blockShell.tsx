import type { JSX, ReactNode } from "react";

/**
 * What every `/performance` block is made of (#1771): one sentence saying what
 * the chart shows, the chart, and a note on how to read it. The title and the
 * anchor belong to the `SectionBlock` around it.
 */

/** The sentence above a chart. */
export function BlockLead({ children }: { children: ReactNode }): JSX.Element {
  return (
    <p className="text-[15px] leading-[1.7] text-ink-soft">{children}</p>
  );
}

/** How to read the chart, under it. */
export function BlockNote({ children }: { children: ReactNode }): JSX.Element {
  return (
    <p className="text-[13px] leading-[1.6] text-ink-muted">{children}</p>
  );
}

/** Why a block has no chart, in the block's own words. */
export function BlockEmpty({ message }: { message: string }): JSX.Element {
  return (
    <p className="text-[15px] leading-[1.7] text-ink-muted">{message}</p>
  );
}

/** Height of a single trend chart that stands on its own. */
export const CHART_HEIGHT = 180;
