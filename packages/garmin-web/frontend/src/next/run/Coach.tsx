import MarkdownText from "../../components/report/MarkdownText";
import type {
  GroundedPoint,
  RunMoment,
  RunNote,
  SectionVersion,
} from "../../types";
import { formatDateTime } from "../../utils/format";
import { splitLead } from "../../utils/leadSentence";
import { Prose } from "../parts";

function Words({ points }: { points: GroundedPoint[] }) {
  return points.length === 0 ? null : (
    <Prose>
      <MarkdownText inline>
        {points.map(({ text }) => text).join("")}
      </MarkdownText>
    </Prose>
  );
}

/** The coach's note after the part that opens the page. */
export function CoachNote({
  note,
  storyTold,
}: {
  note: RunNote;
  /** The whole story opened the page, not its first sentence alone. */
  storyTold: boolean;
}) {
  const body = storyTold ? "" : splitLead(note.story).body;
  return (
    <>
      {body !== "" && (
        <Prose>
          <MarkdownText inline>{body}</MarkdownText>
        </Prose>
      )}
      <Words points={note.good_points} />
      <Words points={note.growth_points} />
      {note.next_challenge !== "" && (
        <Prose>
          <strong className="nx-strong">
            <MarkdownText inline>{note.next_challenge}</MarkdownText>
          </strong>
        </Prose>
      )}
      {note.question != null && note.question !== "" && (
        <Prose>
          <MarkdownText inline>{note.question}</MarkdownText>
        </Prose>
      )}
    </>
  );
}

/** Which writing of the note is shown; only once it was written twice. */
export function Versions({
  versions,
  runId,
  onChange,
}: {
  versions: SectionVersion[];
  /** null = the latest. */
  runId: number | null;
  onChange: (runId: number | null) => void;
}) {
  if (versions.length < 2) {
    return null;
  }
  const latest = versions[0].run_id;
  return (
    <label className="nx-muted nx-versions">
      {runId == null ? "書いた日時 " : "前に書いたもの "}
      <select
        className="nx-select"
        value={runId ?? latest}
        onChange={(event) => {
          const picked = Number(event.target.value);
          onChange(picked === latest ? null : picked);
        }}
      >
        {versions.map(({ run_id: id, created_at: at }) => (
          <option key={id} value={id}>
            {formatDateTime(at)}
            {id === latest ? "（最新）" : ""}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The run scene by scene, in the coach's words. */
export function Scenes({
  moments,
  textOf,
}: {
  moments: RunMoment[];
  textOf: Map<string, string>;
}) {
  return (
    <dl className="nx-scenes">
      {moments.map((moment) => (
        <div key={moment.id} className="nx-scene">
          <dt>
            {moment.label_ja.split(/(?=（)/).map((part) => (
              <span key={part} className="nx-whole">
                {part}
              </span>
            ))}
          </dt>
          <dd>
            {moment.policy?.verdict === "concern" && (
              <strong className="nx-strong">気になる所。</strong>
            )}
            <MarkdownText inline>{textOf.get(moment.id) ?? ""}</MarkdownText>
          </dd>
        </div>
      ))}
    </dl>
  );
}
