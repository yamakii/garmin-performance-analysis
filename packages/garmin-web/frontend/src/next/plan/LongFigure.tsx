import { longDate, shortDate } from "../dates";
import Figure from "../figure/Figure";
import { BaseLine } from "../figure/marks";
import { linear, round, textWidth } from "../figure/scale";
import { runLabel } from "../../utils/runKind";
import { wholeKm } from "../km";
import Phrases from "./Phrases";
import type { LongWeek } from "./longWeeks";

const PLOT = { top: 56, height: 170 };
const BASE = PLOT.top + PLOT.height;
/** Narrowest slot, in px, that has room for two digits above and below it. */
const ROOMY = 21;

function whole(km: number): string {
  return String(wholeKm(km));
}

function weekParts(week: LongWeek): string[] {
  const { longest } = week;
  const plan =
    week.plannedText === ""
      ? []
      : [
          `予定${week.raceAhead && week.ahead ? "のレース" : ""}${week.plannedText}`,
          ...(week.ahead && week.fastKm > 0
            ? [`うち${week.fastKm}kmは本番ペース`]
            : []),
          ...(week.ahead && week.hrCap != null ? [`心拍${week.hrCap}まで`] : []),
        ];
  const ran =
    longest?.total_distance_km == null
      ? []
      : week.ahead
        ? [`ここまで${week.totalKm.toFixed(1)}km`]
        : [
            `${shortDate(longest.activity_date)}の${week.changed ? "中身を変えたラン" : (longest.race_name ?? runLabel(longest))} ${longest.total_distance_km.toFixed(1)}km`,
          ];
  const total =
    !week.ahead && week.totalKm > 0
      ? [`週の合計${week.totalKm.toFixed(1)}km`]
      : [];
  const parts = [...(week.ahead ? [...plan, ...ran] : [...ran, ...plan]), ...total];
  return [
    ...(parts.length > 0
      ? parts
      : [week.ahead ? "ロングの予定はまだありません" : "ランなし"]),
    ...(week.phase != null ? [`${week.phase}期`] : []),
  ];
}

/**
 * Baseline of the number of a finished long run: under the top of its bar, or
 * under the planned line where that would strike it out; over a bar too low to
 * hold it.
 */
function insideY(week: LongWeek, y: (km: number) => number): number {
  const top = y(week.longest?.total_distance_km ?? 0);
  if (BASE - top < 18) {
    return top - 5;
  }
  const line = week.plannedKm == null ? top : y(week.plannedKm);
  const struck = line > top && line < top + 18 && BASE - line >= 18;
  return (struck ? line : top) + 14;
}

/** For a block too short for its name. */
const SHORT_PHASE: Record<string, string> = {
  テーパー: "調整",
  リカバリー: "回復",
};

function phaseFor(phase: string, room: number): string {
  return (
    [phase, SHORT_PHASE[phase] ?? ""].find(
      (name) => textWidth(name, 12) <= room,
    ) ?? ""
  );
}

/** Neighbouring weeks of one block, for the line above them. */
function phases(weeks: LongWeek[]) {
  const spans: { phase: string; from: number; to: number }[] = [];
  weeks.forEach(({ phase }, index) => {
    const last = spans.at(-1);
    if (phase == null) {
      return;
    }
    if (last != null && last.phase === phase && last.to === index) {
      last.to = index + 1;
    } else {
      spans.push({ phase, from: index, to: index + 1 });
    }
  });
  return spans;
}

/**
 * One bar a week up to the race: the week in grey with its longest run in
 * front, and outlined what is still to come. A line across a bar is what had
 * been planned, so plan and result are read off the same place.
 */
export default function LongFigure({ weeks }: { weeks: LongWeek[] }) {
  const now = weeks.findIndex((week) => week.isNow);
  const tallest = Math.max(
    1,
    ...weeks.map((week) => Math.max(week.totalKm, week.plannedKm ?? 0)),
  );
  const xOf = (index: number, width: number) =>
    ((index + 0.5) * width) / weeks.length;
  return (
    <Figure
      label="週ごとのロング"
      height={BASE + 22}
      count={weeks.length}
      latest={now}
      xOf={xOf}
      nameOf={(index) => `${longDate(weeks[index].start)}の週`}
      describe={(index) => weekParts(weeks[index]).join("、")}
      detail={(index) => <Phrases parts={weekParts(weeks[index])} />}
      hint="1本が1週。押すとその週の予定と実績が出ます"
    >
      {({ width, picked }) => {
        const slot = width / weeks.length;
        const bar = Math.min(slot * 0.84, 34);
        const y = linear([0, tallest], PLOT.top, PLOT.height);
        const roomy = slot >= ROOMY;
        return (
          <>
            {phases(weeks).map(({ phase, from, to }) => (
              <g key={from}>
                <path
                  d={`M${round(from * slot + 2)} 20H${round(to * slot - 2)}`}
                  className="nx-s-base"
                />
                <text x={round(from * slot + 2)} y={14} className="nx-t-label">
                  {phaseFor(phase, (to - from) * slot - 3)}
                </text>
              </g>
            ))}
            {weeks.map((week, index) => {
              const x = xOf(index, width);
              const left = round(x - bar / 2);
              const km = week.ahead
                ? week.plannedKm
                : (week.longest?.total_distance_km ?? null);
              const top = km == null ? BASE : y(km);
              const race = week.ahead
                ? week.raceAhead
                : week.longest?.race_name != null;
              const box = (from: number, to: number) => ({
                x: left,
                y: round(from),
                width: round(bar),
                height: round(to - from),
              });
              const shows = !week.ahead && km != null;
              return (
                <g key={week.start}>
                  {shows && (
                    <>
                      <rect
                        {...box(y(week.totalKm), BASE)}
                        className="nx-f-usual"
                      />
                      {roomy && (
                        <text
                          x={round(x)}
                          y={round(y(week.totalKm) - 5)}
                          textAnchor="middle"
                          className="nx-t-label"
                        >
                          {whole(week.totalKm)}
                        </text>
                      )}
                    </>
                  )}
                  {km != null && (
                    <rect
                      {...box(top, BASE)}
                      className={
                        week.ahead
                          ? race
                            ? "nx-bar-race"
                            : "nx-bar-ahead"
                          : race
                            ? "nx-f-ink"
                            : week.changed
                              ? "nx-bar-changed"
                              : "nx-f-run"
                      }
                    />
                  )}
                  {week.ahead && km != null && week.fastKm > 0 && (
                    <>
                      <rect
                        {...box(top, y(km - week.fastKm))}
                        className="nx-bar-main"
                      />
                      {roomy && y(km - week.fastKm) - top >= 14 && (
                        <text
                          x={round(x)}
                          y={round((top + y(km - week.fastKm)) / 2 + 4)}
                          textAnchor="middle"
                          className="nx-t-number nx-t-inside"
                        >
                          {whole(week.fastKm)}
                        </text>
                      )}
                    </>
                  )}
                  {shows && week.plannedKm != null && (
                    <path
                      d={`M${round(x - bar / 2 - 1)} ${round(y(week.plannedKm))}h${round(bar + 2)}`}
                      className="nx-s-planned"
                    />
                  )}
                  {km != null &&
                    (week.ahead ? (
                      <text
                        x={round(x)}
                        y={round(top - 6)}
                        textAnchor="middle"
                        className={`nx-t-number ${race ? "" : "nx-t-run"}`}
                      >
                        {whole(km)}
                      </text>
                    ) : (
                      <text
                        x={round(x)}
                        y={round(insideY(week, y))}
                        textAnchor="middle"
                        className={`nx-t-number ${
                          BASE - top < 18 || week.changed ? "" : "nx-t-inside"
                        }`}
                      >
                        {whole(km)}
                      </text>
                    ))}
                  {(roomy || (index - now) % 3 === 0 || index === picked) && (
                    <text
                      x={round(x)}
                      y={BASE + 16}
                      textAnchor="middle"
                      className={
                        index === picked
                          ? "nx-t-today nx-t-run nx-halo"
                          : week.isNow
                            ? "nx-t-today"
                            : "nx-t-tick"
                      }
                    >
                      {index === 0 ||
                      !roomy ||
                      index === picked ||
                      weeks[index - 1].start.slice(5, 7) !==
                        week.start.slice(5, 7)
                        ? shortDate(week.start)
                        : Number(week.start.slice(8, 10))}
                    </text>
                  )}
                </g>
              );
            })}
            {picked != null && (
              <path
                d={`M${round(xOf(picked, width) - bar / 2)} ${BASE + 2}h${round(bar)}`}
                className="nx-s-race"
              />
            )}
            <BaseLine y={BASE} width={width} />
          </>
        );
      }}
    </Figure>
  );
}
