import type { RunFlowStep } from "../../types";
import { againstBand, type PaceBand } from "./sets";
import { clock, paceText, wholeText } from "./words";

/** The session step by step: the reps stand out, the jogs step back. */
export default function SetTable({
  steps,
  bands,
}: {
  steps: RunFlowStep[];
  bands: Map<string, PaceBand>;
}) {
  const hasTarget = bands.size > 0;
  return (
    <table className="nx-sets" aria-label="区間ごとの時間・距離・ペース・心拍">
      <thead>
        <tr>
          <th scope="col">区間</th>
          <th scope="col">時間</th>
          <th scope="col">km</th>
          <th scope="col">ペース</th>
          {hasTarget && <th scope="col">目標と</th>}
          <th scope="col">心拍</th>
          <th scope="col">最高</th>
        </tr>
      </thead>
      <tbody>
        {steps.map((step) => {
          const isRep = step.rep_no != null;
          const band = bands.get(step.id);
          return (
            <tr
              key={step.id}
              className={isRep ? "nx-sets-rep" : "nx-sets-between"}
            >
              <th scope="row">
                {step.role === "recovery" ? "つなぎ" : step.short_ja}
              </th>
              <td>{clock(step.duration_s)}</td>
              <td>{step.distance_km.toFixed(2)}</td>
              <td className={isRep ? "nx-sets-pace" : undefined}>
                {paceText(step.pace_s_per_km)}
              </td>
              {hasTarget && (
                <td className="nx-muted">
                  {band != null && step.pace_s_per_km != null
                    ? againstBand(step.pace_s_per_km, band)
                    : ""}
                </td>
              )}
              <td>{wholeText(step.avg_hr)}</td>
              <td>{wholeText(step.max_hr)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
