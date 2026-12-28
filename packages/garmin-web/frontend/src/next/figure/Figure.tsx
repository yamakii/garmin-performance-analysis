import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

/** Width drawn until the real one is measured: a phone's column. */
const FALLBACK_WIDTH = 350;

export interface FigureFrame {
  width: number;
  /** The position being read; null while the figure shows its latest state. */
  picked: number | null;
}

interface FigureProps {
  /** What the figure shows, for a screen reader. */
  label: string;
  /** A figure whose labels wrap needs more room on a phone. */
  height: number | ((width: number) => number);
  /** How many positions can be read (days, runs, weigh-ins). */
  count: number;
  /** The position shown while none is picked; the last one if left out. */
  latest?: number;
  /** Centre of a position, in px from the left. */
  xOf: (index: number, width: number) => number;
  /**
   * For positions laid out in rows, like the days of a month: how far down a
   * position is, and how many make a row. Up and down then move by a row.
   */
  rows?: { yOf: (index: number, width: number) => number; across: number };
  /** "4月5日 木曜" */
  nameOf: (index: number) => string;
  /** All values of a position, read out by a screen reader. */
  describe: (index: number) => string;
  /** Shown beside the name of the picked position, above the figure. */
  detail?: (index: number) => ReactNode;
  /**
   * A mouse press holds its position until the next one, so that a link in
   * `detail` can be reached; without it the position goes when the mouse does.
   */
  pressHolds?: boolean;
  /** Text above the figure while nothing is picked. */
  hint: ReactNode;
  /** The button that lets go of the picked position. */
  backLabel?: string;
  children: (frame: FigureFrame) => ReactNode;
}

/**
 * An SVG as wide as its column that can be read position by position.
 *
 * Pressing or sliding picks the nearest position and the figure shows that
 * position's values in place of the latest ones, so nothing pops up over the
 * drawing. The arrow keys do the same.
 */
export default function Figure({
  label,
  height,
  count,
  latest = count - 1,
  xOf,
  rows,
  nameOf,
  describe,
  detail,
  pressHolds = false,
  hint,
  backLabel = "最新に戻す",
  children,
}: FigureProps) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(FALLBACK_WIDTH);
  const [picked, setPicked] = useState<number | null>(null);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    const element = box.current;
    if (element == null || typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) {
        setWidth(entry.contentRect.width);
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // A refetch can return fewer positions than the one that was picked.
  const current = picked != null && picked < count ? picked : null;

  const pickAt = (event: PointerEvent<HTMLDivElement>) => {
    const frame = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - frame.left;
    const y = event.clientY - frame.top;
    const distance = (index: number) =>
      Math.hypot(
        xOf(index, width) - x,
        rows == null ? 0 : rows.yOf(index, width) - y,
      );
    let nearest = 0;
    for (let i = 1; i < count; i++) {
      if (distance(i) < distance(nearest)) {
        nearest = i;
      }
    }
    setPicked(nearest);
  };

  const at = current ?? latest;
  const moveTo = (index: number) => {
    // A figure still waiting for its records has nothing to pick.
    if (count > 0) {
      setPicked(Math.min(count - 1, Math.max(0, index)));
    }
  };
  const clear = () => {
    setHeld(false);
    setPicked(null);
  };
  const step = (by: number) => moveTo(at + by);

  const onKeyDown = (event: KeyboardEvent) => {
    const target = {
      ArrowLeft: at - 1,
      ArrowDown: rows == null ? at - 1 : at + rows.across,
      ArrowRight: at + 1,
      ArrowUp: rows == null ? at + 1 : at - rows.across,
      Home: 0,
      End: count - 1,
    }[event.key];
    if (event.key === "Escape") {
      clear();
    } else if (target != null) {
      event.preventDefault();
      moveTo(target);
    }
  };

  const tall = typeof height === "number" ? height : height(width);
  return (
    <div>
      <div
        className={
          current == null ? "nx-readout" : "nx-readout nx-readout-picked"
        }
      >
        {current == null ? (
          <span>{hint}</span>
        ) : (
          <>
            <span>
              <strong>{nameOf(current)}</strong>
              {detail != null && <> {detail(current)}</>}
            </span>
            <span className="nx-steps">
              <button
                type="button"
                className="nx-button"
                aria-label="1つ前"
                onClick={() => step(-1)}
              >
                前
              </button>
              <button
                type="button"
                className="nx-button"
                aria-label="1つ次"
                onClick={() => step(1)}
              >
                次
              </button>
              <button
                type="button"
                className="nx-button"
                onClick={clear}
              >
                {backLabel}
              </button>
            </span>
          </>
        )}
      </div>
      <div
        ref={box}
        className="nx-figure"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, count - 1)}
        aria-valuenow={at}
        aria-valuetext={count > 0 ? `${nameOf(at)} ${describe(at)}` : undefined}
        onPointerDown={(event) => {
          setHeld(pressHolds);
          pickAt(event);
        }}
        onPointerMove={(event) => {
          // A mouse reads by hovering; a finger has to be down.
          if (
            (event.pointerType === "mouse" && !held) ||
            event.buttons > 0
          ) {
            pickAt(event);
          }
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse" && !held) {
            setPicked(null);
          }
        }}
        onKeyDown={onKeyDown}
      >
        <svg height={tall} viewBox={`0 0 ${width} ${tall}`} aria-hidden="true">
          {children({ width, picked: current })}
        </svg>
      </div>
    </div>
  );
}
