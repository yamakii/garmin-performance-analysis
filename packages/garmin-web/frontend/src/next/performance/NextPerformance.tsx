import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  useActivities,
  useDurabilityTrend,
  useEasyPaceTrend,
  useFormTrend,
  useIntensityTrend,
  useNarrationNotice,
  useObjectiveFitnessTrend,
  useTrendNarration,
  useVolumeTrend,
  useWeightEconomyCoupling,
} from "../../api/hooks";
import type { FormTrendPoint } from "../../api/trends";
import {
  easyPaceChange,
  monthlyPaces,
  paceMonthsBefore,
  vdotChange,
  volumeWeeks,
  type Period,
} from "../../pages/trends/performanceSeries";
import { usePageTitle } from "../../hooks/usePageTitle";
import { formatPaceValue, toIsoDate } from "../../utils/format";
import { useIsArriving } from "../arrival";
import { daysBetween, longDate } from "../dates";
import {
  Caption,
  DateHeading,
  Leads,
  Loaded,
  NextLink,
  Prose,
  Section,
} from "../parts";
import { columnName, monthAxis, onAxis, type MonthAxis } from "./axis";
import {
  ContactFade,
  Heat,
  MonthlyDistance,
  Thresholds,
  WeeklyDistance,
  Zones,
} from "./details";
import { Detail, Periods } from "./controls";
import { formSentence, type Sensor } from "./form";
import FormFigure from "./FormFigure";
import PerformanceFigure from "./PerformanceFigure";
import {
  fadeSentence,
  fastestMonthSentence,
  fourWeekSentence,
  paceSentence,
  raceSentence,
  trainingSentence,
  weightSentence,
} from "./sentences";
import {
  columnKm,
  distanceBars,
  FADE_LINE_PCT,
  isExpired,
  isReference,
  raceNames,
  REFERENCE_HR,
  zoneBars,
} from "./series";

/** The comparison window of "直近の4週". */
const FOUR_WEEKS = 28;

const PERIOD_NAMES: Record<Period, string> = {
  half: "この半年",
  year: "この1年",
  all: "全期間",
};

/** The way to the coach's note on the latest week that has one. */
function CoachNote() {
  const narration = useTrendNarration("week").data;
  const notice = useNarrationNotice().data;
  return (
    <>
      {notice != null && (
        <Prose>
          {longDate(notice.period_start)}から{longDate(notice.period_end)}
          の週の解説は、まだ作れていません。
          {notice.reason === "sync" && "データの同期ができていません。"}
        </Prose>
      )}
      {narration != null && (
        <Prose>
          <NextLink to={`/weekly-notes/${narration.period_start}`}>
            {longDate(narration.period_start)}から
            {longDate(narration.period_end)}の週のコーチの解説
          </NextLink>
        </Prose>
      )}
    </>
  );
}

/** How to read the five rows, with only the marks that are on them. */
function captionText({
  axis,
  hasReference,
  hasLongRuns,
  hasOngoing,
}: {
  axis: MonthAxis;
  hasReference: boolean;
  hasLongRuns: boolean;
  hasOngoing: boolean;
}): string {
  return [
    "ペースの線は、3本以上走った月をつないでいます。",
    "VDOTは直近90日のいちばん良い走りで決まるので、速く走らない時期は下がります。90日を超えて記録が無い所では、線を切っています。",
    ...(hasOngoing
      ? [`薄い棒は途中の${axis.byYear ? "月" : "週"}です。`]
      : []),
    "ゆっくり走った時間はZ2までで、棒の濃い部分がZ3以上です。",
    ...(hasLongRuns
      ? [
          `後半の落ちは、心拍のわりにペースがどれだけ落ちたかで、10km以上が対象です。赤は目安の${FADE_LINE_PCT}%を超えたランです。`,
        ]
      : []),
    ...(hasReference
      ? [
          `白い円は平均心拍が${REFERENCE_HR}に届かなかったランで、参考の値です。大きく外れたときは枠の端に置いています。`,
        ]
      : []),
  ].join("");
}

/** How to read the form figure, naming only the sensors that are on it. */
function formCaption(runs: FormTrendPoint[]): string {
  const has = (sensor: Sensor) =>
    runs.some((run) => run.dynamics_source === sensor);
  return [
    has("wrist")
      ? "横線が0、灰色の帯は手首でのいつもの範囲です。"
      : "横線が0です。",
    ...(has("wrist") && has("pod")
      ? [
          "手首とランニングポッドは測り方が違うので、目盛りも日付の幅も別にしています。左右の高さは比べられません。",
        ]
      : []),
    ...(has("pod")
      ? ["ランニングポッドのいつもの範囲は、まだ出していません。"]
      : []),
    "大きく外れたランは枠の端に置いています。",
  ].join("");
}

/**
 * 走力: am I getting faster?
 *
 * Two numbers and what moved them, then five measures on one month axis, how
 * the runner moves, and everything that only refines an answer behind its own
 * line at the end. One period moves every figure.
 */
export default function NextPerformance({
  today = toIsoDate(new Date()),
}: {
  /** Injectable clock for tests. */
  today?: string;
}) {
  usePageTitle("走力");
  const [period, setPeriod] = useState<Period>("year");
  const { hash } = useLocation();
  const isArriving = useIsArriving();

  const weeks = useVolumeTrend("week");
  const months = useVolumeTrend("month");
  const fitness = useObjectiveFitnessTrend();
  const pace = useEasyPaceTrend();
  const intensity = useIntensityTrend();
  const form = useFormTrend();
  const weight = useWeightEconomyCoupling();
  const activities = useActivities();

  const first = weeks.data?.[0]?.bucket ?? null;
  const axis = useMemo(
    () => monthAxis(period, today, first),
    [period, today, first],
  );
  const durability = useDurabilityTrend(daysBetween(axis.from, today));
  const longRuns = (durability.data?.activities ?? []).filter((run) =>
    onAxis(axis, run.activity_date.slice(0, 10)),
  );

  // A link to the form section lands before the page has its height, and
  // the section is not shown while the parts above it are still coming.
  const hasForm = form.data !== undefined && !isArriving;
  useEffect(() => {
    if (hasForm && hash === "#form") {
      document.getElementById("form")?.scrollIntoView?.();
    }
  }, [hasForm, hash]);

  const curve = fitness.data?.objective_curve ?? [];
  const paces = monthlyPaces(pace.data ?? []);
  const latestPace = paces.at(-1);
  const earlierPaces = [
    { word: "半年前", back: 6 },
    { word: "1年前", back: 12 },
  ].flatMap(({ word, back }) => {
    const then =
      latestPace == null
        ? null
        : paceMonthsBefore(paces, latestPace.month, back);
    return then == null ? [] : [`${word}は${formatPaceValue(then.pace)}`];
  });
  const vdotMove = isExpired(curve, today)
    ? null
    : vdotChange(curve, FOUR_WEEKS);
  const runs = activities.data ?? [];
  const races = raceNames(runs);

  const isRead =
    !fitness.isPending && !pace.isPending && !activities.isPending;
  const moved = [
    paceSentence(pace.data ?? []),
    axis.byYear ? fastestMonthSentence(pace.data ?? []) : "",
    fourWeekSentence(
      vdotMove,
      easyPaceChange(pace.data ?? [], today, FOUR_WEEKS),
    ),
  ].join("");
  const race = raceSentence(runs);

  const training = trainingSentence({
    axis,
    weeks: volumeWeeks(weeks.data ?? [], today),
    km: columnKm(months.data ?? [], axis),
    bars: zoneBars(intensity.data ?? [], axis),
  });
  const fade = fadeSentence(longRuns, races, axis.today);
  const body = weightSentence(weight.data ?? null);

  return (
    <>
      <div className="nx-topline">
        <DateHeading>{PERIOD_NAMES[period]}</DateHeading>
        <Periods value={period} onChange={setPeriod} />
      </div>
      <Leads
        items={[
          {
            label: "心拍140のペース",
            value: latestPace == null ? null : formatPaceValue(latestPace.pace),
            notes:
              latestPace == null
                ? []
                : [
                    `${columnName(latestPace.month)}の真ん中の値`,
                    ...earlierPaces,
                  ],
          },
          {
            label: "VDOT",
            value: isExpired(curve, today)
              ? null
              : (curve[curve.length - 1]?.vdot.toFixed(1) ?? null),
            notes: [
              "直近90日の最高",
              ...(vdotMove == null
                ? []
                : [`4週前は${vdotMove.from.toFixed(1)}`]),
            ],
          },
        ]}
      />
      {isRead && (
        <Prose>
          {moved !== ""
            ? moved
            : fitness.error == null && pace.error == null
              ? "前と比べられるだけの記録が、まだありません。"
              : "前と比べるための記録を読み込めませんでした。"}
        </Prose>
      )}
      {race !== "" && <Prose>{race}</Prose>}
      <CoachNote />

      <PerformanceFigure
        axis={axis}
        pace={pace}
        fitness={fitness}
        weeks={weeks}
        months={months}
        intensity={intensity}
        longRuns={{
          data: durability.data?.activities,
          error: durability.error,
          refetch: durability.refetch,
        }}
        runDates={runs.map((run) => run.activity_date)}
        races={races}
      />
      <Caption>
        {captionText({
          axis,
          hasReference: longRuns.some(isReference),
          hasLongRuns: longRuns.length > 0,
          hasOngoing: distanceBars(weeks.data ?? [], months.data ?? [], axis).some(
            (bar) => bar.ongoing && bar.km > 0,
          ),
        })}
      </Caption>

      {(training !== "" || fade !== "" || body !== "") && (
        <Section title="練習と持久力">
          {training !== "" && <Prose>{training}</Prose>}
          {fade !== "" && <Prose>{fade}</Prose>}
          {body !== "" && <Prose>{body}</Prose>}
        </Section>
      )}

      <Section id="form" title="走り方">
        <Loaded label="走り方" query={form}>
          {(data) => {
            // A run whose sensor is unknown fits neither panel.
            const shown = data.filter(
              (run) => onAxis(axis, run.date) && run.dynamics_source != null,
            );
            return shown.length === 0 ? (
              <Prose>この期間のフォームの記録がありません。</Prose>
            ) : (
              <>
                <Prose>
                  0は、そのペースでのいつもの値です。{formSentence(shown, axis.today)}
                </Prose>
                <FormFigure runs={shown} today={axis.today} />
                <Caption>{formCaption(shown)}</Caption>
              </>
            );
          }}
        </Loaded>
      </Section>

      <Section title="さらに詳しく">
        <div className="nx-details">
          <Detail
            title={
              first == null
                ? "月ごとの距離"
                : `${first.slice(0, 4)}年からの月ごとの距離`
            }
          >
            <MonthlyDistance today={today} />
          </Detail>
          <Detail title="週の距離と4週の平均">
            <Loaded label="週の距離" query={weeks}>
              {(data) => <WeeklyDistance data={data} axis={axis} />}
            </Loaded>
          </Detail>
          <Detail title="暑さの影響">
            <Heat axis={axis} />
          </Detail>
          <Detail title="乳酸閾値とクリティカルスピード">
            <Thresholds />
          </Detail>
          <Detail title="心拍ゾーンごとの時間">
            <Loaded label="心拍ゾーンごとの時間" query={intensity}>
              {(data) => <Zones data={data} axis={axis} />}
            </Loaded>
          </Detail>
          <Detail title="長いランの後半の接地時間">
            <Loaded label="長いラン" query={durability}>
              {(data) => <ContactFade runs={data.activities} axis={axis} />}
            </Loaded>
          </Detail>
        </div>
      </Section>
    </>
  );
}
