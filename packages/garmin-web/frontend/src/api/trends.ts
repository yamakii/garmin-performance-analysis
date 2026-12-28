export type Granularity = "week" | "month";

export interface VolumeTrendPoint {
  // "week" -> the week's start date "YYYY-MM-DD" (configurable start day,
  // default Monday); "month" -> "YYYY-MM".
  bucket: string;
  distance_km: number;
  duration_seconds: number;
  run_count: number;
}

export interface Vo2maxPoint {
  date: string;
  value: number | null;
}

export interface LactateThresholdPoint {
  date: string;
  heart_rate: number | null;
  speed_mps: number | null;
}

export interface PhysiologyTrend {
  vo2max: Vo2maxPoint[];
  lactate_threshold: LactateThresholdPoint[];
}

export interface FormTrendPoint {
  date: string;
  overall_score: number | null;
  gct_delta: number | null;
  vo_delta: number | null;
  vr_delta: number | null;
  /** The sensor the run was measured with; the two read differently. */
  dynamics_source: "pod" | "wrist" | null;
}

/** One easy run, as the pace it would have had at 140 bpm (s/km). */
export interface EasyPacePoint {
  date: string;
  pace_at_hr140: number;
}

/** Running seconds per HR zone over one month: Z1 and below, then Z2..Z5. */
export interface IntensityMonth {
  /** "YYYY-MM" */
  month: string;
  zone_seconds: number[];
}

export interface HeatAdjustedPoint {
  date: string;
  temp_c: number | null;
  raw_hr: number | null;
  heat_cost: number | null;
  neutral_hr: number | null;
}

export interface HeatAdjustedCoefficients {
  beta_heat: number;
  ref_temp_c: number;
  n: number;
}

/** With too few runs to fit the model, only `status` comes back of these. */
export interface HeatAdjustedTrend {
  status: string;
  coefficients?: HeatAdjustedCoefficients | null;
  neutral_hr_slope?: number | null;
  points?: HeatAdjustedPoint[];
}

export interface CriticalSpeedPoint {
  quarter: string;
  cs_mps: number;
  cs_pace_sec_per_km: number;
  r_squared: number;
  n: number;
  label: string;
}

export interface ObjectiveFitnessCurvePoint {
  date: string;
  vdot: number;
  source_distance_km: number;
}

export interface GarminVo2maxPoint {
  date: string;
  value: number;
}

export interface OptimismGap {
  garmin_vdot: number;
  objective_vdot: number;
  gap_vdot: number;
  gap_pace_sec_per_km: number;
}

export interface ObjectiveFitnessTrend {
  objective_curve: ObjectiveFitnessCurvePoint[];
  garmin_vo2max: GarminVo2maxPoint[];
  optimism_gap: OptimismGap | null;
}

export interface TrendNarration {
  granularity: string;
  period_start: string;
  period_end: string;
  // Free-form coach narration payload (narrative prose + optional structured
  // fields). The card renders string values as prose and string[] as lists.
  analysis_data: Record<string, unknown> & { page?: NotePageContent };
  created_at: string | null;
  /** What the blocks of `analysis_data.page` point at; only with a page. */
  page_records?: NoteRecords;
}

/** One block of a weekly note; the coach writes the text, never a number. */
export type NoteBlock =
  | { type: "mornings" | "week_distance"; comment: string }
  | {
      type: "run_compare";
      activity_id: number;
      other_activity_id: number;
      comment: string;
    }
  | { type: "quote"; context_id: number; text: string }
  | { type: "next_session"; date: string; comment: string }
  | { type: "text"; title: string; text: string };

/** A weekly note the coach made of blocks (#1889). */
export interface NotePageContent {
  headline: string;
  lead: string;
  blocks: NoteBlock[];
}

/** One run with the conditions it was run in. */
export interface RunRecord {
  activity_id: number;
  activity_date: string;
  distance_km: number | null;
  pace_s_per_km: number | null;
  heart_rate: number | null;
  temp_c: number | null;
  wind_mps: number | null;
  /** Distance already run that week when the run started. */
  week_km_before: number | null;
  laps: { end_km: number; pace_s_per_km: number }[];
}

/** The records a note's blocks name, by the id or the date in the block. */
export interface NoteRecords {
  runs: Partial<Record<string, RunRecord>>;
  quotes: Partial<
    Record<string, Pick<RunRecord, "activity_id" | "activity_date" | "distance_km">>
  >;
  sessions: Partial<Record<string, { title: string }>>;
}

/** A week that has a saved narration. */
export type NarratedWeek = Pick<TrendNarration, "period_start" | "period_end">;

/** One morning's readings, with the HRV band the athlete had that day. */
export interface Morning {
  date: string;
  resting_hr: number | null;
  hrv_overnight_ms: number | null;
  hrv_baseline_low: number | null;
  hrv_baseline_high: number | null;
}

/** Last week, when its narration should exist by now and does not (#1880). */
export interface NarrationNotice {
  period_start: string;
  period_end: string;
  reason: "sync" | null;
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status}`);
  }
  return (await response.json()) as T;
}

export function fetchVolumeTrend(
  granularity: Granularity,
): Promise<VolumeTrendPoint[]> {
  return fetchJson(`/api/trends/volume?granularity=${granularity}`);
}

export function fetchPhysiologyTrend(): Promise<PhysiologyTrend> {
  return fetchJson("/api/trends/physiology");
}

export function fetchFormTrend(): Promise<FormTrendPoint[]> {
  return fetchJson("/api/trends/form");
}

export function fetchEasyPaceTrend(): Promise<EasyPacePoint[]> {
  return fetchJson("/api/trends/easy-pace");
}

export function fetchIntensityTrend(): Promise<IntensityMonth[]> {
  return fetchJson("/api/trends/intensity");
}

export function fetchHeatAdjustedTrend(
  days: number,
): Promise<HeatAdjustedTrend> {
  return fetchJson(`/api/trends/heat-adjusted?days=${days}`);
}

export function fetchCriticalSpeed(): Promise<CriticalSpeedPoint[]> {
  return fetchJson("/api/trends/critical-speed");
}

export function fetchObjectiveFitnessTrend(): Promise<ObjectiveFitnessTrend> {
  return fetchJson("/api/trends/objective-fitness");
}

export function fetchTrendNarration(
  granularity: Granularity,
): Promise<TrendNarration> {
  return fetchJson(`/api/trends/narration?granularity=${granularity}`);
}

export function fetchTrendNarrationVersions(
  granularity: Granularity,
  periodStart: string,
): Promise<TrendNarration[]> {
  return fetchJson(
    `/api/trends/narration/versions?granularity=${granularity}` +
      `&period_start=${encodeURIComponent(periodStart)}`,
  );
}

export function fetchNarratedWeeks(): Promise<NarratedWeek[]> {
  return fetchJson("/api/trends/narration/weeks");
}

export function fetchMornings(from: string, to: string): Promise<Morning[]> {
  return fetchJson(`/api/trends/mornings?start_date=${from}&end_date=${to}`);
}

export function fetchNarrationNotice(): Promise<NarrationNotice | null> {
  return fetchJson("/api/trends/narration/notice");
}
