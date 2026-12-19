import { describe, expect, it } from "vitest";
import type { ActivityDetailResponse, RunPurpose, RunReport, SimilarRun } from "../types";
import { runTitle, runWhen, similarRunParts } from "./runHeader";

type Activity = ActivityDetailResponse["activity"];

function activity(overrides: Partial<Activity> = {}): Activity {
  return {
    activity_id: 1,
    activity_date: "2025-10-09",
    activity_name: "Sample City - [MCP] 朝ラン",
    location_name: "Sample City",
    total_distance_km: 16.01,
    total_time_seconds: 6000,
    avg_pace_seconds_per_km: 375,
    avg_heart_rate: 140,
    ...overrides,
  } as Activity;
}

function reportFor(purpose: Partial<RunPurpose> | null): RunReport {
  return {
    purpose:
      purpose == null
        ? null
        : { id: "easy", label_ja: "イージー", source: "prescription", ...purpose },
  } as RunReport;
}

describe("runTitle", () => {
  it("test_title_is_kind_and_distance", () => {
    expect(
      runTitle(
        activity(),
        reportFor({ id: "long_easy", label_ja: "ロング（有酸素）" }),
      ),
    ).toBe("ロング 16km");
    expect(runTitle(activity({ total_distance_km: 5.66 }), reportFor({}))).toBe(
      "イージー 5.7km",
    );
  });

  it("falls back to the run's own name", () => {
    // Nobody knows what it was for, or it has a name worth keeping.
    expect(runTitle(activity(), null)).toBe("朝ラン");
    expect(
      runTitle(activity(), reportFor({ id: "unknown", label_ja: "不明" })),
    ).toBe("朝ラン");
    expect(
      runTitle(
        activity({ activity_name: "Sample Half" }),
        reportFor({ id: "race", label_ja: "レース" }),
      ),
    ).toBe("Sample Half");
    expect(runTitle(activity({ activity_name: null }), null)).toBe(
      "アクティビティ",
    );
  });
});

describe("runWhen", () => {
  it("leaves out what was not recorded", () => {
    expect(
      runWhen(activity({ start_time_local: "2025-10-09 06:12:40" })),
    ).toBe("2025年10月9日（木） 06:12 · Sample City");
    expect(runWhen(activity({ location_name: null }))).toBe(
      "2025年10月9日（木）",
    );
  });
});

describe("similarRunParts", () => {
  const similar = (overrides: Partial<SimilarRun>): SimilarRun => ({
    activity_id: 2,
    activity_date: "2025-09-20",
    distance_km: 15.2,
    pace_delta_s_per_km: -25,
    hr_delta_bpm: 0,
    temp_delta_c: 0,
    ...overrides,
  });

  it("test_similar_line_reads_as_a_sentence", () => {
    expect(similarRunParts(similar({ temp_delta_c: -8.2 }))).toEqual({
      hr: "心拍はほぼ同じ",
      pace: "1kmあたり25秒速い",
      temp: "気温は8℃低い",
    });
    expect(
      similarRunParts(similar({ pace_delta_s_per_km: 12, hr_delta_bpm: 6 })),
    ).toEqual({ hr: "心拍は6bpm高く", pace: "1kmあたり12秒遅い", temp: null });
  });

  it("does not make a finding of a small difference", () => {
    expect(
      similarRunParts(similar({ pace_delta_s_per_km: -2, hr_delta_bpm: 2 })),
    ).toEqual({ hr: null, pace: "心拍もペースもほぼ同じ", temp: null });
    expect(
      similarRunParts(similar({ pace_delta_s_per_km: -2, hr_delta_bpm: -8 })),
    ).toEqual({ hr: "心拍は8bpm低く", pace: "ペースはほぼ同じ", temp: null });
  });

  it("leaves heart rate out when one run has none", () => {
    expect(similarRunParts(similar({ hr_delta_bpm: null }))?.hr).toBeNull();
    expect(similarRunParts(similar({ pace_delta_s_per_km: null }))).toBeNull();
  });
});
