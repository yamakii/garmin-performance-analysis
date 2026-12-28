/** Lengths, gaps and paces in the words the run page prints. */

const pad = (value: number) => String(value).padStart(2, "0");

/** "1時間02分03秒" / "2分05秒" / "45秒" */
export function durationWords(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  if (hours > 0) {
    return `${hours}時間${pad(minutes)}分${pad(rest)}秒`;
  }
  return minutes > 0 ? `${minutes}分${pad(rest)}秒` : `${rest}秒`;
}

/** "2:05" / "1:04:30", minutes unpadded; for a column. */
export function clock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(total % 60)}`
    : `${minutes}:${pad(total % 60)}`;
}

/** "5:00"; "–" when there is no pace. */
export function paceText(secondsPerKm: number | null): string {
  return secondsPerKm == null || secondsPerKm <= 0 ? "–" : clock(secondsPerKm);
}

export function wholeText(value: number | null): string {
  return value == null ? "–" : String(Math.round(value));
}

/** "10" / "5.2", for a distance in a sentence. */
export function kmText(km: number): string {
  return String(Math.round(km * 10) / 10);
}
