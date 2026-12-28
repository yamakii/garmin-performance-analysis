import {
  useGoal,
  useObjectiveFitnessTrend,
  useRacePredictionHistory,
  useRaceReadiness,
  useTrainingBlocks,
} from "../../api/hooks";
import { usePageTitle } from "../../hooks/usePageTitle";
import type {
  GoalRace,
  GoalResponse,
  RaceReadiness,
  SeasonRetrospective,
  TrainingBlockDetail,
} from "../../types";
import { parseFocusNotes } from "../../utils/focusNotes";
import { toIsoDate } from "../../utils/format";
import { phaseLabel } from "../../utils/planLabels";
import { daysBetween, longDate, shortDate } from "../dates";
import {
  Caption,
  DateHeading,
  Failed,
  Fold,
  Leads,
  Loaded,
  LongText,
  NextLink,
  Prose,
  Section,
  Statement,
  Waiting,
} from "../parts";
import { cutText } from "../text";
import PredictionFigure from "./PredictionFigure";
import { lastRise } from "./predictionSeries";
import {
  clock,
  daysTo,
  distanceName,
  gapToTarget,
  historyOf,
  isCancelled,
  isOver,
  isSameRace,
  largeClock,
  pageRace,
  predictedSeconds,
  predictionSource,
  raceRunOn,
  resultOf,
  type PredictionSource,
} from "./race";
import Races from "./Races";
import Rules from "./Rules";

const REGISTER = "Claudeで /set-goal と書くと登録できます。";
const REGISTER_RACE = `目標のレースは、${REGISTER}`;

/** Longest opening of the aim that sits with the large numbers, in characters. */
const AIM_LIMIT = 60;

/** The race, its day and how far off it is. */
function headingText(race: GoalRace, today: string): string {
  const days = daysTo(race, today);
  const when =
    days == null
      ? "日程未定"
      : days === 0
        ? "今日"
        : days > 0
          ? `あと${days}日`
          : `${-days}日前`;
  return [
    race.race_name ?? "名前のないレース",
    ...(race.race_date == null ? [] : [longDate(race.race_date)]),
    when,
  ].join("　");
}

/** Where the prediction comes from, short enough to sit under the number. */
function sourceNote(
  vdotSource: RaceReadiness["vdot_source"],
  source: PredictionSource | null,
  goals: GoalRace[],
): string {
  if (vdotSource === "garmin_vo2max") {
    return "GarminのVO2maxから換算";
  }
  if (source == null) {
    return "直近90日でいちばん速い走りから換算";
  }
  if (source.date == null) {
    return `直近90日でいちばん速い${source.km}km区間から換算`;
  }
  const day = longDate(source.date);
  const race = raceRunOn(goals, source);
  if (race?.race_name == null) {
    return `${day}のランの${source.km}km区間から換算`;
  }
  const whole = (race.distance_km ?? 0) <= source.km * 1.05;
  return `${day}の${race.race_name}${whole ? "" : `の${source.km}km区間`}から換算`;
}

/** The run behind one day of the figure, for the line above it. */
function shortSource(source: PredictionSource | null): string {
  if (source == null) {
    return "";
  }
  const day = source.date == null ? "" : `${shortDate(source.date)}の`;
  return `${day}${source.km}km区間から`;
}

/** What the number rests on and what it leaves out. */
function limitsText(
  raceKm: number | null,
  readiness: RaceReadiness,
  source: PredictionSource | null,
): string {
  const conditions = "当日の気温や坂、風は入っていません。";
  if (readiness.vdot_source === "garmin_vo2max") {
    return `走りの記録からは計算できないため、GarminのVO2maxを換算しています。実際の走りから計算した値より速く出やすい数字です。${conditions}`;
  }
  const basis = "予測は、直近90日でいちばん速かった走りを換算した値です。";
  return source != null &&
    raceKm != null &&
    raceKm > source.km * 1.05
    ? `${basis}${source.km}kmより先の脚の持ちと、${conditions}`
    : `${basis}${conditions}`;
}

/** The same fitness over the distances the race is not run over. */
function otherDistances(readiness: RaceReadiness, raceKm: number | null): string {
  const { half, full, race_10k: ten, race_5k: five } = readiness.predicted_times;
  const own = distanceName(raceKm);
  const times = [
    { name: "フル", seconds: full },
    { name: "ハーフ", seconds: half },
    { name: "10km", seconds: ten },
    { name: "5km", seconds: five },
  ].filter(({ name, seconds }) => seconds != null && name !== own);
  const vdot = readiness.current_vdot;
  return [
    ...(times.length > 0
      ? [
          `同じ走力なら、${times.map(({ name, seconds }) => `${name}は${clock(seconds ?? 0)}`).join("、")}の換算です。`,
        ]
      : []),
    ...(vdot != null ? [`VDOTは${vdot.toFixed(1)}。`] : []),
  ].join("");
}

/** The race has been run: its time, against the target it was run for. */
function Result({ race, today }: { race: GoalRace; today: string }) {
  const time = resultOf(race);
  const target = race.target_time_seconds;
  const gap =
    time != null && target != null ? gapToTarget(time.seconds, target) : null;
  return (
    <>
      <DateHeading>{headingText(race, today)}</DateHeading>
      {time != null && (
        <Leads
          items={[
            {
              label: "記録",
              ...largeClock(time.seconds),
              notes: time.mark != null ? [MARK_NOTES[time.mark]] : [],
            },
          ]}
        />
      )}
      <Statement>
        {isCancelled(race)
          ? "出走しませんでした"
          : time == null
            ? "記録はまだありません"
            : gap == null
              ? "タイムの目標なしで走りました"
              : `${gap.lead}${gap.text}`}
      </Statement>
    </>
  );
}

const MARK_NOTES = {
  速報: "ネットタイムの速報",
  グロス: "グロスタイム",
  発表: "大会が発表したタイム",
  時計: "時計のタイム。公式の記録はまだありません",
};

/** Large numbers first: the prediction, then how far it is from the target. */
function Outlook({
  race,
  goals,
  today,
  aim,
}: {
  race: GoalRace | null;
  /** The opening of the coach's aim; "" for none. */
  aim: string;
  goals: GoalRace[];
  today: string;
}) {
  const query = useRaceReadiness();
  const curve = useObjectiveFitnessTrend();
  const heading = (
    <DateHeading>
      {race == null ? "目標のレースはまだありません" : headingText(race, today)}
    </DateHeading>
  );
  const target = race?.target_time_seconds ?? null;
  const targetLead = target != null && (
    <Leads items={[{ label: "目標", ...largeClock(target) }]} />
  );
  if (query.error != null) {
    return (
      <>
        {heading}
        {targetLead}
        <Failed label="予測" onRetry={() => void query.refetch()} />
        {aim !== "" && <Prose>{aim}</Prose>}
      </>
    );
  }
  // The numbers wait for the run behind them; without it they still stand.
  if (query.data === undefined || curve.isPending) {
    return (
      <>
        {heading}
        <Waiting />
      </>
    );
  }
  const readiness = query.data;
  const seconds =
    race == null
      ? (readiness.predicted_times.full ?? null)
      : predictedSeconds(race, readiness);
  if (seconds == null) {
    return (
      <>
        {heading}
        {targetLead}
        <Statement>予測はまだ出せません</Statement>
        <Prose>
          {readiness.current_vdot == null
            ? "換算のもとになる最近のランの記録が足りません。"
            : race?.distance_km == null
              ? "レースの距離が登録されていません。"
              : `${distanceName(race.distance_km)}への換算には対応していません。`}
        </Prose>
        {aim !== "" && <Prose>{aim}</Prose>}
      </>
    );
  }
  const source =
    readiness.vdot_source === "objective"
      ? predictionSource(curve.data?.objective_curve ?? [])
      : null;
  const gap = target == null ? null : gapToTarget(seconds, target);
  // Without a race the page shows a marathon.
  const km = race == null ? 42.195 : race.distance_km;
  return (
    <>
      {heading}
      <Leads
        items={[
          {
            label: race == null ? "いまフルを走るなら" : "いまの予測",
            ...largeClock(seconds),
            notes: [sourceNote(readiness.vdot_source, source, goals)],
          },
        ]}
      />
      {race != null && (
        <Statement>
          {gap == null ? (
            "目標タイムは決めていません"
          ) : (
            <>
              {gap.lead}
              <span className={gap.behind ? "nx-out" : undefined}>
                {gap.text}
              </span>
            </>
          )}
        </Statement>
      )}
      <Prose>{limitsText(km, readiness, source)}</Prose>
      {aim !== "" && <Prose>{aim}</Prose>}
      <Caption>{otherDistances(readiness, km)}</Caption>
    </>
  );
}

function Prediction({
  race,
  goals,
  today,
}: {
  race: GoalRace;
  goals: GoalRace[];
  today: string;
}) {
  const query = useRacePredictionHistory();
  const curve = useObjectiveFitnessTrend();
  return (
    <Loaded label="予測の推移" query={query}>
      {(history) => {
        const series = historyOf(race, history);
        if (series.length < 2) {
          return (
            <Caption>
              {isSameRace(race, history.goal)
                ? "予測の推移は、走りの記録がたまると出ます。"
                : "予測の推移は、進行中の目標のうち、最後に登録したレースの分だけ出ます。"}
            </Caption>
          );
        }
        const last = series[series.length - 1].date;
        const sourceUpTo = (day: string) =>
          predictionSource(
            (curve.data?.objective_curve ?? []).filter(({ date }) => date <= day),
          );
        const source = sourceUpTo(last);
        const setBy =
          history.source === "objective" &&
          source != null &&
          source.date === series[lastRise(series) ?? 0].date
            ? (raceRunOn(goals, source)?.race_name ?? null)
            : null;
        const over = isOver(race, today);
        return (
          <>
            <PredictionFigure
              race={race}
              series={series}
              today={today}
              setBy={setBy}
              over={over}
              sourceOn={(date) =>
                history.source === "objective"
                  ? shortSource(sourceUpTo(date))
                  : "VO2maxから"
              }
            />
            <Caption>
              {over && "黒い線はレースの前の日までの予測です。"}
              {over && resultOf(race) != null && "青い点は記録です。"}
              {history.source === "objective"
                ? "その日までの90日でいちばん速い走りから計算しています。速く走らない時期が続くと、遅く出ます。"
                : "GarminのVO2maxから換算しています。実際の走りから計算した値より速く出やすい数字です。"}
              {!over &&
                race.target_time_seconds != null &&
                series[series.length - 1].predicted_time_seconds >
                  race.target_time_seconds &&
                "点線は、レースの日に目標へ届くまでの縮め方です。"}
            </Caption>
          </>
        );
      }}
    </Loaded>
  );
}

function BlockRow({
  block,
  today,
}: {
  block: TrainingBlockDetail & { start_date: string; end_date: string };
  today: string;
}) {
  const weeks = Math.ceil((daysBetween(block.start_date, block.end_date) + 1) / 7);
  const week = Math.floor(daysBetween(block.start_date, today) / 7) + 1;
  return (
    <tr>
      <th scope="row">
        {phaseLabel(block.phase)}期
        <small>
          {longDate(block.start_date)}–{longDate(block.end_date)}
          {block.title != null && <br />}
          {block.title}
        </small>
      </th>
      <td>{week >= 1 ? `いま${week}/${weeks}週目` : `${weeks}週間`}</td>
    </tr>
  );
}

/** The training blocks between today and the race. */
function Road({ race, today }: { race: GoalRace; today: string }) {
  const query = useTrainingBlocks();
  const day = race.race_date?.slice(0, 10);
  return (
    <Loaded label="本番までの期間" query={query}>
      {(blocks) => {
        const left = blocks
          .flatMap((block) => {
            const { start_date, end_date } = block;
            return start_date != null &&
              end_date != null &&
              end_date >= today &&
              (day == null || start_date <= day)
              ? [{ ...block, start_date, end_date }]
              : [];
          })
          .sort((a, b) => a.start_date.localeCompare(b.start_date));
        return left.length === 0 ? null : (
          <table className="nx-table">
            <tbody>
              {left.map((block) => (
                <BlockRow key={block.block_id} block={block} today={today} />
              ))}
            </tbody>
          </table>
        );
      }}
    </Loaded>
  );
}

function Season({ retro }: { retro: SeasonRetrospective }) {
  const day = (iso: string | null) =>
    iso == null ? "?" : `${iso.slice(0, 4)}年${longDate(iso)}`;
  const learnings = retro.key_learnings?.trim() ?? "";
  const story = retro.narrative?.trim() ?? "";
  return (
    <>
      <Caption>
        {retro.season_label ?? "名前のない期間"}
        <br />
        {day(retro.period_start)}–{day(retro.period_end)}
      </Caption>
      {learnings !== "" && <LongText text={learnings} />}
      {story !== "" &&
        (learnings === "" ? (
          <LongText text={story} />
        ) : (
          <Fold title="この期間にあったこと">
            <LongText text={story} />
          </Fold>
        ))}
    </>
  );
}

function Lessons({ seasons }: { seasons: SeasonRetrospective[] }) {
  const key = (retro: SeasonRetrospective) =>
    retro.period_end ?? retro.period_start ?? "";
  // The API returns them in the order they were saved.
  const [latest, ...older] = [...seasons].sort((a, b) =>
    key(b).localeCompare(key(a)),
  );
  return (
    <Section title="前の期間から学んだこと">
      {latest == null ? (
        <Prose>振り返りはまだありません。</Prose>
      ) : (
        <Season retro={latest} />
      )}
      {older.length > 0 && (
        <Fold title={`それより前の${older.length}つ`}>
          {older.map((retro) => (
            <Season key={retro.retro_id} retro={retro} />
          ))}
        </Fold>
      )}
    </Section>
  );
}

function GoalPage({ data, today }: { data: GoalResponse; today: string }) {
  const { profile, goals, retrospectives } = data;
  const race = pageRace(goals, today);
  const over = race != null && isOver(race, today);
  // The aim opens the page in the coach's words; the rest is the way there.
  // Once the race is run the result opens it, and the aim stays whole below.
  const whole = profile.current_focus?.trim() ?? "";
  const [aim, focus] = over ? ["", whole] : cutText(whole, AIM_LIMIT);
  const rules = parseFocusNotes(profile.focus_notes);
  const preamble = rules.filter(({ title }) => title == null);
  const raceNotes = parseFocusNotes(race?.notes ?? null);
  const updated = profile.updated_at;
  return (
    <>
      {race != null && over ? (
        <Result race={race} today={today} />
      ) : (
        <Outlook race={race} goals={goals} today={today} aim={aim} />
      )}
      {race == null && <Prose>{REGISTER_RACE}</Prose>}
      {race != null && <Prediction race={race} goals={goals} today={today} />}
      <Section
        title={race != null && !over ? "本番までの道のり" : "いまのねらい"}
        link={<NextLink to="/plan">計画</NextLink>}
      >
        {whole === "" && rules.length === 0 ? (
          <Prose>ねらいはまだ登録されていません。{race != null && REGISTER}</Prose>
        ) : (
          <>
            {focus !== "" && <LongText text={focus} />}
            {preamble.map(({ body }) => (
              <LongText key={body} text={body} />
            ))}
          </>
        )}
        {race != null && !over && <Road race={race} today={today} />}
        {updated != null && (
          <Caption>ねらいと決めごとは{longDate(updated)}に更新。</Caption>
        )}
      </Section>
      {raceNotes.map(({ title, body }) => (
        <Section key={title ?? ""} title={title ?? "このレースについて"}>
          <LongText text={body} />
        </Section>
      ))}
      <Rules sections={rules} />
      <Races
        races={goals.filter(({ goal_id: id }) => id !== race?.goal_id)}
        today={today}
      />
      <Lessons seasons={retrospectives} />
    </>
  );
}

/** 目標: will the target be reached, and what is kept until the race? */
export default function NextGoal({
  today = toIsoDate(new Date()),
}: {
  /** Injectable clock for tests. */
  today?: string;
}) {
  usePageTitle("目標");
  return (
    <Loaded label="目標" query={useGoal()}>
      {(data) => <GoalPage data={data} today={today} />}
    </Loaded>
  );
}
