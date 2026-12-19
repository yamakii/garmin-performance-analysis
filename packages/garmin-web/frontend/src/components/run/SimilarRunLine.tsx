import type { JSX } from "react";
import { Link } from "react-router-dom";
import type { SimilarRun } from "../../types";
import { shortDate } from "../../utils/planLabels";
import { similarRunParts } from "../../utils/runHeader";

/**
 * "前回の同じくらいのラン 10/25 の 16.7km より、心拍はほぼ同じで 1kmあたり25秒
 * 速い（気温は8℃低い）" — one sentence, with a way to that run (#1766).
 *
 * The line it replaces listed four deltas against the last run of the same
 * type, whatever its distance, and left the reader to weigh them. Uncoloured:
 * whether faster is good depends on what the run was for.
 */
export default function SimilarRunLine({
  similar,
}: {
  similar: SimilarRun | null;
}): JSX.Element | null {
  const parts = similar == null ? null : similarRunParts(similar);
  if (similar == null || parts == null) {
    return null;
  }
  const join = parts.hr === "心拍はほぼ同じ" ? "で " : "、";
  return (
    <p
      data-testid="similar-run"
      className="text-sm leading-[1.7] text-ink-soft"
    >
      前回の同じくらいのラン{" "}
      <Link to={`/activities/${similar.activity_id}`}>
        {shortDate(similar.activity_date)} の{" "}
        {Math.round(similar.distance_km * 10) / 10}km
      </Link>{" "}
      より、
      {parts.hr != null && `${parts.hr}${join}`}
      <strong className="text-ink">{parts.pace}</strong>
      {parts.temp != null && `（${parts.temp}）`}
    </p>
  );
}
