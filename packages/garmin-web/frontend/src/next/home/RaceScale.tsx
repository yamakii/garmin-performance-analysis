import { formatTargetTime } from "../../utils/race";

/** Room beside the two marks, so that neither label leaves the figure. */
const LEAST_ROOM = 300;
const STEPS = [60, 300, 600, 900, 1800, 3600];

/** Predicted and target time on one scale of finish times. */
export default function RaceScale({
  predicted,
  target,
}: {
  predicted: number;
  target: number;
}) {
  const first = Math.min(predicted, target);
  const last = Math.max(predicted, target);
  const room = Math.max(LEAST_ROOM, (last - first) * 0.7);
  const low = Math.floor((first - room) / 300) * 300;
  const high = Math.ceil((last + room) / 300) * 300;
  const at = (seconds: number) =>
    `${Math.round(((seconds - low) / (high - low)) * 1000) / 10}%`;
  const step = STEPS.find((size) => (high - low) / size <= 4) ?? 7200;
  const ticks: number[] = [];
  for (let tick = Math.ceil(low / step) * step; tick <= high; tick += step) {
    ticks.push(tick);
  }
  // Each label runs away from the other mark, so the two never meet.
  const predictedAnchor = predicted <= target ? "end" : "start";
  const targetAnchor = predicted <= target ? "start" : "end";
  const aside = (anchor: string) => (anchor === "end" ? 5 : -5);
  return (
    <svg
      className="nx-scale"
      height={62}
      role="img"
      aria-label={`予測 ${formatTargetTime(predicted)}、目標 ${formatTargetTime(target)}`}
    >
      <line x1="0" x2="100%" y1={32} y2={32} className="nx-s-base" />
      {ticks.map((tick) => (
        <g key={tick}>
          <line x1={at(tick)} x2={at(tick)} y1={32} y2={37} className="nx-s-base" />
          <text
            x={at(tick)}
            y={53}
            textAnchor={
              tick === low ? "start" : tick === high ? "end" : "middle"
            }
            className="nx-t-label"
          >
            {formatTargetTime(tick).slice(0, -3)}
          </text>
        </g>
      ))}
      <circle cx={at(predicted)} cy={32} r={4} className="nx-f-ink" />
      <text
        x={at(predicted)}
        dx={aside(predictedAnchor)}
        y={17}
        textAnchor={predictedAnchor}
        className="nx-t-title"
      >
        予測 {formatTargetTime(predicted)}
      </text>
      <line
        x1={at(target)}
        x2={at(target)}
        y1={24}
        y2={40}
        className="nx-s-target"
      />
      <text
        x={at(target)}
        dx={aside(targetAnchor)}
        y={17}
        textAnchor={targetAnchor}
        className="nx-t-title nx-t-run"
      >
        目標 {formatTargetTime(target)}
      </text>
    </svg>
  );
}
