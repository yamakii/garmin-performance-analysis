import type { FocusSection } from "../../utils/focusNotes";
import { Caption, Fold, LongText, Prose, Section } from "../parts";
import { chunks, sentences } from "../text";
import {
  isStructured,
  numberedNote,
  paceNote,
  weekNote,
} from "./notes";

function RuleBody({ body }: { body: string }) {
  const numbered = numberedNote(body);
  if (numbered != null) {
    return (
      <>
        {numbered.intro !== "" && <Prose>{numbered.intro}</Prose>}
        <ol className="nx-rules">
          {numbered.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      </>
    );
  }
  const paces = paceNote(body);
  if (paces != null) {
    return (
      <>
        <table className="nx-table">
          <tbody>
            {paces.rows.map(({ label, pace, note }) => (
              <tr key={`${label} ${pace}`}>
                <th scope="row">
                  {label}
                  {note !== "" && <small>{note}</small>}
                </th>
                <td>{pace}/km</td>
              </tr>
            ))}
          </tbody>
        </table>
        {paces.rest !== "" && <Caption>{paces.rest}</Caption>}
      </>
    );
  }
  const week = weekNote(body);
  if (week != null) {
    return (
      <>
        <ol className="nx-weekdays">
          {week.days.map(({ day, text, hard }) => (
            <li key={day}>
              <span>{day}</span>
              <span className={hard ? "nx-hard" : undefined}>
                {text === ""
                  ? "–"
                  : chunks(text).map((chunk) => <span key={chunk}>{chunk}</span>)}
              </span>
            </li>
          ))}
        </ol>
        {week.rest !== "" && <Caption>{week.rest}</Caption>}
      </>
    );
  }
  return <LongText text={body} />;
}

/**
 * What the coach's note asks to keep until the race. Sections written as a
 * list, as paces or as a week are drawn open; the others are one row each and
 * open in place. A note with none of those opens its first section.
 */
export default function Rules({ sections }: { sections: FocusSection[] }) {
  const titled = sections.filter((section) => section.title != null);
  const structured = titled.filter(isStructured);
  const open = structured.length > 0 ? structured : titled.slice(0, 1);
  const folded = titled.filter((section) => !open.includes(section));
  return (
    <>
      {open.map((section) => (
        <Section key={section.title} title={section.title ?? ""}>
          <RuleBody body={section.body} />
        </Section>
      ))}
      {folded.length > 0 && (
        <Section title="ほかの決めごと">
          {folded.map((section) => (
            <Fold
              key={section.title}
              title={section.title ?? ""}
              note={sentences(section.body)[0]}
            >
              <LongText text={section.body} />
            </Fold>
          ))}
        </Section>
      )}
    </>
  );
}
