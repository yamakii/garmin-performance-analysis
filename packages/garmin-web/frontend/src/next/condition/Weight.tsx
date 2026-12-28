import {
  kgReadings,
  type KgReading,
} from "../../pages/trends/bodyCompositionSeries";
import type { BodyCompositionTrend, WeightGoal } from "../../types";
import {
  addDays,
  daysBetween,
  fullDate,
  longDate,
  shortDate,
  weekdayName,
} from "../dates";
import Figure from "../figure/Figure";
import { BaseLine } from "../figure/marks";
import { linear, round, textWidth } from "../figure/scale";
import { Caption, Prose } from "../parts";
import {
  deltaKg,
  hasMoved,
  weightChange,
  type MassChange,
  type WeightChange,
} from "./weightChange";

const PLOT = { top: 10, height: 100 };
/** With a goal the axis reaches down to it, so the plot grows instead of the dots shrinking. */
const GOAL_PLOT = { perKg: 20, max: 200 };
/** Smallest span of the axis in kg, so a day's water does not look like a trend. */
const MIN_SPAN = 4;

/** "体脂肪は1.0kg少なく、除脂肪は1.0kg多くなっています。体重はほぼ同じです。" */
function changeText(changes: MassChange[]): string {
  const moved = changes.filter(hasMoved).map((change) => {
    const kg = deltaKg(change);
    return `${change.label}は${Math.abs(kg).toFixed(1)}kg${kg < 0 ? "少なく" : "多く"}`;
  });
  const same = changes.filter((change) => !hasMoved(change));
  return [
    moved.length > 0 && `${moved.join("、")}なっています。`,
    same.length > 0 &&
      `${same.map(({ label }) => label).join("・")}はほぼ同じです。`,
  ]
    .filter(Boolean)
    .join("");
}

/** "目標は58.0kg（2026年9月1日まで）で、直近の2週間の平均からあと3.0kgです。" */
function goalText(goal: WeightGoal, change: WeightChange | null): string {
  const until =
    goal.target_date == null ? "" : `（${fullDate(goal.target_date)}まで）`;
  const target = `目標は${goal.target_weight_kg.toFixed(1)}kg${until}`;
  if (change == null) {
    return `${target}です。`;
  }
  const left =
    Math.round((change.weight.after - goal.target_weight_kg) * 10) / 10;
  if (left === 0) {
    return `${target}で、直近の2週間の平均と同じです。`;
  }
  return left > 0
    ? `${target}で、直近の2週間の平均からあと${left.toFixed(1)}kgです。`
    : `${target}で、直近の2週間の平均はそれより${(-left).toFixed(1)}kg軽いです。`;
}

/** The first of each month on the axis, and the first day itself. */
function monthTicks(from: string, to: string): { day: number; label: string }[] {
  const ticks = [{ day: 0, label: `${Number(from.slice(5, 7))}月` }];
  for (let day = 1; day <= daysBetween(from, to); day++) {
    const iso = addDays(from, day);
    if (iso.endsWith("-01")) {
      ticks.push({ day, label: `${Number(iso.slice(5, 7))}月` });
    }
  }
  return ticks;
}

/** Room at the left for the kg labels, and for half a dot at the right. */
function dayX(day: number, span: number, width: number): number {
  return 26 + (day / span) * (width - 30);
}

function Kg({ value }: { value: number }) {
  return <strong className="nx-readout-value">{value.toFixed(1)}kg</strong>;
}

function WeightFigure({
  readings,
  change,
  goal,
}: {
  readings: KgReading[];
  change: WeightChange | null;
  goal: WeightGoal | null;
}) {
  // The two weeks each mean stands on, so the sentence can be seen in the dots.
  const means =
    change == null
      ? []
      : [
          { from: change.from, to: change.fromEnd, kg: change.weight.before },
          { from: change.toStart, to: change.to, kg: change.weight.after },
        ];
  const from = readings[0].date;
  const last = readings.length - 1;
  const span = Math.max(1, daysBetween(from, readings[last].date));
  const xOf = (index: number, width: number) =>
    dayX(daysBetween(from, readings[index].date), span, width);
  const all = readings.map(({ kg }) => kg);
  const middle = (Math.min(...all) + Math.max(...all)) / 2;
  // Half a kilogram past the goal keeps its line clear of the edges.
  const reach =
    goal == null
      ? []
      : [goal.target_weight_kg - 0.5, goal.target_weight_kg + 0.5];
  const low = Math.floor(Math.min(...all, middle - MIN_SPAN / 2, ...reach));
  const high = Math.ceil(Math.max(...all, middle + MIN_SPAN / 2, ...reach));
  const height =
    goal == null
      ? PLOT.height
      : Math.min(
          GOAL_PLOT.max,
          Math.max(PLOT.height, (high - low) * GOAL_PLOT.perKg),
        );
  const y = linear([low, high], PLOT.top, height);
  const base = PLOT.top + height;
  const step = high - low <= 6 ? 1 : high - low <= 14 ? 2 : 5;
  const rules = Array.from({ length: high - low }, (_, i) => low + i + 1).filter(
    (kg) => kg % step === 0,
  );
  return (
    <Figure
      label="体重の推移"
      height={base + 24}
      count={readings.length}
      xOf={xOf}
      nameOf={(index) =>
        `${longDate(readings[index].date)} ${weekdayName(readings[index].date)}曜`
      }
      describe={(index) => `${readings[index].kg.toFixed(1)}kg`}
      detail={(index) => <Kg value={readings[index].kg} />}
      hint={
        <>
          {longDate(readings[last].date)} <Kg value={readings[last].kg} />
          {change != null && (
            <>
              {"　直近の2週間の平均 "}
              <Kg value={change.weight.after} />
            </>
          )}
        </>
      }
    >
      {({ width, picked }) => {
        const at = picked ?? last;
        const px = (day: number) => dayX(day, span, width);
        return (
          <>
            {rules.map((kg) => (
              <g key={kg}>
                <path d={`M0 ${round(y(kg))}H${width}`} className="nx-s-rule" />
                <text x={0} y={round(y(kg) - 4)} className="nx-t-tick">
                  {kg}
                </text>
              </g>
            ))}
            {goal != null && (
              <>
                <path
                  d={`M0 ${round(y(goal.target_weight_kg))}H${width}`}
                  className="nx-s-goal"
                />
                <text
                  x={width}
                  y={round(y(goal.target_weight_kg) - 5)}
                  textAnchor="end"
                  className="nx-t-goal"
                >
                  {`目標 ${goal.target_weight_kg.toFixed(1)}`}
                </text>
              </>
            )}
            {means.map((mean) => (
              <path
                key={mean.from}
                d={`M${round(px(daysBetween(from, mean.from)))} ${round(y(mean.kg))}H${round(px(daysBetween(from, mean.to)))}`}
                className="nx-s-line"
              />
            ))}
            {readings.map(({ date, kg }, index) => (
              <circle
                key={date}
                cx={round(xOf(index, width))}
                cy={round(y(kg))}
                r={index === at ? 4 : 2.4}
                className={index === at ? "nx-f-ink" : "nx-f-dot"}
              />
            ))}
            <BaseLine y={base} width={width} />
            {low % step === 0 && (
              <text x={0} y={base - 4} className="nx-t-tick">
                {low}
              </text>
            )}
            {monthTicks(from, readings[last].date).map(
              ({ day, label }, index, ticks) => {
                const next = ticks[index + 1];
                const fits =
                  px(day) + textWidth(label, 12) + 6 <
                  (next == null ? width + 6 : px(next.day));
                return (
                  fits && (
                    <text
                      key={day}
                      x={round(index === 0 ? px(day) - 4 : px(day))}
                      y={base + 18}
                      className="nx-t-label"
                    >
                      {label}
                    </text>
                  )
                );
              },
            )}
          </>
        );
      }}
    </Figure>
  );
}

/** 体重: twelve weeks of weigh-ins, and what the change was made of. */
export default function Weight({
  data,
  goal = null,
}: {
  data: BodyCompositionTrend;
  goal?: WeightGoal | null;
}) {
  const weight = kgReadings(data.series, "weight_kg");
  if (weight.length === 0) {
    return <Prose>体重の記録がまだありません。</Prose>;
  }
  const kg = weight.map((reading) => reading.kg);
  const change = weightChange(data.series);
  return (
    <>
      <Prose>
        {change == null
          ? "測定がまだ少ないので、増えたか減ったかは比べられません。測り始めから4週間たち、はじめと終わりの2週間に3回ずつ測ると比べられます。"
          : `はじめの2週間と直近の2週間の平均を比べると、${changeText([change.weight, ...change.parts])}`}
        {change?.leanLoss &&
          "除脂肪の減りが大きめです。減量のペースを緩めてください。"}
      </Prose>
      {goal != null && <Prose>{goalText(goal, change)}</Prose>}
      <WeightFigure readings={weight} change={change} goal={goal} />
      {change != null && (
        <table className="nx-table">
          <thead>
            <tr>
              <th scope="col">2週間の平均</th>
              <th scope="col">
                {shortDate(change.from)}〜{shortDate(change.fromEnd)}
              </th>
              <th scope="col">
                {shortDate(change.toStart)}〜{shortDate(change.to)}
              </th>
            </tr>
          </thead>
          <tbody>
            {[change.weight, ...change.parts].map(
              ({ label, before, after }) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td>{before.toFixed(1)}kg</td>
                  <td>{after.toFixed(1)}kg</td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      )}
      <Caption>
        {change != null && "短い黒の線は2週間の平均です。"}
        体重は測るたびに上下します。この間は{Math.min(...kg).toFixed(1)}から
        {Math.max(...kg).toFixed(1)}kgの間で動きました。
      </Caption>
    </>
  );
}
