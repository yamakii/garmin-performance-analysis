import type { RunRecord } from "../../api/trends";
import { longDate } from "../dates";
import Figure from "../figure/Figure";
import { brokenPath, linear, round } from "../figure/scale";
import { paceText } from "../run/words";

const PLOT = { top: 34, height: 130 };
const BASE = PLOT.top + PLOT.height;
/** Room at the right for the paces of the rules. */
const GUTTER = 34;

interface Lap {
  from: number;
  to: number;
  pace: number;
}

function lapsOf(run: RunRecord): Lap[] {
  return run.laps.map(({ end_km, pace_s_per_km }, index) => ({
    from: run.laps[index - 1]?.end_km ?? 0,
    to: end_km,
    pace: pace_s_per_km,
  }));
}

const middle = (lap: Lap) => (lap.from + lap.to) / 2;

/** Whole or half minutes inside the plot, however far apart the laps are. */
function paceRules(fast: number, slow: number): number[] {
  const step = slow - fast > 150 ? 60 : slow - fast > 40 ? 30 : 10;
  const first = Math.ceil(fast / step) * step;
  return Array.from(
    { length: Math.max(0, Math.floor((slow - first) / step) + 1) },
    (_, index) => first + index * step,
  );
}

function kmStep(length: number): number {
  return length > 20 ? 10 : length > 8 ? 5 : 1;
}

/** Lap paces of two runs, each over the distance it was run at. */
export default function PaceFigure({
  run,
  other,
}: {
  run: RunRecord;
  other: RunRecord;
}) {
  const laps = lapsOf(run);
  const otherLaps = lapsOf(other);
  // One lap is a point, not a course; the table below still compares them.
  if (laps.length < 2 || otherLaps.length < 2) {
    return null;
  }
  const longer =
    laps[laps.length - 1].to >= otherLaps[otherLaps.length - 1].to
      ? laps
      : otherLaps;
  const length = longer[longer.length - 1].to;
  const paces = [...laps, ...otherLaps].map((lap) => lap.pace);
  const [fast, slow] = [Math.min(...paces), Math.max(...paces)];
  // Faster is higher, so the scale runs over the negated pace.
  const scale = linear([-slow - 4, -fast + 4], PLOT.top, PLOT.height);
  const y = (pace: number) => scale(-pace);
  const paceAt = (of: Lap[], km: number) =>
    of.find((lap) => lap.from <= km && km < lap.to)?.pace ?? null;
  const at = (index: number) => middle(longer[index]);
  const names = [longDate(run.activity_date), longDate(other.activity_date)];
  const values = (index: number) =>
    [laps, otherLaps].map(
      (of, side) => `${names[side]} ${paceText(paceAt(of, at(index)))}`,
    );
  return (
    <div className="nx-home-figure">
      <Figure
        label="2本のランの1kmごとのペース"
        height={BASE + 22}
        count={longer.length}
        xOf={(index, width) => (at(index) / length) * (width - GUTTER)}
        nameOf={(index) => `${Math.round(longer[index].to * 10) / 10}kmまで`}
        describe={(index) => values(index).join("、")}
        detail={(index) =>
          values(index).map((value) => (
            <span key={value} className="nx-readout-part">
              {value}
            </span>
          ))
        }
        hint={`青が${names[0]}。押すとその距離の値が出ます`}
        backLabel="全体に戻す"
      >
        {({ width, picked }) => {
          const right = width - GUTTER;
          const x = (km: number) => (km / length) * right;
          const points = (of: Lap[]) =>
            of.map((lap) => ({ x: x(middle(lap)), y: y(lap.pace) }));
          const lines = [points(otherLaps), points(laps)];
          const rules = paceRules(fast, slow).map((pace) => ({
            y: y(pace),
            label: paceText(pace),
          }));
          const step = kmStep(length);
          const ticks = Array.from(
            { length: Math.floor(length / step) },
            (_, index) => (index + 1) * step,
          );
          return (
            <>
              <text x={0} y={12} className="nx-t-title">
                1kmごとのペース
              </text>
              <text x={width} y={12} textAnchor="end" className="nx-t-tick">
                上ほど速い
              </text>
              {rules.map(({ y: at, label }) => (
                <path
                  key={label}
                  d={`M0 ${round(at)}H${right}`}
                  className="nx-s-rule"
                />
              ))}
              {picked != null && (
                <path
                  d={`M${round(x(at(picked)))} ${PLOT.top}V${BASE}`}
                  className="nx-s-pick"
                />
              )}
              <path d={brokenPath(lines[0])} className="nx-s-past" />
              <path d={brokenPath(lines[1])} className="nx-s-run" />
              {/* Beside the plot: two uneven lines leave no free place in it. */}
              {rules.map(({ y: at, label }) => (
                <text
                  key={label}
                  x={width}
                  y={round(at + 4)}
                  textAnchor="end"
                  className="nx-t-tick"
                >
                  {label}
                </text>
              ))}
              <path d={`M0 ${BASE}H${right}`} className="nx-s-base" />
              {ticks.map((km) => (
                <text
                  key={km}
                  x={round(x(km))}
                  y={BASE + 17}
                  textAnchor="middle"
                  className="nx-t-tick"
                >
                  {km}km
                </text>
              ))}
            </>
          );
        }}
      </Figure>
    </div>
  );
}
