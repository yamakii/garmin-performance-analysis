import { useMemo } from "react";
import type { JSX } from "react";
import { useRacePredictionHistory } from "../../api/hooks";
import ChartKey from "../../components/ChartKey";
import EChart from "../../components/EChart";
import SectionBlock from "../../components/SectionBlock";
import { COMPARE_COLOR, INK_COLOR } from "../../components/chartTheme";
import type { RacePredictionHistory } from "../../types";
import { BlockLead, CHART_HEIGHT } from "../trends/blockShell";
import { BEST_EFFORT_DAYS } from "../trends/performanceSeries";
import { daysUntil } from "../../utils/race";
import { buildPredictionChartOption, needsSlope } from "./predictionChartOption";

/** "4分34秒" */
function minutesText(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}分${String(whole % 60).padStart(2, "0")}秒`;
}

/**
 * Where the latest prediction stands. Nothing without a target, nor once the
 * run behind it is too old to speak for today: the top of the page then
 * predicts from another source, and the two gaps would disagree.
 */
function PredictionLead({
  history,
}: {
  history: RacePredictionHistory;
}): JSX.Element | null {
  const latest = history.series[history.series.length - 1];
  const target = history.goal?.target_time_seconds;
  if (latest == null || target == null) {
    return null;
  }
  const ageDays = -(daysUntil(latest.date) ?? 0);
  if (ageDays > BEST_EFFORT_DAYS) {
    return null;
  }
  const behind = latest.predicted_time_seconds - target;
  return (
    <BlockLead>
      いまの予測は、目標
      {behind === 0 ? (
        "と同じです。"
      ) : (
        <>
          より{" "}
          <strong className="text-ink">{minutesText(Math.abs(behind))}</strong>{" "}
          {behind < 0 ? "速い" : "遅い"}です。
        </>
      )}
    </BlockLead>
  );
}

/**
 * "予測の推移": how the predicted goal-race time has moved, against the target
 * and race day (Issue #1133).
 *
 * Supplementary to the rest of the page: a failed fetch, an athlete with no
 * goal and a database with no fitness history all render nothing at all rather
 * than an error or an empty frame — the section simply is not there.
 */
export default function PredictionChart(): JSX.Element | null {
  const { data } = useRacePredictionHistory();
  const option = useMemo(
    () => (data != null ? buildPredictionChartOption(data) : null),
    [data],
  );

  if (data == null || option == null) {
    return null;
  }

  return (
    <SectionBlock
      title="予測の推移"
      note={
        data.source === "objective"
          ? "客観VDOT換算 · 直近1年"
          : "Garmin VO2max 換算 · 直近1年"
      }
      noteMono
    >
      <div className="flex flex-col gap-3">
        <PredictionLead history={data} />
        <ChartKey
          items={[
            { mark: "line", color: INK_COLOR, label: "予測タイム（下が速い）" },
            ...(needsSlope(data)
              ? [
                  {
                    mark: "line" as const,
                    color: COMPARE_COLOR,
                    label: "目標に届くのに必要な縮め方",
                  },
                ]
              : []),
          ]}
        />
        <EChart
          option={option}
          ariaLabel="レース予測タイムの推移グラフ"
          height={CHART_HEIGHT}
        />
      </div>
    </SectionBlock>
  );
}
