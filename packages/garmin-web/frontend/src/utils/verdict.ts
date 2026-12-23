import type { TrendNarration } from "../api/trends";
import { RECOVERY_STATE_LABELS } from "../labels/recovery";
import type {
  GoalRace,
  PlanActivity,
  PlanWeek,
  Prescription,
  RaceReadiness,
  RaceReadinessProgress,
  RecoveryStatus,
  WellnessBaselineDeviation,
} from "../types";
import { adverseMetricLabels } from "./baselineZ";
import { isRun, sessionKind, sessionName } from "./planDay";
import { purposeLabel } from "./planLabels";
import { daysUntil, formatTargetTime } from "./race";

/** What the plan says became of a session, when no run recorded today does. */
const SETTLED_TEXT = new Map([
  ["skipped", "はやめました。"],
  ["replaced", "は別の内容に替えました。"],
  ["done", "は実施済みです。"],
]);

/** A page's opening sentence, as data (Morning Brief, #1117). */
export interface Verdict {
  /** Bold half, with its full stop. */
  verdict: string;
  /** Colour of the bold half; only 注意 / 悪 get one. */
  tone: "neutral" | "warn" | "bad";
  /** Regular-weight half. */
  rest: string;
}

/** Recommendation → verdict colour. Anything else stays ink. */
const TONE_BY_RECOMMENDATION: Record<string, Verdict["tone"]> = {
  rest: "bad",
  easy: "warn",
};

/**
 * What the body said this morning, for the line under the home heading: the
 * state, then what is outside its usual range. The recommendation's own reason
 * stands in when nothing is, so one low reading is not named twice. `null` when nothing was read.
 */
export function bodyState(
  status: RecoveryStatus | null,
  baseline: WellnessBaselineDeviation | null,
): { label: string; tone: Verdict["tone"]; reasons: string } | null {
  if (status == null) {
    return null;
  }
  const outside = adverseMetricLabels(baseline);
  return {
    label:
      RECOVERY_STATE_LABELS[status.recommendation] ??
      RECOVERY_STATE_LABELS.unknown,
    tone: TONE_BY_RECOMMENDATION[status.recommendation] ?? "neutral",
    reasons:
      outside.length > 0
        ? `${outside.join("・")}がいつもの範囲の外。`
        : status.reasons[0] != null
          ? `${status.reasons[0]}。`
          : "",
  };
}

/** True while the session is still to be run, by the plan's own account. */
export function isAhead(prescription: Prescription): boolean {
  return !SETTLED_TEXT.has(prescription.status);
}

/**
 * Whether today's session was planned before this morning's low recovery and
 * still asks for more than the body is ready for (#1837).
 *
 * A session saved or changed today was settled with the reading at hand, so it
 * stands. On an
 * `easy` morning an easy run is what the reading asks for already.
 */
export function needsReview(
  status: RecoveryStatus | null,
  prescription: Prescription | null,
  todayIso: string,
): boolean {
  if (
    status?.date !== todayIso ||
    prescription?.revised_on == null ||
    prescription.revised_on >= todayIso ||
    !isRun(prescription) ||
    !isAhead(prescription)
  ) {
    return false;
  }
  return (
    status.recommendation === "rest" ||
    (status.recommendation === "easy" && sessionKind(prescription) !== "easy")
  );
}

/** "今日は 10.0km 走りました。" — the day's total, warm-ups included. */
function activityText(activities: PlanActivity[]): string {
  const km = activities.reduce(
    (sum, activity) => sum + (activity.total_distance_km ?? 0),
    0,
  );
  return km > 0
    ? `今日は ${km.toFixed(1)}km 走りました。`
    : "今日のランは記録済みです。";
}

/**
 * The home page's heading: what to do today, and nothing beside it (#1837).
 *
 * It used to open with the recovery recommendation and follow it with the
 * plan, so a morning on which the two disagreed gave two answers. The body is
 * the reason under the heading now; it takes the heading only when it calls a
 * plan into question that was made before it.
 *
 * Once today's run is recorded the sentence reports it instead of still asking
 * for it: the prescription's own status can lag the run by a review (#1758).
 */
export function homeVerdict(
  status: RecoveryStatus | null,
  prescription: Prescription | null,
  activities: PlanActivity[],
  todayIso: string,
): Verdict {
  const plain = (verdict: string, rest = ""): Verdict => ({
    verdict,
    tone: "neutral",
    rest,
  });
  if (activities.length > 0) {
    return plain(activityText(activities));
  }
  if (prescription == null) {
    return plain("今日の予定はありません。");
  }
  if (prescription.session_type === "rest") {
    return plain("今日は休養日。");
  }
  const settled = SETTLED_TEXT.get(prescription.status);
  if (settled != null) {
    return plain(`今日の${purposeLabel(prescription)}${settled}`);
  }
  if (needsReview(status, prescription, todayIso)) {
    return { verdict: "走る前に見直し。", tone: "warn", rest: "" };
  }
  return plain(
    `${sessionName(prescription)}。`,
    prescription.hr_high != null ? `心拍 ${prescription.hr_high} 以下。` : "",
  );
}

/**
 * The condition page's opening sentence (#1120): how recovered the body is,
 * then which readings sit outside the personal baseline. The cautions of the
 * recent runs stay in their own section: scanning for them takes long enough
 * that the heading would grow after it was read (#1835).
 *
 * The verdict word is the recommendation read as a state (`回復不足。`), the
 * same word the home page gives as its reason (#915).
 *
 * A missing reading is not an all-clear: a `baseline` that failed to load
 * drops out of the sentence rather than being reported as 基準内.
 */
export function conditionVerdict(
  status: RecoveryStatus,
  baseline: WellnessBaselineDeviation | null,
): Verdict {
  const label =
    RECOVERY_STATE_LABELS[status.recommendation] ??
    RECOVERY_STATE_LABELS.unknown;
  const parts: string[] = [];

  const adverse = adverseMetricLabels(baseline);
  if (adverse.length > 0) {
    parts.push(`${adverse.join("・")}が基準外`);
  } else if (baseline != null) {
    parts.push("基準外の項目なし");
  }

  return {
    verdict: `${label}。`,
    tone: TONE_BY_RECOMMENDATION[status.recommendation] ?? "neutral",
    rest: parts.length > 0 ? `${parts.join("、")}。` : "",
  };
}

/**
 * The session a day is about, or null when it carries none: the run before the
 * strength work beside it, and a rest day before a run written off for it.
 */
export function prescriptionOn(
  weeks: PlanWeek[],
  dateIso: string,
): Prescription | null {
  const rows =
    weeks
      .flatMap((week) => week.days)
      .find((planDay) => planDay.date === dateIso)?.prescriptions ?? [];
  const runs = rows.filter(isRun);
  return (
    runs.find((row) => row.status !== "skipped") ??
    rows.find((row) => row.session_type === "rest") ??
    runs[0] ??
    rows[0] ??
    null
  );
}

/** Every run recorded today; empty while the day is still ahead. */
export function todayActivities(
  weeks: PlanWeek[],
  todayIso: string,
): PlanActivity[] {
  return (
    weeks.flatMap((week) => week.days).find((day) => day.date === todayIso)
      ?.activities ?? []
  );
}

/**
 * The two moves the performance verdict rests on (#1121, #1771). Either can be
 * missing: a fresh database or a month without easy runs leaves one blank, and
 * the verdict has to survive that instead of inventing a direction.
 */
export interface PerformanceKpis {
  /** Real-run derived VDOT against the reading of four weeks ago. */
  vdotDelta4w: number | null;
  /**
   * Pace at the same heart rate, the last four weeks' median against the four
   * before, in percent. Positive is faster.
   */
  easyPaceDeltaPct4w: number | null;
}

/**
 * Smallest move that counts as a direction rather than noise: a VDOT point is
 * worth roughly 6 s/km, and the pace at one heart rate wanders a percent or two
 * between two months of the same training.
 */
export const VDOT_MOVE = 0.3;
export const EASY_PACE_MOVE_PCT = 2;

type Move = "up" | "down" | "flat" | null;

function moveOf(delta: number | null, threshold: number): Move {
  if (delta == null) {
    return null;
  }
  return delta > threshold ? "up" : delta < -threshold ? "down" : "flat";
}

/**
 * The qualitative half of the performance verdict: which measure moved, in the
 * words the two blocks below use. The numbers are already in the VitalsRow
 * directly beneath the line, so they are not repeated here (#1190).
 */
function performanceRest(
  vdot: Move,
  easyPace: Move,
  narration: TrendNarration | null,
): string {
  if (vdot == null && easyPace == null) {
    return narration != null ? "判断材料が不足。" : "データがまだありません。";
  }
  const moved = (move: Move) => move === "up" || move === "down";
  if (moved(vdot) && moved(easyPace)) {
    if (vdot !== easyPace) {
      return "VDOTと、同じ心拍でのペースの向きが不一致。";
    }
    return vdot === "up"
      ? "VDOTも、同じ心拍でのペースも上昇。"
      : "VDOTも、同じ心拍でのペースも低下。";
  }
  if (moved(easyPace)) {
    return `同じ心拍で走れるペースが${easyPace === "up" ? "上がって" : "下がって"}いる。`;
  }
  if (moved(vdot)) {
    return `実走のVDOTが${vdot === "up" ? "上がって" : "下がって"}いる。`;
  }
  return "4週で大きな変化なし。";
}

/**
 * The verdict line of `/performance`: is the runner getting faster?
 *
 * The judgement comes from the objective KPIs, never from the coach's prose —
 * the narration is this page's explanation, and a verdict read out of it would
 * only quote that explanation back. The narration is still consulted for one
 * thing: telling "there is prose but no numbers yet" (判断材料が不足) apart from
 * "this page has nothing at all" (データがまだありません), which are different
 * problems for the reader.
 *
 * Mixed signals read as 停滞: the two measures disagree, so the honest answer
 * is that nothing is established.
 */
export function performanceVerdict(
  narration: TrendNarration | null,
  kpis: PerformanceKpis,
): Verdict {
  const moves = [
    moveOf(kpis.vdotDelta4w, VDOT_MOVE),
    moveOf(kpis.easyPaceDeltaPct4w, EASY_PACE_MOVE_PCT),
  ];
  const improving = moves.includes("up");
  const declining = moves.includes("down");
  const rest = performanceRest(moves[0], moves[1], narration);

  if (improving && !declining) {
    return { verdict: "速くなっている。", tone: "neutral", rest };
  }
  if (declining && !improving) {
    return { verdict: "落ちている。", tone: "warn", rest };
  }
  return { verdict: "停滞。", tone: "neutral", rest };
}

/** Progress status → the Japanese word the goal line uses for it. */
export const RACE_STATUS_LABELS: Record<
  RaceReadinessProgress["status"],
  string
> = {
  ahead: "前倒し",
  on_track: "順調",
  behind: "遅れ",
};

/**
 * Whether the goal race is predicted to finish outside the on-track band —
 * the one state the page marks in warning colour.
 *
 * The band is the backend's (±60 s around the target, `readers/race.py`), so a
 * gap that is positive but small stays neutral: the plan is fine and the page
 * says so in words (#1151).
 */
export function isBehindTarget(
  progress: RaceReadinessProgress | null | undefined,
): boolean {
  return progress?.status === "behind";
}

/** "あと 76 日" / "日程未定" / "開催済み" — the countdown half of the line. */
function countdownText(days: number | null): string {
  if (days == null) {
    return "日程未定";
  }
  return days >= 0 ? `あと ${days} 日` : "開催済み";
}

/**
 * The goal page's opening sentence (Morning Brief, #1122): the target time
 * against the current VDOT prediction, then how far out the race is and
 * whether the plan is on schedule.
 *
 * The tone keys on `status`, the same field that supplies the word, so the
 * colour and the sentence can never disagree: only "遅れ" is marked. A
 * prediction a handful of seconds slower than the target is still on schedule
 * to the backend, and warning there would contradict the line itself (#1151).
 */
export function goalVerdict(
  readiness: RaceReadiness | null,
  race: GoalRace | null,
  today: Date = new Date(),
): Verdict {
  // Nothing to count down to: the page opens by saying so rather than
  // inventing a target out of the distance predictions.
  if (race == null) {
    return { verdict: "目標レース未登録。", tone: "neutral", rest: "" };
  }

  const progress = readiness?.progress ?? null;
  const target =
    race.target_time_seconds ?? readiness?.goal?.target_time_seconds ?? null;
  const targetText = target != null ? formatTargetTime(target) : null;
  const predictionText =
    progress != null ? formatTargetTime(progress.predicted_time_seconds) : null;

  let verdict: string;
  if (targetText != null && predictionText != null) {
    verdict = `目標 ${targetText} に対して予測 ${predictionText}。`;
  } else if (targetText != null) {
    verdict = `目標 ${targetText}。`;
  } else if (predictionText != null) {
    verdict = `予測 ${predictionText}。`;
  } else {
    verdict = "目標タイム未設定。";
  }

  // The gap in seconds is stated in RaceColumn's dl right below this line, so
  // repeating it here said the same number twice (#1190).
  const countdown = countdownText(daysUntil(race.race_date, today));
  const rest =
    progress != null
      ? `${countdown}、${RACE_STATUS_LABELS[progress.status]}。`
      : `${countdown}。`;

  return {
    verdict,
    tone: isBehindTarget(progress) ? "warn" : "neutral",
    rest,
  };
}
