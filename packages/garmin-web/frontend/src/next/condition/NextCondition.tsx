import {
  useActivities,
  useBodyCompositionTrend,
  useWeightGoal,
  useDailyWellness,
  useEnergyBalance,
  useFormAnomalyFlags,
  useRecoveryTrend,
  useTrainingLoad,
  useWellnessBaselineDeviation,
} from "../../api/hooks";
import { usePageTitle } from "../../hooks/usePageTitle";
import type { DailyWellness, FormAnomalyFlagsResponse } from "../../types";
import { toIsoDate } from "../../utils/format";
import { longDate, weekdayName } from "../dates";
import {
  Caption,
  DateHeading,
  Failed,
  Leads,
  Loaded,
  NextLink,
  Prose,
  Section,
  Waiting,
  type LeadItem,
} from "../parts";
import ConditionFigure from "./ConditionFigure";
import Energy from "./Energy";
import {
  bandText,
  daysOutAt,
  metricReading,
  type MetricReading,
} from "./reading";
import { conditionSentences } from "./sentences";
import Weight from "./Weight";
import { figureEvents, kmDayBefore, weekSpans } from "./weeks";

/** The three readings of every morning, the longest out of range first. */
function leadItems(readings: MetricReading[], isToday: boolean): LeadItem[] {
  const last = readings[0].out.length - 1;
  const ranked = readings
    .map((reading) => ({ reading, days: daysOutAt(reading.out, last) }))
    .sort((a, b) => b.days - a.days);
  return ranked.map(({ reading, days }) => ({
    label: reading.label,
    value: reading.latest == null ? null : String(Math.round(reading.latest)),
    unit: reading.unit,
    out: days > 0,
    notes: [
      ...(days > 0 ? [streakNote(reading, days, last, isToday)] : []),
      ...(reading.band != null ? [`いつも${bandText(reading.band)}`] : []),
    ],
  }));
}

function streakNote(
  reading: MetricReading,
  days: number,
  last: number,
  isToday: boolean,
): string {
  if (days > 1) {
    return `${days}日続けて`;
  }
  // A first day after a day nobody recorded may not be the first.
  return last > 0 && reading.values[last - 1] == null
    ? "前の日は記録なし"
    : `${isToday ? "今日" : "この日"}が1日目`;
}

/** The morning: large numbers, what they mean, and the eight weeks behind them. */
function Morning({ days, today }: { days: DailyWellness[]; today: string }) {
  const baseline = useWellnessBaselineDeviation();
  const load = useTrainingLoad();
  const recovery = useRecoveryTrend();
  const runs = useActivities();

  const latest = days[days.length - 1];
  const dates = days.map((day) => day.date);
  const isToday = latest.date >= today;
  // The range decides what is red, so the numbers wait for it; if it fails they
  // are shown without one, and the failure is said.
  if (baseline.isPending) {
    return <Waiting />;
  }
  const readings = [
    metricReading("rhr", days, baseline.data?.rhr ?? null),
    metricReading("hrv", days, baseline.data?.hrv ?? null),
    metricReading("readiness", days, baseline.data?.readiness ?? null),
  ];
  const text = conditionSentences({
    dates,
    readings,
    load: load.data?.current ?? null,
    kmDayBefore: kmDayBefore(runs.data ?? [], latest.date),
    garminHrvDays: recovery.data?.hrv.hrv_below_baseline_days ?? 0,
    bodyBattery: latest.body_battery_high,
    isToday,
  });
  const weeks = load.data != null ? weekSpans(load.data, dates) : [];
  const notes = [
    "線は7日の平均です。",
    "赤は、今朝いつもの範囲を外れた値と、3日以上続けて外れた日です。1日か2日だけの日と、良い側に外れた日は灰色のままです。",
    "負荷は週の終わりの値で、赤は目安を超えた週です。",
    ...(weeks.some((week) => week.ongoing && week.km > 0)
      ? ["薄い棒は途中の週です。"]
      : []),
  ];

  return (
    <>
      <DateHeading>
        {longDate(latest.date)} {weekdayName(latest.date)}曜の朝
      </DateHeading>
      <Leads items={leadItems(readings, isToday)} />
      {text.body !== "" && <Prose>{text.body}</Prose>}
      {text.load !== "" && <Prose>{text.load}</Prose>}
      {baseline.error != null && (
        <Failed label="いつもの範囲" onRetry={() => void baseline.refetch()} />
      )}
      {load.error != null && (
        <Failed label="走った距離と負荷" onRetry={() => void load.refetch()} />
      )}
      <ConditionFigure
        days={days}
        readings={readings}
        weeks={weeks}
        events={figureEvents(runs.data ?? [], dates)}
      />
      <Caption>{notes.join("")}</Caption>
    </>
  );
}

function FormChanges({ data }: { data: FormAnomalyFlagsResponse }) {
  const scanned = `直近${data.weeks}週間に走った${data.scanned}本${data.limited ? "（新しい順に一部）" : ""}`;
  if (data.flags.length === 0) {
    return (
      <Prose>
        {data.scanned === 0
          ? `直近${data.weeks}週間に、調べられるランがありません。`
          : `${scanned}に、いつもと違う動きは出ていません。`}
      </Prose>
    );
  }
  return (
    <>
      <Prose>
        {scanned}のうち、{data.flags.length}本でいつもと違う動きが出ています。
      </Prose>
      <ul className="nx-list">
        {data.flags.map((flag) => (
          <li key={flag.activity_id}>
            <NextLink to={`/activities/${flag.activity_id}`}>
              {longDate(flag.activity_date)}のラン
            </NextLink>
            {" "}
            {flag.anomalies_detected}か所
            {flag.severity_high > 0 && `（うち大きいもの${flag.severity_high}）`}
            {flag.top_recommendation != null && <p>{flag.top_recommendation}</p>}
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * 体調: is the body as usual this morning, and if not, since when?
 *
 * The anchors are those of the current page, so a deep link keeps working when
 * the two trade places.
 */
export default function NextCondition({
  today = toIsoDate(new Date()),
}: {
  /** Injectable clock for tests. */
  today?: string;
}) {
  usePageTitle("体調");
  const wellness = useDailyWellness();
  const body = useBodyCompositionTrend();
  const goal = useWeightGoal();
  const energy = useEnergyBalance();
  const form = useFormAnomalyFlags();
  return (
    <>
      <div id="recovery">
        <Loaded label="朝の記録" query={wellness}>
          {(days) =>
            days.length === 0 ? (
              <Prose>朝の記録がまだありません。</Prose>
            ) : (
              <Morning days={days} today={today} />
            )
          }
        </Loaded>
      </div>
      <Section title="体重">
        <Loaded label="体重" query={body}>
          {(data) => <Weight data={data} goal={goal.data ?? null} />}
        </Loaded>
        {goal.error != null && (
          <Failed label="目標体重" onRetry={() => void goal.refetch()} />
        )}
      </Section>
      <Section id="energy-balance" title="食べた量と使った量">
        <Loaded label="食べた量と使った量" query={energy}>
          {(data) => <Energy data={data} />}
        </Loaded>
      </Section>
      <Section
        id="form-anomaly"
        title="走り方の変化"
        link={<NextLink to="/performance#form">フォームの推移</NextLink>}
      >
        <Loaded label="走り方の変化" query={form}>
          {(data) => <FormChanges data={data} />}
        </Loaded>
      </Section>
    </>
  );
}
