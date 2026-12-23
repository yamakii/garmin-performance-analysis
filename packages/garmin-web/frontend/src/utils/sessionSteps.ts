import type {
  PrescriptionRepeatGroup,
  PrescriptionStep,
  PrescriptionStructure,
} from "../types";
import { formatPaceValue } from "./format";
import { formatNumber } from "./formatNumber";

/**
 * A prescribed session in words: what it is, how long it takes, step by step
 * (#1837). `target_minutes` of a rep session counts its main set only, so the
 * time to set aside comes from the steps.
 */

type Item = PrescriptionStep | PrescriptionRepeatGroup;

const STEP_NAME: Record<PrescriptionStep["step_type"], string> = {
  warmup: "アップ",
  run: "本編",
  recovery: "つなぎ",
  rest: "休み",
  cooldown: "ダウン",
};

function isGroup(item: Item): item is PrescriptionRepeatGroup {
  return "repeat_count" in item;
}

function isPause(item: Item): boolean {
  return (
    !isGroup(item) && (item.step_type === "recovery" || item.step_type === "rest")
  );
}

function stepSeconds(step: PrescriptionStep): number | null {
  if (step.duration_minutes != null) {
    return step.duration_minutes * 60;
  }
  return step.duration_seconds ?? null;
}

/** "5分" / "90秒" / "7分40秒" */
function timeText(seconds: number): string {
  const whole = Math.round(seconds);
  const rest = whole % 60;
  if (whole < 120 && rest !== 0) {
    return `${whole}秒`;
  }
  const minutes = `${Math.floor(whole / 60)}分`;
  return rest === 0 ? minutes : `${minutes}${rest}秒`;
}

/** "1km" / "400m" */
function distanceText(metres: number): string {
  return metres >= 1000 ? `${formatNumber(metres / 1000, 1)}km` : `${metres}m`;
}

function lengthText(item: Item): string {
  if (isGroup(item)) {
    return groupLength(item);
  }
  const seconds = stepSeconds(item);
  if (seconds != null) {
    return timeText(seconds);
  }
  return item.distance_m != null ? distanceText(item.distance_m) : "";
}

/** "5分×4本", "（4分＋1分）×3本" when one round has several efforts. */
function groupLength(group: PrescriptionRepeatGroup): string {
  const efforts = group.steps
    .filter((step) => !isPause(step))
    .map(lengthText)
    .filter((text) => text !== "");
  const round =
    efforts.length > 1 ? `（${efforts.join("＋")}）` : (efforts[0] ?? "");
  return `${round}×${group.repeat_count}本`;
}

/** "5:10〜5:16/km · 心拍150以下" */
function effortText(step: PrescriptionStep): string {
  const { pace_low_s_per_km: fast, pace_high_s_per_km: slow } = step;
  const paces = [fast, slow].filter((pace): pace is number => pace != null);
  const pace = [...new Set(paces)].map(formatPaceValue).join("〜");
  const hr =
    step.hr_high != null
      ? step.hr_low != null
        ? `心拍${step.hr_low}〜${step.hr_high}`
        : `心拍${step.hr_high}以下`
      : "";
  return [pace !== "" ? `${pace}/km` : "", hr, step.optional ? "任意" : ""]
    .filter((part) => part !== "")
    .join(" · ");
}

function firstEffort(group: PrescriptionRepeatGroup): PrescriptionStep | null {
  for (const item of group.steps) {
    const step = isGroup(item) ? firstEffort(item) : isPause(item) ? null : item;
    if (step != null) {
      return step as PrescriptionStep;
    }
  }
  return null;
}

export interface SessionStepLine {
  name: string;
  /** "12分", "5分×4本" */
  amount: string;
  /** Pace, heart rate and the jog between reps. */
  detail: string;
}

/** One line per step; empty when a single step would only repeat the title. */
export function sessionStepLines(
  structure: PrescriptionStructure | null | undefined,
): SessionStepLine[] {
  if (structure == null || structure.length === 0) {
    return [];
  }
  if (structure.length === 1 && !isGroup(structure[0])) {
    return [];
  }
  return structure.map((item) => {
    if (!isGroup(item)) {
      return {
        name:
          item.step_type === "run" && item.label != null
            ? item.label
            : STEP_NAME[item.step_type],
        amount: lengthText(item),
        detail: effortText(item),
      };
    }
    const effort = firstEffort(item);
    const pause = item.steps.find(isPause);
    return {
      name: effort?.label ?? STEP_NAME.run,
      amount: lengthText(item),
      detail: [
        effort != null ? effortText(effort) : "",
        pause != null ? `つなぎ ${lengthText(pause)}` : "",
      ]
        .filter((part) => part !== "")
        .join(" · "),
    };
  });
}

interface Total {
  seconds: number;
  /** True once a length came from a distance and its pace. */
  estimated: boolean;
}

function totalOf(items: Item[]): Total | null {
  let seconds = 0;
  let estimated = false;
  for (const item of items) {
    if (isGroup(item)) {
      const round = totalOf(item.steps);
      if (round == null) {
        return null;
      }
      seconds += round.seconds * item.repeat_count;
      estimated ||= round.estimated;
      continue;
    }
    const timed = stepSeconds(item);
    if (timed != null) {
      seconds += timed;
      continue;
    }
    const { distance_m: metres, pace_low_s_per_km: fast } = item;
    const pace =
      fast != null ? (fast + (item.pace_high_s_per_km ?? fast)) / 2 : null;
    if (metres == null || pace == null) {
      return null;
    }
    seconds += (metres / 1000) * pace;
    estimated = true;
  }
  return { seconds, estimated };
}

/**
 * "44分" / "約46分" for the whole session, or null when one step has no length
 * to add: a total that leaves something out would be read as the whole.
 */
export function sessionTotal(
  structure: PrescriptionStructure | null | undefined,
): string | null {
  const total =
    structure != null && structure.length > 0 ? totalOf(structure) : null;
  return total == null
    ? null
    : `${total.estimated ? "約" : ""}${Math.round(total.seconds / 60)}分`;
}
