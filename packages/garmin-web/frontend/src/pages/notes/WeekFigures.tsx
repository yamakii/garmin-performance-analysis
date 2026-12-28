import { useMornings, useVolumeTrend } from "../../api/hooks";
import type { NarratedWeek } from "../../api/trends";
import QueryBoundary from "../../components/QueryBoundary";
import SectionBlock from "../../components/SectionBlock";
import MorningsChart from "./MorningsChart";
import { Prose } from "./Prose";
import WeekDistanceChart from "./WeekDistanceChart";

interface FigureProps {
  week: NarratedWeek;
  /** What the coach reads from the figure, above it. */
  comment?: string;
}

/** The week's mornings, drawn from the records and not by the coach. */
export function MorningsSection({ week, comment }: FigureProps) {
  const mornings = useMornings(week.period_start, week.period_end);
  return (
    <SectionBlock title="朝の回復" stacked>
      {comment != null && <Prose className="mb-3">{comment}</Prose>}
      <QueryBoundary label="朝の回復" query={mornings}>
        {(data) => <MorningsChart mornings={data} week={week} />}
      </QueryBoundary>
    </SectionBlock>
  );
}

/** The week's distance beside the weeks before it, drawn from the records. */
export function WeekDistanceSection({ week, comment }: FigureProps) {
  const volume = useVolumeTrend("week");
  return (
    <SectionBlock title="週の距離" stacked>
      {comment != null && <Prose className="mb-3">{comment}</Prose>}
      <QueryBoundary label="週の距離" query={volume}>
        {(data) => <WeekDistanceChart data={data} week={week} />}
      </QueryBoundary>
    </SectionBlock>
  );
}
