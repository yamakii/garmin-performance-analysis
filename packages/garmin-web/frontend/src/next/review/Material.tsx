import { Fragment, type ReactNode } from "react";
import type { WeeklyReviewData, WeeklyReviewEnergy } from "../../types";
import { verdictText } from "../../pages/trends/energyBalanceLabels";
import {
  formatIntensityShare,
  intensityLabel,
  weekEndIso,
} from "../../utils/format";
import { formatNumber } from "../../utils/formatNumber";
import { shortDate } from "../dates";
import { Fold, Leads, LongText, Prose, Section, type LeadItem } from "../parts";
import { signed } from "../signed";
import { isDate, plain } from "./week";

/** What the review was written from, each part behind one row. */

function words(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? plain(value) : null;
}

/** What the shared labels do not name yet. */
const SHARES: Record<string, string> = { lactate_threshold: "閾値" };

function shareText(key: string, share: number): string {
  const text = formatIntensityShare(key, share);
  return SHARES[key] == null
    ? text
    : text.replace(intensityLabel(key), SHARES[key]);
}

function lead(label: string, value: unknown, unit: string): LeadItem[] {
  return typeof value === "number" && Number.isFinite(value)
    ? [{ label, value: formatNumber(value, 1), unit }]
    : [];
}

function energyLead(energy: WeeklyReviewEnergy | null | undefined): LeadItem[] {
  const mean = energy?.mean_balance_kcal;
  if (typeof mean !== "number" || !Number.isFinite(mean)) {
    return [];
  }
  const verdict = verdictText(words(energy?.verdict));
  return [
    {
      label: "1日の収支",
      value: signed(mean, 0),
      unit: "kcal",
      notes: [
        ...(verdict != null ? [verdict] : []),
        ...(typeof energy?.paired_days === "number"
          ? [`${energy.paired_days}日分の平均`]
          : []),
      ],
    },
  ];
}

function Texts({ texts }: { texts: string[] }) {
  return texts.map((text) => <LongText key={text} text={text} />);
}

function List({ items }: { items: string[] }) {
  return (
    <ul className="nx-list">
      {items.map((item, index) => (
        // eslint-disable-next-line react-x/no-array-index-key -- a saved list
        <li key={index}>{plain(item)}</li>
      ))}
    </ul>
  );
}

function actuals(data: WeeklyReviewData): ReactNode {
  const week = data.this_week;
  const items = [
    ...lead("距離", week?.volume_km, "km"),
    ...lead("ラン", week?.run_count, "本"),
  ];
  const shares = Object.entries(week?.intensity_distribution ?? {}).flatMap(
    ([key, share]) =>
      typeof share === "number"
        ? [shareText(key, share)]
        : typeof share === "string"
          ? [`${intensityLabel(key)} ${share}`]
          : [],
  );
  const highlights = Array.isArray(week?.highlights) ? week.highlights : [];
  const discipline = words(week?.hr_discipline);
  if (
    items.length + shares.length + highlights.length === 0 &&
    discipline == null
  ) {
    return null;
  }
  const start = data.actuals_week_start ?? undefined;
  const end = weekEndIso(start);
  return (
    <Fold
      title="前の週の実績"
      note={
        isDate(start) && end != null
          ? `${shortDate(start)}〜${shortDate(end)}`
          : undefined
      }
    >
      {items.length > 0 && <Leads small items={items} />}
      {shares.length > 0 && <Prose>強さの内訳は、{shares.join("、")}。</Prose>}
      {discipline != null && <LongText text={discipline} />}
      {highlights.length > 0 && <List items={highlights} />}
    </Fold>
  );
}

function weightPart(data: WeeklyReviewData): ReactNode {
  const weight = data.weight_tracking;
  const items = [
    ...lead("体重の中央値", weight?.recent_median_kg, "kg"),
    ...lead("BMI", weight?.bmi, ""),
    ...energyLead(weight?.energy),
  ];
  const texts = [weight?.trend, weight?.week_classification, weight?.flag]
    .map(words)
    .filter((text) => text != null);
  const target = words(weight?.target_first);
  if (items.length + texts.length === 0 && target == null) {
    return null;
  }
  return (
    <Fold
      title="体重"
      note={
        typeof weight?.recent_median_kg === "number"
          ? `${formatNumber(weight.recent_median_kg, 1)}kg`
          : undefined
      }
    >
      {items.length > 0 && <Leads small items={items} />}
      <Texts texts={texts} />
      {target != null && <Prose>最初の目標: {target}</Prose>}
    </Fold>
  );
}

/** One fold of saved prose; nothing when none of it was saved. */
function written(title: string, texts: unknown[]): ReactNode {
  const saved = texts.map(words).filter((text) => text != null);
  return saved.length === 0 ? null : (
    <Fold title={title} note={saved[0]}>
      <Texts texts={saved} />
    </Fold>
  );
}

function raceText(
  kind: string,
  race: string | null | undefined,
  weeks: number | null | undefined,
): string | null {
  if (race == null && weeks == null) {
    return null;
  }
  const name = race ?? `${kind}レース`;
  return typeof weeks === "number"
    ? `${name}まで${weeks}週（優先度${kind}）。`
    : `${name}（優先度${kind}）までの週数は決まっていません。`;
}

function garmin(data: WeeklyReviewData): ReactNode {
  const conflicts = data.garmin_conflicts ?? [];
  const planned = data.garmin_next_week ?? [];
  const items =
    conflicts.length > 0
      ? conflicts.map(({ date, garmin_title: name, reason }) => ({
          date,
          name,
          small: reason,
        }))
      : planned.map(({ date, title }) => ({ date, name: title, small: null }));
  if (items.length === 0) {
    return null;
  }
  return (
    <Fold
      title={
        conflicts.length > 0
          ? "計画と食い違うGarminの予定"
          : "Garminに入っていた予定"
      }
      note={`${items.length}件`}
    >
      <ul className="nx-list">
        {items.map(({ date, name, small }, index) => (
          // eslint-disable-next-line react-x/no-array-index-key -- a saved list
          <li key={index}>
            {isDate(date) && `${shortDate(date)} `}
            {name ?? "名前のない予定"}
            {small != null && <p className="nx-muted">{plain(small)}</p>}
          </li>
        ))}
      </ul>
    </Fold>
  );
}

export default function Material({ data }: { data: WeeklyReviewData }) {
  const recovery = data.recovery;
  const notes =
    recovery != null && typeof recovery === "object"
      ? (recovery as Record<string, unknown>)
      : null;
  const periods = data.periodization;
  const garminPhase = words(periods?.garmin_phase);
  const phase = periods?.expected_phase;
  const parts: Record<string, ReactNode> = {
    actuals: actuals(data),
    weight: weightPart(data),
    recovery: written(
      "回復",
      notes == null
        ? [recovery]
        : [
            notes.load_recovery_verdict,
            notes.early_warning_note,
            notes.symptom_note,
          ],
    ),
    goal: written("目標との整合", [data.goal_alignment]),
    period: written("時期", [
      raceText("A", periods?.a_race, periods?.weeks_to_a_race),
      raceText("B", periods?.b_race, periods?.weeks_to_b_race),
      phase,
      garminPhase != null ? `Garminの見立ては${garminPhase}。` : null,
      // Where the two phases agree it only says so again.
      phase !== periods?.garmin_phase ? periods?.gap : null,
      data.block_alignment,
    ]),
    ramp: written("週ごとの増え方", [data.weekly_ramp]),
    garmin: garmin(data),
    before: written("前回のレビューから", [data.continuity_note]),
  };
  const shown = Object.entries(parts).filter(([, part]) => part != null);
  return shown.length === 0 ? null : (
    <Section title="レビューの材料">
      {shown.map(([key, part]) => (
        <Fragment key={key}>{part}</Fragment>
      ))}
    </Section>
  );
}
