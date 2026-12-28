/** Calendar days as ISO strings; worked out in UTC so a day never shifts. */

const DAY_MS = 86_400_000;
const WEEKDAYS = "日月火水木金土";

function utc(iso: string): number {
  return Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
}

export function addDays(iso: string, days: number): string {
  return new Date(utc(iso) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((utc(to) - utc(from)) / DAY_MS);
}

/** 0 = 日曜 */
export function weekday(iso: string): number {
  return new Date(utc(iso)).getUTCDay();
}

/** "月" */
export function weekdayName(iso: string): string {
  return WEEKDAYS[weekday(iso)];
}

/** "4月5日" */
export function longDate(iso: string): string {
  return `${Number(iso.slice(5, 7))}月${Number(iso.slice(8, 10))}日`;
}

/** "2026年4月5日" */
export function fullDate(iso: string): string {
  return `${Number(iso.slice(0, 4))}年${longDate(iso)}`;
}

/** "11/26" */
export function shortDate(iso: string): string {
  return `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
}
