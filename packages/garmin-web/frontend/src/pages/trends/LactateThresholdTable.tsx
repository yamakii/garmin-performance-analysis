import type { LactateThresholdPoint } from "../../api/trends";
import { formatDate, formatPace } from "../../utils/format";
import { BlockEmpty, BlockNote } from "./blockShell";

/** Estimates shown: the older ones say nothing about today's threshold. */
const ROWS = 6;

/**
 * 乳酸閾値: the watch's estimates, newest first. They come a few times a year
 * and stay attached to every run after them, so the repeats are dropped and
 * the rest is a short table rather than a line.
 */
export default function LactateThresholdTable({
  data,
}: {
  data: LactateThresholdPoint[];
}) {
  // Keyed rather than compared with the row before: two estimates of one day
  // arrive interleaved.
  const distinct = new Map(
    data.map((p) => [`${p.date}-${p.heart_rate}-${p.speed_mps}`, p]),
  );
  const estimates = [...distinct.entries()]
    .slice(-ROWS)
    .reverse();
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-[15px] font-bold text-ink">乳酸閾値（Garminの推定）</h3>
      {estimates.length === 0 ? (
        <BlockEmpty message="推定の記録がありません" />
      ) : (
        <table className="w-full font-mono text-sm">
          <thead>
            <tr className="border-b border-ink text-left text-xs text-ink-muted">
              {["推定した日", "心拍", "ペース"].map((name) => (
                <th key={name} scope="col" className="py-2 font-medium">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {estimates.map(([key, p]) => (
              <tr key={key} className="border-b border-hairline">
                <td className="py-2">{formatDate(p.date)}</td>
                <td className="py-2">{p.heart_rate ?? "—"}</td>
                <td className="py-2">
                  {p.speed_mps != null && p.speed_mps > 0
                    ? formatPace(1000 / p.speed_mps)
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <BlockNote>1時間ほど保てる強度の目安です。</BlockNote>
    </div>
  );
}
