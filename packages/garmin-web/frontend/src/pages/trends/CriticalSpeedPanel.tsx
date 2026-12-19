import type { CriticalSpeedPoint } from "../../api/trends";
import { formatPace } from "../../utils/format";
import { BlockEmpty, BlockNote } from "./blockShell";

/** Quarters shown, newest first. */
const ROWS = 6;

/** クリティカルスピード: one fitted pace per quarter, with how well it fits. */
export default function CriticalSpeedPanel({
  data,
}: {
  data: CriticalSpeedPoint[];
}) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-[15px] font-bold text-ink">クリティカルスピード</h3>
      {data.length === 0 ? (
        <BlockEmpty message="データがありません" />
      ) : (
        <table className="w-full font-mono text-sm">
          <thead>
            <tr className="border-b border-ink text-left text-xs text-ink-muted">
              {["四半期", "ペース", "R²", "区間の数"].map((name) => (
                <th key={name} scope="col" className="py-2 font-medium">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data
              .slice(-ROWS)
              .reverse()
              .map((row) => (
                <tr key={row.quarter} className="border-b border-hairline">
                  <td className="py-2">{row.quarter}</td>
                  <td className="py-2">{formatPace(row.cs_pace_sec_per_km)}</td>
                  <td className="py-2">{row.r_squared.toFixed(4)}</td>
                  <td className="py-2">{row.n}</td>
                </tr>
              ))}
          </tbody>
        </table>
      )}
      <BlockNote>
        各四半期の速い区間（2・5・10km）から計算した、閾値に近いペースの目安です。短い全力走が無いので、無酸素の能力は分かりません。
      </BlockNote>
    </div>
  );
}
