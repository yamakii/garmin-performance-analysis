import { formatSigned } from "../utils/formatNumber";

/** "+1.2" / "−0.4" / "±0.0", with a real minus sign as wide as the plus. */
export function signed(value: number, decimals = 1): string {
  return formatSigned(value, decimals).replace(/^-/, "−");
}
