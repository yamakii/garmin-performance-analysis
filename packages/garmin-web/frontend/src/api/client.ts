import type {
  ActivityDetailResponse,
  ActivitySummary,
  GoalResponse,
  MonthPlan,
  RacePredictionHistory,
  RaceReadiness,
  RunReport,
  SectionsResponse,
  SectionVersion,
  SimilarRunResponse,
  SplitAnomaliesResponse,
  TimeSeriesResponse,
  TrackResponse,
  TrainingBlockDetail,
  WeeklyReview,
} from "../types";

export async function fetchGoal(): Promise<GoalResponse> {
  const response = await fetch("/api/goal");
  if (!response.ok) {
    throw new Error(`Failed to fetch goal: ${response.status}`);
  }
  return (await response.json()) as GoalResponse;
}

export async function fetchRaceReadiness(): Promise<RaceReadiness> {
  const response = await fetch("/api/race-readiness");
  if (!response.ok) {
    throw new Error(`Failed to fetch race readiness: ${response.status}`);
  }
  return (await response.json()) as RaceReadiness;
}

/** `days` bounds the series to a trailing window; omitting it takes the API default. */
export async function fetchRacePredictionHistory(
  days?: number,
): Promise<RacePredictionHistory> {
  const query = days != null ? `?days=${days}` : "";
  const response = await fetch(`/api/race-prediction-history${query}`);
  if (!response.ok) {
    throw new Error(
      `Failed to fetch race prediction history: ${response.status}`,
    );
  }
  return (await response.json()) as RacePredictionHistory;
}

export async function fetchWeeklyReviews(limit = 12): Promise<WeeklyReview[]> {
  const response = await fetch(`/api/weekly-reviews?limit=${limit}`);
  if (!response.ok) {
    throw new Error(`Failed to fetch weekly reviews: ${response.status}`);
  }
  return (await response.json()) as WeeklyReview[];
}

export async function fetchWeeklyReviewVersions(
  weekStart: string,
): Promise<WeeklyReview[]> {
  const response = await fetch(`/api/weekly-reviews/${weekStart}/versions`);
  if (!response.ok) {
    throw new Error(
      `Failed to fetch weekly review versions: ${response.status}`,
    );
  }
  return (await response.json()) as WeeklyReview[];
}

/**
 * The month grid. Omitting `month` lets the server pick the current one, so a
 * first render never depends on the browser's clock agreeing with the API's.
 */
export async function fetchMonthPlan(month?: string): Promise<MonthPlan> {
  const query = month != null ? `?month=${month}` : "";
  const response = await fetch(`/api/plan/month${query}`);
  if (!response.ok) {
    throw new Error(`Failed to fetch month plan: ${response.status}`);
  }
  return (await response.json()) as MonthPlan;
}

export async function fetchTrainingBlocks(): Promise<TrainingBlockDetail[]> {
  const response = await fetch("/api/plan/blocks");
  if (!response.ok) {
    throw new Error(`Failed to fetch training blocks: ${response.status}`);
  }
  return (await response.json()) as TrainingBlockDetail[];
}

export async function fetchActivities(params?: {
  from?: string;
  to?: string;
}): Promise<ActivitySummary[]> {
  const query = new URLSearchParams();
  if (params?.from) query.set("from", params.from);
  if (params?.to) query.set("to", params.to);
  const qs = query.toString();
  const response = await fetch(`/api/activities${qs ? `?${qs}` : ""}`);
  if (!response.ok) {
    throw new Error(`Failed to fetch activities: ${response.status}`);
  }
  return (await response.json()) as ActivitySummary[];
}

export async function fetchActivityDetail(
  activityId: string | number,
): Promise<ActivityDetailResponse> {
  const response = await fetch(`/api/activities/${activityId}`);
  if (!response.ok) {
    throw new Error(`Failed to fetch activity detail: ${response.status}`);
  }
  return (await response.json()) as ActivityDetailResponse;
}

/**
 * The deterministic run report for one activity (#1250).
 *
 * One request carries the plan verdict, every metric against the athlete's own
 * normal range, the run's scenes, the HR zones and the conditions — the page
 * never stitches those together itself, and every past run gets them without
 * having been re-analysed by an LLM.
 */
export async function fetchRunReport(
  activityId: string | number,
): Promise<RunReport> {
  const response = await fetch(`/api/activities/${activityId}/report`);
  if (!response.ok) {
    throw new Error(`Failed to fetch run report: ${response.status}`);
  }
  return (await response.json()) as RunReport;
}

export async function fetchTimeSeries(
  activityId: string | number,
  metrics: string[],
  maxPoints = 500,
): Promise<TimeSeriesResponse> {
  const query = new URLSearchParams({
    metrics: metrics.join(","),
    max_points: String(maxPoints),
  });
  const response = await fetch(
    `/api/activities/${activityId}/time-series?${query.toString()}`,
  );
  if (!response.ok) {
    throw new Error(`Failed to fetch time series: ${response.status}`);
  }
  return (await response.json()) as TimeSeriesResponse;
}

export async function fetchTrack(
  activityId: string | number,
): Promise<TrackResponse> {
  const response = await fetch(`/api/activities/${activityId}/track`);
  if (!response.ok) {
    throw new Error(`Failed to fetch track: ${response.status}`);
  }
  return (await response.json()) as TrackResponse;
}

export async function fetchSections(
  activityId: string | number,
  runId?: number,
): Promise<SectionsResponse> {
  const query = runId != null ? `?run_id=${runId}` : "";
  const response = await fetch(
    `/api/activities/${activityId}/sections${query}`,
  );
  if (!response.ok) {
    throw new Error(`Failed to fetch sections: ${response.status}`);
  }
  return (await response.json()) as SectionsResponse;
}

export async function fetchSimilarRun(
  activityId: string | number,
): Promise<SimilarRunResponse> {
  const response = await fetch(`/api/activities/${activityId}/similar-run`);
  if (!response.ok) {
    throw new Error(`Failed to fetch similar run: ${response.status}`);
  }
  return (await response.json()) as SimilarRunResponse;
}

export async function fetchSplitAnomalies(
  activityId: string | number,
): Promise<SplitAnomaliesResponse> {
  const response = await fetch(
    `/api/activities/${activityId}/split-anomalies`,
  );
  if (!response.ok) {
    throw new Error(`Failed to fetch split anomalies: ${response.status}`);
  }
  return (await response.json()) as SplitAnomaliesResponse;
}

export async function fetchSectionVersions(
  activityId: string | number,
): Promise<SectionVersion[]> {
  const response = await fetch(
    `/api/activities/${activityId}/sections/versions`,
  );
  if (!response.ok) {
    throw new Error(`Failed to fetch section versions: ${response.status}`);
  }
  return (await response.json()) as SectionVersion[];
}
