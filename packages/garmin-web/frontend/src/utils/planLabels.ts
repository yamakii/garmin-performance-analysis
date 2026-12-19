import type { StatusTone } from "../components/StatusBadge";
import type { PrescriptionStrides } from "../types";
import { formatNumber } from "./formatNumber";

/** The plan's vocabulary: one wording per session, status and phase. */

const PHASE_LABEL: Record<string, string> = {
  base: "ベース",
  build: "ビルド",
  peak: "ピーク",
  cutback: "カットバック",
  recovery: "リカバリー",
  taper: "テーパー",
  race: "レース",
};

export function phaseLabel(phase: string | null): string {
  return PHASE_LABEL[phase ?? ""] ?? (phase ?? "-");
}

/** Japanese label per prescribed session type; unknown types show verbatim. */
const SESSION_TYPE_LABEL: Record<string, string> = {
  easy: "イージー",
  recovery: "リカバリー",
  long: "ロング",
  long_run: "ロング",
  tempo: "テンポ",
  threshold: "閾値",
  interval: "インターバル",
  repetition: "レペティション",
  race: "レース",
  rest: "休養",
  strength: "筋トレ",
  cross: "クロス",
};

/** Lifecycle status → the shared 良/注意/悪/情報 tone vocabulary. */
const STATUS_TONE: Record<string, StatusTone> = {
  prescribed: "info",
  registered: "info",
  done: "good",
  replaced: "warn",
  skipped: "bad",
};

const STATUS_LABEL: Record<string, string> = {
  prescribed: "予定",
  registered: "登録済",
  done: "実施",
  replaced: "代替",
  skipped: "未実施",
};

export function sessionLabel(sessionType: string): string {
  return SESSION_TYPE_LABEL[sessionType] ?? sessionType;
}

/**
 * Short calendar label per run purpose (#1312). A purpose that only restates
 * its session type (an aerobic long run is just "ロング") is absent, so the row
 * keeps the session label; only a purpose that changes how the run is judged
 * gets a name of its own.
 */
const PURPOSE_LABEL: Record<string, string> = {
  long_goal_pace: "MPロング",
  long_fast_finish: "後半上げロング",
  progression: "ビルドアップ",
  fartlek: "ファルトレク",
  race: "レース",
  intervals: "インターバル",
  recovery: "リカバリー",
};

/**
 * "MPロング" for a long run whose purpose is a goal-pace rehearsal, the session
 * label otherwise — the purpose is what the run is judged against, so a
 * calendar that only said "ロング" would hide the one thing that matters.
 */
export function purposeLabel(prescription: {
  session_type: string;
  purpose?: string | null;
}): string {
  const purpose = prescription.purpose;
  if (purpose != null && PURPOSE_LABEL[purpose] != null) {
    return PURPOSE_LABEL[purpose];
  }
  return sessionLabel(prescription.session_type);
}

export function statusTone(status: string): StatusTone {
  return STATUS_TONE[status] ?? "info";
}

export function statusLabel(status: string): string {
  return STATUS_LABEL[status] ?? status;
}

/**
 * "＋流し4本" — the strides add-on of an easy prescription, or "" when the row
 * carries none. Shared by the day cell and the home verdict sentence so the
 * two can never word it differently.
 */
export function stridesSummary(
  strides: PrescriptionStrides | null | undefined,
): string {
  return strides != null && strides.reps > 0 ? `＋流し${strides.reps}本` : "";
}

/**
 * "22km ≤150" / "35分 ≤145 ＋流し4本" — the target of a prescription (or a
 * ladder step) in one line.
 */
export function targetSummary(target: {
  target_km?: number | null;
  target_minutes?: number | null;
  hr_high?: number | null;
  hr_ceiling?: number | null;
  strides?: PrescriptionStrides | null;
}): string {
  const parts: string[] = [];
  if (target.target_km != null) {
    parts.push(`${formatNumber(target.target_km, 1)}km`);
  }
  if (target.target_minutes != null) {
    parts.push(`${formatNumber(target.target_minutes, 0)}分`);
  }
  const hr = target.hr_high ?? target.hr_ceiling;
  if (hr != null) {
    parts.push(`≤${hr}`);
  }
  const strides = stridesSummary(target.strides);
  if (strides !== "") {
    parts.push(strides);
  }
  return parts.join(" ");
}

/** "12/27" — a calendar day in running text. */
export function shortDate(iso: string): string {
  const match = /^\d{4}-(\d{2})-(\d{2})/.exec(iso);
  return match != null ? `${Number(match[1])}/${Number(match[2])}` : iso;
}
