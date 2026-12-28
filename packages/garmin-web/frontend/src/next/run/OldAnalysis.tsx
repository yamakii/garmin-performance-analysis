import MarkdownText from "../../components/report/MarkdownText";
import type { SectionsResponse } from "../../types";
import { humanizeKey } from "../../utils/format";
import { Fold } from "../parts";
import { passages } from "./oldPassages";

/** The sections written before the coach's note, in reading order (#1247). */
const SECTIONS: { type: string; title: string }[] = [
  { type: "summary", title: "総合評価" },
  { type: "split", title: "スプリット" },
  { type: "phase", title: "フェーズ" },
  { type: "efficiency", title: "効率" },
  { type: "environment", title: "環境" },
];

/** 以前の分析: kept to be read, closed, without its grades. */
export default function OldAnalysis({
  sections,
}: {
  sections: SectionsResponse;
}) {
  const known = SECTIONS.map(({ type }) => type);
  const all = [
    ...SECTIONS,
    ...Object.keys(sections)
      .filter((type) => type !== "run_note" && !known.includes(type))
      .map((type) => ({ type, title: humanizeKey(type) })),
  ].flatMap(({ type, title }) => {
    const data = sections[type]?.data;
    const texts = data == null ? [] : passages(data);
    return texts.length === 0 ? [] : [{ type, title, texts }];
  });
  if (all.length === 0) {
    return null;
  }
  return (
    <Fold title="以前の分析（旧形式）">
      {all.map(({ type, title, texts }) => (
        <div key={type}>
          <h3>{title}</h3>
          {texts.map(({ key, name, text }) => (
            <div key={key} className="nx-old">
              {name != null && <p className="nx-muted">{name}</p>}
              <MarkdownText className="nx-old-text">{text}</MarkdownText>
            </div>
          ))}
        </div>
      ))}
    </Fold>
  );
}
