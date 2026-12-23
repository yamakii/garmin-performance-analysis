import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { energyBalanceFixture } from "../test/energyBalanceFixture";
import { render, screen, within } from "../test/utils";
import Condition from "./Condition";

// echarts requires a real canvas; mock the modular wrapper out for jsdom
vi.mock("../lib/echarts", () => ({
  echarts: {
    init: () => ({
      setOption: vi.fn(),
      resize: vi.fn(),
      dispose: vi.fn(),
    }),
  },
}));

const TRAINING_LOAD_OPTIMAL = {
  current: {
    end_date: "2025-10-13",
    acute_load_7d: 20.0,
    chronic_load_28d_weekly: 20.0,
    acwr: 1.0,
    status: "optimal",
    load_metric: "distance_km",
  },
  trend: {
    weeks: [
      { week_start: "2025-09-22", load_km: 20.0, acwr: 1.0, status: "optimal" },
      { week_start: "2025-09-29", load_km: 22.0, acwr: 1.05, status: "optimal" },
    ],
    load_metric: "distance_km",
  },
};

const TRAINING_LOAD_HIGH_RISK = {
  current: {
    end_date: "2025-10-13",
    acute_load_7d: 50.0,
    chronic_load_28d_weekly: 20.0,
    acwr: 2.5,
    status: "high_risk",
    load_metric: "distance_km",
  },
  trend: {
    weeks: [
      {
        week_start: "2025-09-22",
        load_km: 10.0,
        acwr: 0.6,
        status: "undertraining",
      },
      {
        week_start: "2025-10-06",
        load_km: 50.0,
        acwr: 2.5,
        status: "high_risk",
      },
    ],
    load_metric: "distance_km",
  },
};

const TRAINING_LOAD_INSUFFICIENT = {
  current: {
    end_date: null,
    acute_load_7d: 0.0,
    chronic_load_28d_weekly: 0.0,
    acwr: null,
    status: "insufficient_data",
    load_metric: "distance_km",
  },
  trend: { weeks: [], load_metric: "distance_km" },
};

const RECOVERY_TREND = {
  weeks: 8,
  rhr: { median_7d: 48, median_30d: 49, rhr_trend: "improving" },
  hrv: {
    latest_ms: 65.0,
    status: "balanced",
    hrv_below_baseline_days: 0,
    under_recovery: false,
  },
  series: [
    { date: "2025-10-06", resting_hr: 48, hrv_overnight_ms: 65.0 },
    { date: "2025-10-07", resting_hr: 47, hrv_overnight_ms: 68.0 },
  ],
};

const RECOVERY_STATUS = {
  date: "2025-10-07",
  recommendation: "quality",
  score: 80,
  reasons: ["Training Readiness 80 が高くHRVも正常→質練OK"],
  training_readiness: 80,
  body_battery_high: 92,
  sleep_score: 80,
};

const BODY_COMPOSITION = {
  weeks: 12,
  series: [
    { date: "2025-10-06", weight_kg: 80.0, fat_mass: 17.6, lean_mass: 62.4 },
    { date: "2025-10-07", weight_kg: 78.8, fat_mass: 16.4, lean_mass: 62.4 },
  ],
  change: {
    delta_weight: -1.2,
    delta_fat: -1.0,
    delta_lean: -0.2,
    lean_loss_ratio: 0.17,
    muscle_loss_warning: false,
  },
  lean_pwr: 4.0,
};

const WELLNESS_BASELINE_WITHIN = {
  date: "2025-10-07",
  hrv: {
    metric: "hrv",
    mean: 65.0,
    std: 4.0,
    today: 64.0,
    z: -0.25,
    flag: "within",
    adverse: false,
    n: 30,
  },
  readiness: {
    metric: "readiness",
    mean: 75.0,
    std: 6.0,
    today: 76.0,
    z: 0.17,
    flag: "within",
    adverse: false,
    n: 30,
  },
  rhr: {
    metric: "rhr",
    mean: 48.0,
    std: 1.5,
    today: 48.0,
    z: 0.0,
    flag: "within",
    adverse: false,
    n: 30,
  },
  overall_flag: false,
};

const WELLNESS_BASELINE_ADVERSE = {
  ...WELLNESS_BASELINE_WITHIN,
  hrv: {
    metric: "hrv",
    mean: 65.0,
    std: 4.0,
    today: 40.0,
    z: -6.25,
    flag: "low",
    adverse: true,
    n: 30,
  },
  overall_flag: true,
};

const FORM_ANOMALY_FLAGS = {
  weeks: 2,
  scanned: 4,
  limited: false,
  flags: [
    {
      activity_id: 9100000002,
      activity_date: "2025-10-19",
      anomalies_detected: 3,
      severity_high: 1,
      top_recommendation: "後半のGCT増加に注意してください。",
    },
  ],
};

const FORM_ANOMALY_FLAGS_EMPTY = {
  weeks: 2,
  scanned: 4,
  limited: false,
  flags: [],
};

/** The section headings of the brief, in page order (#1768). */
const SECTION_HEADINGS = {
  recovery: "回復の推移",
  trainingLoad: "訓練の負荷",
  bodyComposition: "体組成",
  formAnomaly: "今週の注意点",
  energyBalance: "エネルギー収支",
};

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function stubConditionFetch({
  trainingLoad = TRAINING_LOAD_OPTIMAL,
  wellnessBaseline = WELLNESS_BASELINE_WITHIN,
  formAnomalyFlags = FORM_ANOMALY_FLAGS,
  energyBalance = energyBalanceFixture(),
  // When set, the endpoint whose URL starts with this prefix returns 500,
  // simulating a single broken card.
  failingPrefix,
}: {
  trainingLoad?: unknown;
  wellnessBaseline?: unknown;
  formAnomalyFlags?: unknown;
  energyBalance?: unknown;
  failingPrefix?: string;
} = {}): void {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation((url: string) => {
      if (failingPrefix != null && url.startsWith(failingPrefix)) {
        return Promise.resolve(
          new Response(JSON.stringify({ detail: "boom" }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          }),
        );
      }
      if (url.startsWith("/api/form-anomaly-flags")) {
        return Promise.resolve(jsonResponse(formAnomalyFlags));
      }
      if (url.startsWith("/api/training-load")) {
        return Promise.resolve(jsonResponse(trainingLoad));
      }
      if (url.startsWith("/api/recovery-trend")) {
        return Promise.resolve(jsonResponse(RECOVERY_TREND));
      }
      if (url.startsWith("/api/recovery-status")) {
        return Promise.resolve(jsonResponse(RECOVERY_STATUS));
      }
      if (url.startsWith("/api/body-composition-trend")) {
        return Promise.resolve(jsonResponse(BODY_COMPOSITION));
      }
      if (url.startsWith("/api/energy-balance")) {
        return Promise.resolve(jsonResponse(energyBalance));
      }
      if (url.startsWith("/api/wellness-baseline-deviation")) {
        return Promise.resolve(jsonResponse(wellnessBaseline));
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderCondition() {
  return render(
    <MemoryRouter>
      <Condition />
    </MemoryRouter>,
  );
}

describe("Condition", () => {
  it("test_condition_page_order_and_anchors", async () => {
    stubConditionFetch();

    const { container } = renderCondition();

    // ① The verdict is the page heading: recovery state, then what qualifies
    // it (nothing out of band).
    const heading = await screen.findByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("回復は良好。");
    expect(heading).toHaveTextContent("基準外の項目なし。");
    expect(screen.getByText(RECOVERY_STATUS.reasons[0])).toBeInTheDocument();

    // ② The four numbers sit directly under it, at the `#today` anchor.
    const today = container.querySelector("#today");
    expect(today).not.toBeNull();
    expect(
      heading.compareDocumentPosition(today as Node) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByText("HRV 夜間")).toBeInTheDocument();
    expect(screen.getByText("負荷 ACWR")).toBeInTheDocument();

    // ③ The sections follow in order, each one reading.
    expect(await screen.findByText("ランを見る →")).toBeInTheDocument();
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent),
    ).toEqual(Object.values(SECTION_HEADINGS));

    // The home vitals row and the /trends redirect deep-link into these.
    for (const id of ["form-anomaly", "recovery", "training-load"]) {
      expect(container.querySelector(`#${id}`)).not.toBeNull();
    }
  });

  it("test_condition_card_error_is_isolated", async () => {
    stubConditionFetch({ failingPrefix: "/api/recovery-trend" });

    renderCondition();

    // The broken section degrades to a retryable in-card alert...
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("回復の推移の読み込みに失敗しました");
    expect(
      within(alert).getByRole("button", { name: "再試行" }),
    ).toBeInTheDocument();
    // ...stated once: the vitals row keeps rendering what did land.
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(await screen.findByText("負荷 ACWR")).toBeInTheDocument();

    // ...while every other section renders normally, heading included.
    for (const name of Object.values(SECTION_HEADINGS)) {
      expect(
        await screen.findByRole("heading", { level: 2, name }),
      ).toBeInTheDocument();
    }

    // No all-or-nothing page banner replaces the page.
    expect(screen.queryByText(/^エラー: /)).toBeNull();
  });

  it("test_condition_anchors_exist_before_data_lands", async () => {
    stubConditionFetch();

    const { container } = renderCondition();

    // Anchors sit on the sections, which render before their queries settle,
    // so a deep link lands even while the page is still skeletons.
    for (const id of ["training-load", "recovery", "form-anomaly"]) {
      const anchor = container.querySelector(`#${id}`);
      expect(anchor).not.toBeNull();
      expect(anchor).toHaveClass("scroll-mt-[60px]");
    }

    await screen.findByRole("heading", {
      level: 2,
      name: SECTION_HEADINGS.formAnomaly,
    });
    for (const id of ["training-load", "recovery", "form-anomaly"]) {
      expect(container.querySelector(`#${id}`)).not.toBeNull();
    }
  });

  it("renders a high-risk warning in the ACWR block", async () => {
    stubConditionFetch({ trainingLoad: TRAINING_LOAD_HIGH_RISK });

    renderCondition();

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: SECTION_HEADINGS.trainingLoad,
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("高リスクの目安（1.5）を超えています。"),
    ).toHaveClass("text-status-bad");
    expect(screen.getByRole("alert")).toHaveTextContent(/故障リスクが高い/);
  });

  it("falls back when ACWR data is insufficient", async () => {
    stubConditionFetch({ trainingLoad: TRAINING_LOAD_INSUFFICIENT });

    renderCondition();

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: SECTION_HEADINGS.trainingLoad,
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/ACWRを算出するためのデータが不足しています/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/28日の週平均/)).toBeNull();
  });

  it("test_condition_names_the_reading_out_of_band", async () => {
    stubConditionFetch({ wellnessBaseline: WELLNESS_BASELINE_ADVERSE });

    const { container } = renderCondition();

    expect(await screen.findByText(/HRVが基準の外です。/)).toBeInTheDocument();
    expect(container.querySelector("#recovery")).toHaveTextContent(
      "HRVが低い日が 1日",
    );
  });

  it("test_condition_readiness_out_of_band_is_stated", async () => {
    // No chart draws 準備度, so its cell has to say what the verdict names.
    stubConditionFetch({
      wellnessBaseline: {
        ...WELLNESS_BASELINE_WITHIN,
        readiness: {
          ...WELLNESS_BASELINE_WITHIN.readiness,
          today: 60.0,
          z: -2.5,
          flag: "low",
          adverse: true,
        },
      },
    });

    renderCondition();

    expect(await screen.findByText("準備度 いつもの 69–81 より低い")).toHaveClass(
      "text-status-warn",
    );
  });

  it("test_condition_baseline_failure_is_reported_in_recovery", async () => {
    stubConditionFetch({ failingPrefix: "/api/wellness-baseline-deviation" });

    const { container } = renderCondition();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("個人の基準の読み込みに失敗しました");
    expect(container.querySelector("#recovery")).toContainElement(alert);
    expect(container.querySelector("#recovery")).not.toHaveTextContent(
      "個人の基準がまだ無い",
    );
  });

  it("test_condition_quiet_sections_are_one_line", async () => {
    stubConditionFetch({
      formAnomalyFlags: FORM_ANOMALY_FLAGS_EMPTY,
      energyBalance: energyBalanceFixture({
        window: { status: "no_logging", paired_days: 0 },
        logging: {
          last_logged_date: "2026-09-05",
          days_since_last_log: 20,
          lapsed: true,
        },
      }),
    });

    const { container } = renderCondition();

    expect(
      await screen.findByText(
        "食事の記録が 9/5 で止まっているので、計算していません。",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("img", { name: "日ごとのエネルギー収支グラフ" }),
    ).toBeNull();
    for (const id of ["form-anomaly", "energy-balance"]) {
      expect(container.querySelector(`#${id}`)).not.toBeNull();
    }
  });

  it("states a quiet week in one sentence when no flags", async () => {
    stubConditionFetch({ formAnomalyFlags: FORM_ANOMALY_FLAGS_EMPTY });

    renderCondition();

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: SECTION_HEADINGS.formAnomaly,
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        "直近2週の4本に、気になるフォームの変化はありません。",
      ),
    ).toBeInTheDocument();
  });

  it("test_condition_heading_does_not_wait_for_or_name_form_flags", async () => {
    // The scan of the recent runs takes a second or more: naming its count in
    // the heading grew the heading after the fact and moved the page (#1835).
    stubConditionFetch();
    const stubbed = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) =>
        String(input).includes("form-anomaly-flags")
          ? new Promise<Response>(() => {})
          : stubbed(input),
      ),
    );

    renderCondition();

    const heading = await screen.findByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("回復は良好。基準外の項目なし。");
    expect(heading).not.toHaveTextContent("フォーム");
  });

  it("test_condition_heading_waits_for_the_baseline", async () => {
    stubConditionFetch();
    const stubbed = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) =>
        String(input).includes("wellness-baseline-deviation")
          ? new Promise<Response>(() => {})
          : stubbed(input),
      ),
    );

    renderCondition();

    expect(await screen.findByText("HRV 夜間")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
  });

  it("test_rhr_vital_shows_the_reading_its_note_judges", async () => {
    stubConditionFetch({
      wellnessBaseline: {
        ...WELLNESS_BASELINE_WITHIN,
        rhr: {
          metric: "rhr",
          mean: 50.0,
          std: 2.0,
          today: 54,
          z: 2.0,
          flag: "high",
          adverse: true,
          n: 30,
        },
        overall_flag: true,
      },
    });

    const { container } = renderCondition();

    expect(await screen.findByText("いつもの 48–52 より高い")).toBeInTheDocument();
    expect(container.querySelector("#today")).toHaveTextContent("54bpm");
  });
});
