import type { JSX } from "react";

/** One entry of a chart key: the mark as it is drawn, and what it stands for. */
export interface ChartKeyItem {
  mark: "dot" | "ring" | "line" | "bar" | "band";
  color: string;
  label: string;
}

const MARK_CLASS: Record<ChartKeyItem["mark"], string> = {
  dot: "h-2 w-2 rounded-[50%]",
  ring: "h-2 w-2 rounded-[50%] border-[1.5px]",
  line: "h-0.5 w-4",
  bar: "h-3 w-3",
  band: "h-3 w-4",
};

/**
 * The key above a chart that draws more than one kind of mark. It is HTML
 * rather than an ECharts legend, so it wraps on a phone instead of covering
 * the plot, and each swatch has the shape of its mark.
 */
export default function ChartKey({
  items,
}: {
  items: ChartKeyItem[];
}): JSX.Element {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={`inline-block shrink-0 ${MARK_CLASS[item.mark]}`}
            style={
              item.mark === "ring"
                ? { borderColor: item.color }
                : { backgroundColor: item.color }
            }
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
