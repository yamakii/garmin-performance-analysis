import type { JSX } from "react";

const ITEMS: [label: string, swatch: string][] = [
  ["ロング", "border-accent bg-accent-tint"],
  ["ポイント練", "border-quality bg-quality-tint"],
  ["レース", "border-ink bg-ink"],
  ["その他", "border-ink-muted"],
];

/** What the colours of the calendar mean. */
export default function SessionLegend(): JSX.Element {
  return (
    <ul
      aria-label="色の意味"
      className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-ink-muted"
    >
      {ITEMS.map(([label, swatch]) => (
        <li key={label} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={`size-3 border ${swatch}`} />
          {label}
        </li>
      ))}
    </ul>
  );
}
