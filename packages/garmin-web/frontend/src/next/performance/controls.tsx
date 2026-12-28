import { useId, useState, type ReactNode } from "react";
import type { Period } from "../../pages/trends/performanceSeries";

const PERIODS: { value: Period; label: string }[] = [
  { value: "half", label: "半年" },
  { value: "year", label: "1年" },
  { value: "all", label: "全期間" },
];

/** The one switch that moves every figure of the page. */
export function Periods({
  value,
  onChange,
}: {
  value: Period;
  onChange: (period: Period) => void;
}) {
  return (
    <div role="group" aria-label="期間" className="nx-periods">
      {PERIODS.map((period) => (
        <button
          key={period.value}
          type="button"
          className="nx-button"
          aria-pressed={period.value === value}
          onClick={() => onChange(period.value)}
        >
          {period.label}
        </button>
      ))}
    </div>
  );
}

/** A line that opens in place; what is inside is only fetched then. */
export function Detail({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="nx-detail">
      <h3>
        <button
          type="button"
          className="nx-button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          {title}
          <span aria-hidden="true">{open ? "閉じる" : "開く"}</span>
        </button>
      </h3>
      <div id={id} hidden={!open}>
        {open && children}
      </div>
    </div>
  );
}
