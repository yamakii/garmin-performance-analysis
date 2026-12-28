import { longDate, shortDate, weekdayName } from "../dates";
import Figure from "../figure/Figure";
import { round, textWidth } from "../figure/scale";
import { wholeKm } from "../km";
import { NextLink } from "../parts";
import Phrases from "./Phrases";
import type { DayLook, MonthDay, MonthWeek } from "./monthDays";

const HEAD = 24;
/** Room over a week's tallest bar for its number and its name. */
const OVER = 36;
const UNDER = 20;
const TALLEST = 58;
const TOTAL_WIDTH = 34;
/** A column this wide has room to name every run, not only the main ones. */
const WIDE = 80;

const BARS: Record<DayLook, string> = {
  race: "nx-f-ink",
  key: "nx-f-run",
  easy: "nx-f-run-soft",
  changed: "nx-bar-changed",
  missed: "nx-bar-missed",
  "race-ahead": "nx-bar-race",
  ahead: "nx-bar-ahead",
  none: "",
};

function isNamed({ look }: MonthDay): boolean {
  return look === "race" || look === "key" || look === "race-ahead";
}

/** The word over a bar, kept clear of a neighbour that has one too. */
function nameOver(days: MonthDay[], index: number, column: number): string {
  const day = days[index];
  if (day.name === "") {
    return "";
  }
  const wide = column >= WIDE;
  if (!wide && !isNamed(day) && day.name !== "変更") {
    return "";
  }
  const crowded = [index - 1, index + 1].some(
    (at) => days[at] != null && (isNamed(days[at]) || days[at].name === "変更"),
  );
  return textWidth(day.name, 11) > column * (wide || crowded ? 1 : 1.7)
    ? "ポイント"
    : day.name;
}

function Parts({ day }: { day: MonthDay }) {
  return (
    <>
      {day.parts.map(({ text, notes, activityId }, index) => (
        // Two sessions of a day can read the same; their place tells them apart.
        // eslint-disable-next-line react-x/no-array-index-key
        <span key={index}>
          {index > 0 && "。"}
          {activityId != null ? (
            <NextLink to={`/activities/${activityId}`}>{text}</NextLink>
          ) : (
            text
          )}
          {notes.length > 0 && "、"}
          <Phrases parts={notes} />
        </span>
      ))}
    </>
  );
}

/**
 * The month, a row per week on one scale: what was run each day, what is still
 * to come and what was dropped. A press reads the day and links to its run.
 */
export default function MonthFigure({
  weeks,
  label,
  todayIso,
}: {
  weeks: MonthWeek[];
  label: string;
  todayIso: string;
}) {
  const days = weeks.flatMap((week) => week.days);
  const most = Math.max(20, ...days.map((day) => day.km));
  const tall = (km: number) => (km / most) * TALLEST;
  // Each row is as high as its longest run needs.
  const bases: number[] = [];
  weeks.forEach((week, row) => {
    const top = row === 0 ? HEAD : bases[row - 1] + UNDER;
    bases.push(top + OVER + Math.max(...week.days.map((day) => tall(day.km))));
  });
  const columnOf = (width: number) => (width - TOTAL_WIDTH) / 7;
  const xOf = (index: number, width: number) =>
    ((index % 7) + 0.5) * columnOf(width);
  const today = days.findIndex((day) => day.date === todayIso);
  const text = (index: number) =>
    days[index].parts
      .map(({ text: what, notes }) => [what, ...notes].join("、"))
      .join("。");
  return (
    <Figure
      label={label}
      height={(bases.at(-1) ?? 0) + UNDER}
      count={days.length}
      latest={today >= 0 ? today : days.length - 1}
      xOf={xOf}
      rows={{ yOf: (index) => bases[Math.floor(index / 7)] - 20, across: 7 }}
      pressHolds
      nameOf={(index) =>
        `${longDate(days[index].date)} ${weekdayName(days[index].date)}曜`
      }
      describe={text}
      detail={(index) => <Parts day={days[index]} />}
      hint="押すとその日の予定と実績が出ます"
    >
      {({ width, picked }) => {
        const column = columnOf(width);
        const bar = Math.min(column * 0.56, 34);
        return (
          <>
            {weeks[0].days.map((day, index) => (
              <text
                key={day.date}
                x={round(xOf(index, width))}
                y={12}
                textAnchor="middle"
                className="nx-t-label"
              >
                {weekdayName(day.date)}
              </text>
            ))}
            <text x={width} y={12} textAnchor="end" className="nx-t-label">
              週
            </text>
            {weeks.map((week, row) => {
              const base = bases[row];
              return (
                <g key={week.week.week_start}>
                  {week.days.map((day, index) => {
                    const at = row * 7 + index;
                    const x = round(xOf(at, width));
                    // Without a distance to draw, the day still shows its box.
                    const height =
                      day.look !== "none" && day.km === 0 ? 5 : tall(day.km);
                    const name = nameOver(week.days, index, column);
                    const over = base - height - (day.km > 0 ? 20 : 6);
                    return (
                      <g key={day.date}>
                        {height > 0 && (
                          <rect
                            x={round(x - bar / 2)}
                            y={round(base - height)}
                            width={round(bar)}
                            height={round(height)}
                            className={BARS[day.look]}
                          />
                        )}
                        {day.km > 0 && (
                          <text
                            x={x}
                            y={round(base - height - 5)}
                            textAnchor="middle"
                            className="nx-t-number"
                          >
                            {day.km < 1 ? day.km.toFixed(1) : wholeKm(day.km)}
                          </text>
                        )}
                        {name !== "" && (
                          <text
                            x={x}
                            y={round(over)}
                            textAnchor="middle"
                            className={
                              day.look === "key"
                                ? "nx-t-tick nx-t-run"
                                : "nx-t-tick"
                            }
                          >
                            {name}
                          </text>
                        )}
                        <text
                          x={x}
                          y={round(base + 14)}
                          textAnchor="middle"
                          className={
                            at === picked
                              ? "nx-t-today nx-t-run"
                              : day.date === todayIso
                                ? "nx-t-today"
                                : "nx-t-tick"
                          }
                        >
                          {day.date.endsWith("-01") || at === 0
                            ? shortDate(day.date)
                            : Number(day.date.slice(8))}
                        </text>
                      </g>
                    );
                  })}
                  <path
                    d={`M0 ${round(base)}H${round(width - TOTAL_WIDTH)}`}
                    className="nx-s-base"
                  />
                  {week.km > 0 && (
                    <text
                      x={width}
                      y={round(base)}
                      textAnchor="end"
                      className="nx-t-title"
                    >
                      {wholeKm(week.km)}
                    </text>
                  )}
                  {picked != null && Math.floor(picked / 7) === row && (
                    <path
                      d={`M${round(xOf(picked, width) - bar / 2)} ${round(base + 1.5)}h${round(bar)}`}
                      className="nx-s-race"
                    />
                  )}
                </g>
              );
            })}
          </>
        );
      }}
    </Figure>
  );
}
