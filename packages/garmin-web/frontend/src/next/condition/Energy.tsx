import {
  calibrationText,
  missingDaysText,
  reasonLabel,
} from "../../pages/trends/energyBalanceLabels";
import type { EnergyBalance, EnergyBalanceDay } from "../../types";
import { longDate, weekdayName } from "../dates";
import Figure from "../figure/Figure";
import { BaseLine, UsualBand } from "../figure/marks";
import { linear, round } from "../figure/scale";
import { Caption, Prose } from "../parts";

const PLOT = { top: 22, height: 78 };
const LABELS_Y = PLOT.top + PLOT.height + 40;

function kcal(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

/** "+1,200" / "−80", with a real minus sign as wide as the plus. */
function signed(value: number): string {
  const rounded = Math.round(value);
  if (rounded === 0) {
    return "0";
  }
  return `${rounded > 0 ? "+" : "−"}${kcal(Math.abs(rounded))}`;
}

function dayText(day: EnergyBalanceDay): string {
  if (day.balance_kcal == null || !day.used) {
    return reasonLabel(
      day.intake_status === "settled" || day.intake_status === "provisional"
        ? day.expenditure_status
        : day.intake_status,
    );
  }
  return `食べた ${kcal(day.intake_kcal ?? 0)}、使った ${kcal(day.expenditure_kcal ?? 0)}`;
}

function EnergyFigure({
  days,
  band,
}: {
  days: EnergyBalanceDay[];
  band: [number, number] | null;
}) {
  const shown = days.map((day) => (day.used ? day.balance_kcal : null));
  const all = [
    0,
    ...(band ?? []),
    ...shown.filter((value): value is number => value != null),
  ];
  const y = linear([Math.min(...all), Math.max(...all)], PLOT.top, PLOT.height);
  const xOf = (index: number, width: number) =>
    ((index + 0.5) * width) / days.length;
  return (
    <Figure
      label="食べた量と使った量の差"
      height={LABELS_Y + 6}
      count={days.length}
      xOf={xOf}
      nameOf={(index) =>
        `${longDate(days[index].date)} ${weekdayName(days[index].date)}曜`
      }
      describe={(index) =>
        shown[index] == null
          ? dayText(days[index])
          : `差 ${signed(shown[index])}、${dayText(days[index])}`
      }
      detail={(index) => dayText(days[index])}
      hint="1日ごとの差 kcal"
    >
      {({ width, picked }) => {
        const barWidth = Math.min(34, (width / days.length) * 0.44);
        return (
          <>
            <UsualBand width={width} scale={y} band={band} />
            {days.map((day, index) => {
              const x = xOf(index, width);
              const value = shown[index];
              const name = (
                <text
                  x={round(x)}
                  y={LABELS_Y}
                  textAnchor="middle"
                  className={index === picked ? "nx-t-number" : "nx-t-label"}
                >
                  {Number(day.date.slice(8, 10))} {weekdayName(day.date)}
                </text>
              );
              if (value == null) {
                const cy = y(0);
                return (
                  <g key={day.date}>
                    <path
                      d={`M${round(x - 4)} ${round(cy - 4)}l8 8m0 -8l-8 8`}
                      className="nx-s-cross"
                    />
                    {name}
                  </g>
                );
              }
              const top = Math.min(y(value), y(0));
              return (
                <g key={day.date}>
                  <rect
                    x={round(x - barWidth / 2)}
                    y={round(top)}
                    width={round(barWidth)}
                    height={round(Math.max(1.5, Math.abs(y(value) - y(0))))}
                    className="nx-f-run"
                  />
                  <text
                    x={round(x)}
                    y={round(value >= 0 ? y(value) - 6 : y(value) + 16)}
                    textAnchor="middle"
                    className="nx-t-number nx-halo"
                  >
                    {signed(value)}
                  </text>
                  {name}
                </g>
              );
            })}
            <BaseLine y={round(y(0))} width={width} />
          </>
        );
      }}
    </Figure>
  );
}

/** What the block asks the body weight to do, for the words of the target. */
function targetText(data: EnergyBalance): string {
  const { band_kcal: band, verdict, weight_mode: mode } = data.target;
  if (band == null || verdict == null) {
    return "。";
  }
  const range =
    band[0] === -band[1]
      ? `±${kcal(band[1])}`
      : `${signed(band[0])}から${signed(band[1])}`;
  const aim = `目安${mode != null ? `（${mode}）` : ""}の${range}`;
  switch (verdict) {
    case "within_target":
      return `で、${aim}に収まっています。`;
    case "deeper_than_target":
      return `で、${aim}より足りていません。`;
    case "shallower_than_target":
      return `で、${aim}より多めです。`;
    default:
      return "。";
  }
}

function balanceText(data: EnergyBalance): string {
  const { window } = data;
  if (
    window.status !== "ok" ||
    window.mean_balance_kcal == null ||
    window.mean_intake_kcal == null ||
    window.mean_expenditure_kcal == null
  ) {
    return `食べた量と使った量がそろったのは${window.paired_days}日で、平均を出すのに要る${window.required_days}日に足りません。`;
  }
  return (
    `そろった${window.paired_days}日の平均で、1日に${kcal(window.mean_intake_kcal)}kcalを食べ、` +
    `${kcal(window.mean_expenditure_kcal)}kcalを使いました。` +
    `差は${signed(window.mean_balance_kcal)}${targetText(data)}`
  );
}

/** 食べた量と使った量: the last seven closed days, and the week they make. */
export default function Energy({ data }: { data: EnergyBalance }) {
  const { window, logging, target } = data;
  const stopped = logging.lapsed && window.status !== "ok";
  if (window.status === "no_logging" || stopped) {
    return (
      <Prose>
        {logging.last_logged_date != null
          ? `食事の記録が${longDate(logging.last_logged_date)}で止まっているので、計算していません。`
          : "食事の記録がまだありません。"}
      </Prose>
    );
  }
  const days = data.days.filter((day) => day.in_window);
  const calibration = calibrationText(data.calibration.status);
  const notes = [
    missingDaysText(window.excluded),
    window.provisional_days > 0
      ? `${window.provisional_days}日は食事の記録がまだ変わるかもしれない、暫定の値`
      : null,
    logging.lapsed
      ? `食事の記録は${logging.days_since_last_log ?? 0}日止まっています`
      : null,
    target.crosses_block_boundary
      ? "途中で練習の時期が変わり、目安も変わっています"
      : null,
    calibration ?? "体重からの答え合わせは、まだ記録が足りずできていません",
  ].filter((note) => note != null);
  return (
    <>
      <Prose>{balanceText(data)}</Prose>
      {days.length > 0 && <EnergyFigure days={days} band={target.band_kcal} />}
      <Caption>{notes.map((note) => `${note}。`).join("")}</Caption>
    </>
  );
}
