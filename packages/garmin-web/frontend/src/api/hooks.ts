import { keepPreviousData, useQuery, type UseQueryResult } from "@tanstack/react-query";
import {
  fetchActivities,
  fetchActivityDetail,
  fetchGoal,
  fetchMonthPlan,
  fetchRacePredictionHistory,
  fetchRaceReadiness,
  fetchRunReport,
  fetchSections,
  fetchSectionVersions,
  fetchSimilarRun,
  fetchSplitAnomalies,
  fetchTimeSeries,
  fetchTrack,
  fetchTrainingBlocks,
  fetchWeeklyReviews,
  fetchWeeklyReviewVersions,
} from "./client";
import {
  fetchBodyCompositionTrend,
  fetchWeightGoal,
  fetchDailyWellness,
  fetchEnergyBalance,
  fetchFormAnomalyFlags,
  fetchRecoveryStatus,
  fetchRecoveryTrend,
  fetchWeightEconomyCoupling,
  fetchWellnessBaselineDeviation,
} from "./recovery";
import { fetchDurabilityTrend } from "./durability";
import {
  fetchDailyLoad,
  fetchTrainingLoad,
  type DailyLoad,
} from "./training_load";
import {
  fetchCriticalSpeed,
  fetchEasyPaceTrend,
  fetchFormTrend,
  fetchHeatAdjustedTrend,
  fetchIntensityTrend,
  fetchMornings,
  fetchNarratedWeeks,
  fetchNarrationNotice,
  fetchObjectiveFitnessTrend,
  fetchPhysiologyTrend,
  fetchTrendNarration,
  fetchTrendNarrationVersions,
  fetchVolumeTrend,
  type CriticalSpeedPoint,
  type EasyPacePoint,
  type FormTrendPoint,
  type Granularity,
  type HeatAdjustedTrend,
  type IntensityMonth,
  type Morning,
  type NarratedWeek,
  type NarrationNotice,
  type ObjectiveFitnessTrend,
  type PhysiologyTrend,
  type TrendNarration,
  type VolumeTrendPoint,
} from "./trends";
import type {
  AcwrTrend,
  ActivityDetailResponse,
  ActivitySummary,
  BodyCompositionTrend,
  WeightGoal,
  DurabilityTrend,
  DailyWellness,
  EnergyBalance,
  FormAnomalyFlagsResponse,
  GoalResponse,
  MonthPlan,
  RacePredictionHistory,
  RaceReadiness,
  RecoveryStatus,
  RecoveryTrend,
  RunReport,
  SectionsResponse,
  SectionVersion,
  SimilarRunResponse,
  SplitAnomaliesResponse,
  TimeSeriesResponse,
  TrackResponse,
  TrainingBlockDetail,
  WeeklyReview,
  WeightEconomyCoupling,
  WellnessBaselineDeviation,
} from "../types";

/**
 * TanStack Query hooks wrapping the plain `fetch*` API functions.
 *
 * Each hook keys its cache by the request's identifying parameters so the same
 * data is fetched once and shared across every component that reads it, and a
 * navigation round-trip re-uses the cached result instead of refetching. The
 * query keys follow a stable `[domain, ...params]` convention.
 */

// --- Activity detail ------------------------------------------------------

export function useActivityDetail(
  id: string | undefined,
): UseQueryResult<ActivityDetailResponse, Error> {
  return useQuery({
    queryKey: ["activity", id],
    queryFn: () => fetchActivityDetail(id as string),
    enabled: id != null,
  });
}

/**
 * The deterministic run report for one activity (#1250).
 *
 * It is the page's backbone: the verdict line, the plan card, the normal-range
 * rows, the scenes of the run and the conditions all read from this one
 * payload, so nothing on the page can disagree with anything else on it.
 */
export function useRunReport(
  id: string | number | undefined,
): UseQueryResult<RunReport, Error> {
  return useQuery({
    queryKey: ["runReport", id],
    queryFn: () => fetchRunReport(id as string | number),
    enabled: id != null,
  });
}

export function useSections(
  id: string | undefined,
  runId?: number,
): UseQueryResult<SectionsResponse, Error> {
  return useQuery({
    queryKey: ["sections", id, runId ?? null],
    queryFn: () => fetchSections(id as string, runId),
    enabled: id != null,
  });
}

/**
 * Per-split form-anomaly counts for one activity (#1132).
 *
 * Feeds the splits table's row highlighting. A failure is not fatal for the
 * page — the caller treats it as "nothing to highlight" — so no retry or error
 * surface is wired here.
 */
export function useSplitAnomalies(
  id: string | undefined,
): UseQueryResult<SplitAnomaliesResponse, Error> {
  return useQuery({
    queryKey: ["splitAnomalies", id],
    queryFn: () => fetchSplitAnomalies(id as string),
    enabled: id != null,
  });
}

/** The earlier run this one is set beside, or null in the payload (#1766). */
export function useSimilarRun(
  id: string | undefined,
): UseQueryResult<SimilarRunResponse, Error> {
  return useQuery({
    queryKey: ["similarRun", id],
    queryFn: () => fetchSimilarRun(id as string),
    enabled: id != null,
  });
}

export function useSectionVersions(
  id: string | undefined,
): UseQueryResult<SectionVersion[], Error> {
  return useQuery({
    queryKey: ["sectionVersions", id],
    queryFn: () => fetchSectionVersions(id as string),
    enabled: id != null,
  });
}

export function useTimeSeries(
  id: string | undefined,
  metrics: string[],
): UseQueryResult<TimeSeriesResponse, Error> {
  return useQuery({
    queryKey: ["timeSeries", id, metrics],
    queryFn: () => fetchTimeSeries(id as string, metrics),
    enabled: id != null && metrics.length > 0,
  });
}

export function useTrack(
  id: string | undefined,
): UseQueryResult<TrackResponse, Error> {
  return useQuery({
    queryKey: ["track", id],
    queryFn: () => fetchTrack(id as string),
    enabled: id != null,
  });
}

// --- Activity list --------------------------------------------------------

/** Inclusive `YYYY-MM-DD` bounds forwarded to `GET /api/activities`. */
export interface ActivityRange {
  from?: string;
  to?: string;
}

/**
 * Activity list, optionally bounded by a date range.
 *
 * The bounds are part of the query key, so each range keeps its own cache
 * entry and switching back to a previously viewed range is instant. Omitting
 * `range` keeps the unbounded request (and the plain `["activities"]`-shaped
 * key) that callers without a filter rely on.
 */
export function useActivities(
  range?: ActivityRange,
  enabled = true,
): UseQueryResult<ActivitySummary[], Error> {
  return useQuery({
    queryKey: ["activities", range?.from ?? null, range?.to ?? null],
    queryFn: () => fetchActivities(range),
    enabled,
  });
}

// --- Goal / race readiness ------------------------------------------------

export function useGoal(): UseQueryResult<GoalResponse, Error> {
  return useQuery({ queryKey: ["goal"], queryFn: () => fetchGoal() });
}

export function useRaceReadiness(): UseQueryResult<RaceReadiness, Error> {
  return useQuery({
    queryKey: ["raceReadiness"],
    queryFn: () => fetchRaceReadiness(),
  });
}

/** The prediction series over the trailing `days` (one cache entry per window). */
export function useRacePredictionHistory(
  days = 365,
): UseQueryResult<RacePredictionHistory, Error> {
  return useQuery({
    queryKey: ["racePredictionHistory", days],
    queryFn: () => fetchRacePredictionHistory(days),
  });
}

// --- Weekly reviews -------------------------------------------------------

export function useWeeklyReviews(
  limit = 12,
): UseQueryResult<WeeklyReview[], Error> {
  return useQuery({
    queryKey: ["weeklyReviews", limit],
    queryFn: () => fetchWeeklyReviews(limit),
  });
}

export function useWeeklyReviewVersions(
  weekStart: string | undefined,
): UseQueryResult<WeeklyReview[], Error> {
  return useQuery({
    queryKey: ["weeklyReviewVersions", weekStart],
    queryFn: () => fetchWeeklyReviewVersions(weekStart as string),
    enabled: weekStart != null,
  });
}

// --- Monthly plan ---------------------------------------------------------

/**
 * The month grid. `month` is part of the key, so paging back and forth between
 * months is instant after the first visit; omitting it asks the server for the
 * current month (keyed separately, since the answer is clock-dependent).
 */
export function useMonthPlan(
  month?: string,
  enabled = true,
): UseQueryResult<MonthPlan, Error> {
  return useQuery({
    queryKey: ["monthPlan", month ?? null],
    queryFn: () => fetchMonthPlan(month),
    enabled,
  });
}

export function useTrainingBlocks(): UseQueryResult<
  TrainingBlockDetail[],
  Error
> {
  return useQuery({
    queryKey: ["trainingBlocks"],
    queryFn: () => fetchTrainingBlocks(),
  });
}

// --- Trends ---------------------------------------------------------------

export function useVolumeTrend(
  granularity: Granularity,
): UseQueryResult<VolumeTrendPoint[], Error> {
  return useQuery({
    queryKey: ["volumeTrend", granularity],
    queryFn: () => fetchVolumeTrend(granularity),
  });
}

export function usePhysiologyTrend(): UseQueryResult<PhysiologyTrend, Error> {
  return useQuery({
    queryKey: ["physiologyTrend"],
    queryFn: () => fetchPhysiologyTrend(),
  });
}

export function useTrendNarration(
  granularity: Granularity,
): UseQueryResult<TrendNarration, Error> {
  return useQuery({
    queryKey: ["trendNarration", granularity],
    queryFn: () => fetchTrendNarration(granularity),
  });
}

export function useTrendNarrationVersions(
  granularity: Granularity,
  periodStart: string | undefined,
): UseQueryResult<TrendNarration[], Error> {
  return useQuery({
    queryKey: ["trendNarrationVersions", granularity, periodStart],
    queryFn: () => fetchTrendNarrationVersions(granularity, periodStart as string),
    enabled: periodStart != null,
  });
}

export function useNarratedWeeks(): UseQueryResult<NarratedWeek[], Error> {
  return useQuery({
    queryKey: ["narratedWeeks"],
    queryFn: () => fetchNarratedWeeks(),
  });
}

export function useMornings(
  from: string,
  to: string,
): UseQueryResult<Morning[], Error> {
  return useQuery({
    queryKey: ["mornings", from, to],
    queryFn: () => fetchMornings(from, to),
  });
}

export function useNarrationNotice(): UseQueryResult<
  NarrationNotice | null,
  Error
> {
  return useQuery({
    queryKey: ["narrationNotice"],
    queryFn: () => fetchNarrationNotice(),
  });
}

export function useFormTrend(): UseQueryResult<FormTrendPoint[], Error> {
  return useQuery({
    queryKey: ["formTrend"],
    queryFn: () => fetchFormTrend(),
  });
}

export function useEasyPaceTrend(): UseQueryResult<EasyPacePoint[], Error> {
  return useQuery({
    queryKey: ["easyPaceTrend"],
    queryFn: () => fetchEasyPaceTrend(),
  });
}

export function useIntensityTrend(): UseQueryResult<IntensityMonth[], Error> {
  return useQuery({
    queryKey: ["intensityTrend"],
    queryFn: () => fetchIntensityTrend(),
  });
}

export function useHeatAdjustedTrend(
  days: number,
): UseQueryResult<HeatAdjustedTrend, Error> {
  return useQuery({
    queryKey: ["heatAdjustedTrend", days],
    queryFn: () => fetchHeatAdjustedTrend(days),
  });
}

export function useCriticalSpeed(): UseQueryResult<CriticalSpeedPoint[], Error> {
  return useQuery({
    queryKey: ["criticalSpeed"],
    queryFn: () => fetchCriticalSpeed(),
  });
}

export function useObjectiveFitnessTrend(): UseQueryResult<
  ObjectiveFitnessTrend,
  Error
> {
  return useQuery({
    queryKey: ["objectiveFitnessTrend"],
    queryFn: () => fetchObjectiveFitnessTrend(),
  });
}

export function useTrainingLoad(
  lookbackWeeks = 12,
): UseQueryResult<AcwrTrend, Error> {
  return useQuery({
    queryKey: ["trainingLoad", lookbackWeeks],
    queryFn: () => fetchTrainingLoad(lookbackWeeks),
  });
}

/** The load of each of the last `days` days up to `endDate` (#1897). */
export function useDailyLoad(
  endDate: string,
  days: number,
): UseQueryResult<DailyLoad[], Error> {
  return useQuery({
    queryKey: ["dailyLoad", endDate, days],
    queryFn: () => fetchDailyLoad(endDate, days),
  });
}

export function useDurabilityTrend(
  lookbackDays = 180,
): UseQueryResult<DurabilityTrend, Error> {
  return useQuery({
    queryKey: ["durabilityTrend", lookbackDays],
    queryFn: () => fetchDurabilityTrend(lookbackDays),
    // A longer window replaces the shorter one in place, without a blank.
    placeholderData: keepPreviousData,
  });
}

// --- Recovery / wellness --------------------------------------------------

export function useRecoveryTrend(
  weeks = 8,
): UseQueryResult<RecoveryTrend, Error> {
  return useQuery({
    queryKey: ["recoveryTrend", weeks],
    queryFn: () => fetchRecoveryTrend(weeks),
  });
}

export function useDailyWellness(
  weeks = 8,
): UseQueryResult<DailyWellness[], Error> {
  return useQuery({
    queryKey: ["dailyWellness", weeks],
    queryFn: () => fetchDailyWellness(weeks),
  });
}

export function useRecoveryStatus(): UseQueryResult<RecoveryStatus, Error> {
  return useQuery({
    queryKey: ["recoveryStatus"],
    queryFn: () => fetchRecoveryStatus(),
  });
}

export function useBodyCompositionTrend(
  weeks = 12,
): UseQueryResult<BodyCompositionTrend, Error> {
  return useQuery({
    queryKey: ["bodyCompositionTrend", weeks],
    queryFn: () => fetchBodyCompositionTrend(weeks),
  });
}

/** The target weight set in Garmin; null when there is none (#1908). */
export function useWeightGoal(): UseQueryResult<WeightGoal | null, Error> {
  return useQuery({
    queryKey: ["weightGoal"],
    queryFn: () => fetchWeightGoal(),
  });
}

/** Logged energy balance over the window ending yesterday (#1439). */
export function useEnergyBalance(
  windowDays = 7,
): UseQueryResult<EnergyBalance, Error> {
  return useQuery({
    queryKey: ["energyBalance", windowDays],
    queryFn: () => fetchEnergyBalance(windowDays),
  });
}

export function useWeightEconomyCoupling(
  weeks = 52,
): UseQueryResult<WeightEconomyCoupling, Error> {
  return useQuery({
    queryKey: ["weightEconomyCoupling", weeks],
    queryFn: () => fetchWeightEconomyCoupling(weeks),
  });
}

export function useWellnessBaselineDeviation(): UseQueryResult<
  WellnessBaselineDeviation,
  Error
> {
  return useQuery({
    queryKey: ["wellnessBaselineDeviation"],
    queryFn: () => fetchWellnessBaselineDeviation(),
  });
}

export function useFormAnomalyFlags(
  weeks = 2,
): UseQueryResult<FormAnomalyFlagsResponse, Error> {
  return useQuery({
    queryKey: ["formAnomalyFlags", weeks],
    queryFn: () => fetchFormAnomalyFlags(weeks),
  });
}
