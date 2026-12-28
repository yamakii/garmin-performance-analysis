import {
  kgReadings,
  type KgReading,
} from "../../pages/trends/bodyCompositionSeries";
import type { BodyCompositionTrend } from "../../types";
import { addDays, daysBetween, longDate, weekdayName } from "../dates";
import Figure from "../figure/Figure";
import { BaseLine } from "../figure/marks";
import { linear, round, textWidth } from "../figure/scale";
import { Caption, Prose } from "../parts";

const PLOT = { top: 10, height: 100 };
/** Smallest span of the axis in kg, so a day's water does not look like a trend. */
const MIN_SPAN = 4;

/** "体重は同じ、体脂肪は0.6kg少なく、除脂肪は0.6kg多くなっています。" */
function changeText(changes: { label: string; readings: KgReading[] }[]): string {
  const words = changes.map(({ label, readings }) => {
    const kg = readings[readings.length - 1].kg - readings[0].kg;
    const size = Math.abs(kg).toFixed(1);
    return `${label}は${size === "0.0" ? "同じ" : `${size}kg${kg < 0 ? "少なく" : "多く"}`}`;
  });
  const text = words.join("、");
  return `${text}${text.endsWith("同じ") ? "です" : "なっています"}。`;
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

function WeightFigure({ readings }: { readings: KgReading[] }) {
  const from = readings[0].date;
  const last = readings.length - 1;
  const span = Math.max(1, daysBetween(from, readings[last].date));
  const xOf = (index: number, width: number) =>
    dayX(daysBetween(from, readings[index].date), span, width);
  const all = readings.map(({ kg }) => kg);
  const middle = (Math.min(...all) + Math.max(...all)) / 2;
  const low = Math.floor(Math.min(...all, middle - MIN_SPAN / 2));
  const high = Math.ceil(Math.max(...all, middle + MIN_SPAN / 2));
  const y = linear([low, high], PLOT.top, PLOT.height);
  const base = PLOT.top + PLOT.height;
  const rules = Array.from({ length: high - low }, (_, i) => low + i + 1).filter(
    (kg) => high - low <= 6 || kg % 2 === 0,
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
            <text x={0} y={base - 4} className="nx-t-tick">
              {low}
            </text>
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
export default function Weight({ data }: { data: BodyCompositionTrend }) {
  const weight = kgReadings(data.series, "weight_kg");
  const parts = [
    { label: "体脂肪", readings: kgReadings(data.series, "fat_mass") },
    { label: "除脂肪", readings: kgReadings(data.series, "lean_mass") },
  ].filter(({ readings }) => readings.length > 1);
  if (weight.length === 0) {
    return <Prose>体重の記録がまだありません。</Prose>;
  }
  const kg = weight.map((reading) => reading.kg);
  const from = weight[0].date;
  const to = weight[weight.length - 1].date;
  // The sentence names two days, so it only takes what was measured on both.
  const changes = [{ label: "体重", readings: weight }, ...parts].filter(
    ({ readings }) =>
      readings.length > 1 &&
      readings[0].date === from &&
      readings[readings.length - 1].date === to,
  );
  return (
    <>
      {changes.length > 0 && (
        <Prose>
          {longDate(from)}と{longDate(to)}
          を比べると、{changeText(changes)}
          {data.change.muscle_loss_warning &&
            "除脂肪の減りが大きめです。減量のペースを緩めてください。"}
        </Prose>
      )}
      <WeightFigure readings={weight} />
      {parts.length > 0 && (
        <table className="nx-table">
          <tbody>
            {parts.map(({ label, readings }) => {
              const first = readings[0];
              const last = readings[readings.length - 1];
              return (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td>
                    {longDate(first.date)} {first.kg.toFixed(1)}kg
                  </td>
                  <td>
                    {last.date !== to && `${longDate(last.date)} `}
                    {last.kg.toFixed(1)}kg
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <Caption>
        体重は測るたびに上下します。この間は{Math.min(...kg).toFixed(1)}から
        {Math.max(...kg).toFixed(1)}kgの間で動きました。
      </Caption>
    </>
  );
}
