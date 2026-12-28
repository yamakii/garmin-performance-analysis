import type { AcwrTrend } from "../types";

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status}`);
  }
  return (await response.json()) as T;
}

export function fetchTrainingLoad(lookbackWeeks = 12): Promise<AcwrTrend> {
  return fetchJson(`/api/training-load?lookback_weeks=${lookbackWeeks}`);
}

/** The load one day was left with; nulls before the first run (#1897). */
export interface DailyLoad {
  date: string;
  acwr: number | null;
  acute_load_7d: number | null;
}

export function fetchDailyLoad(
  endDate: string,
  days: number,
): Promise<DailyLoad[]> {
  return fetchJson(
    `/api/training-load/daily?end_date=${encodeURIComponent(endDate)}&days=${days}`,
  );
}
