import type { PrescriptionStructure } from "../../types";
import { sessionStepLines } from "../../utils/sessionSteps";
import { mainSteps, sessionBar } from "./sessions";

function Swatch({ main }: { main: boolean }) {
  return (
    <svg className="nx-swatch" viewBox="0 0 9 9" aria-hidden="true">
      <rect
        x={1}
        y={1}
        width={7}
        height={7}
        className={main ? "nx-bar-main" : "nx-bar-ahead"}
      />
    </svg>
  );
}

/**
 * What a session is made of: its steps to scale, then one line each. Filled is
 * what the session is run for. Nothing for a session of a single step, whose
 * name already says everything.
 */
export default function SessionSteps({
  structure,
}: {
  structure: PrescriptionStructure | null;
}) {
  const lines = sessionStepLines(structure);
  if (structure == null || lines.length === 0) {
    return null;
  }
  const bar = sessionBar(structure);
  const main = mainSteps(structure);
  return (
    <div className="nx-session">
      {bar != null && (
        <svg
          className="nx-session-bar"
          viewBox="0 0 100 10"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {bar.map((part) => (
            <rect
              key={part.start}
              x={part.start + 0.25}
              y={1}
              width={Math.max(0.5, part.length - 0.5)}
              height={8}
              className={part.main ? "nx-bar-main" : "nx-bar-ahead"}
            />
          ))}
        </svg>
      )}
      <ul aria-label="段取り">
        {lines.map((line, index) => (
          // A session may hold the same step twice; its place tells them apart.
          // eslint-disable-next-line react-x/no-array-index-key
          <li key={`${index}:${line.name}`}>
            <Swatch main={main[index]} />
            <span className="nx-session-name">{line.name}</span>
            <strong>{line.amount}</strong>
            <span>{line.detail.replaceAll(" · ", "、")}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
