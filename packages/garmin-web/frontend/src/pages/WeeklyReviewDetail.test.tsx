import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "../test/utils";
import WeeklyReviewDetail from "./WeeklyReviewDetail";
import type { WeeklyReviewData } from "../types";

/**
 * Accessible name of the actuals group for `fullReview`: the label states the
 * week the numbers come from (W-1 of the reviewed plan week), not 今週 (#931).
 */
const ACTUALS_GROUP = "実績（2026-06-08 〜 2026-06-14）";

/** Full review touching every meaning group + 総評. */
const fullReview: WeeklyReviewData = {
  // A saved review always records which week its actuals cover.
  actuals_week_start: "2026-06-08",
  this_week: { volume_km: 35.5, run_count: 4 },
  weight_tracking: { recent_median_kg: 79.6, bmi: 24.1 },
  recovery: "回復は良好です。",
  verdict: [
    { date: "2026-06-16", session: "Easy Run", rating: "◎", comment: "good" },
  ],
  goal_alignment: "目標に整合しています。",
  periodization: { a_race: "フルマラソン", expected_phase: "Base" },
  weekly_ramp: "緩やかに増加しています。",
  recommendations: ["月曜は休養に充てる"],
  garmin_next_week: [{ date: "2026-06-22", title: "Easy Run", type: "easy" }],
  continuity_note: "前回からの継続性は良好です。",
  overall: "総じて順調です。",
};

/** 80+ characters of HR narration, as the agent actually writes it (#1144). */
const LONG_HR_DISCIPLINE =
  "25km ロングを平均 HR145.7・上限 150bpm 以内で通し、HR ドリフトは終盤の 5km でも 3% 以内に収まっています。";

/** The expected phase is a sentence of reasoning, not a one-word label. */
const LONG_PHASE =
  "テーパー前の最終デロード。ロングを直近ピーク比 −35% に落とし、質練はゼロにします。";

/** 10 lines — past both the line and the character budget of `lines={3}`. */
const LONG_OVERALL = Array.from(
  { length: 10 },
  (_, i) => `${i + 1}行目の総評テキストです。`,
).join("\n");

/** An empty month grid: the week has no structured prescriptions (#983). */
const EMPTY_MONTH_ADHERENCE = {
  prescribed: 0,
  done: 0,
  replaced: 0,
  skipped: 0,
  pending: 0,
};

function monthPlan(prescriptions: unknown[] = [], activities: unknown[] = []) {
  return {
    month: "2026-06",
    week_start_day: 0,
    weeks: [
      {
        week_start: "2026-06-15",
        week_end: "2026-06-21",
        in_month: true,
        ladder_step: null,
        review_exists: true,
        adherence: EMPTY_MONTH_ADHERENCE,
        days: [
          {
            date: "2026-06-16",
            in_month: true,
            prescriptions,
            activities,
          },
        ],
      },
    ],
    blocks: [],
    adherence: EMPTY_MONTH_ADHERENCE,
  };
}

function renderDetail(
  reviewData: WeeklyReviewData,
  prescriptions: unknown[] = [],
  activities: unknown[] = [],
) {
  return renderVersions([reviewData], prescriptions, activities);
}

/** Renders the page with one saved version per review payload (newest first). */
function renderVersions(
  reviewDataList: WeeklyReviewData[],
  prescriptions: unknown[] = [],
  activities: unknown[] = [],
  planStatus = 200,
) {
  const versions = reviewDataList.map((reviewData, i) => ({
    review_id: i + 1,
    user_id: "default",
    week_start_date: "2026-06-15",
    week_end_date: "2026-06-21",
    review_date: "2026-06-22",
    review_data: reviewData,
    created_at: `2026-06-2${2 - i}T09:00:00`,
    agent_name: "weekly-review",
    agent_version: "1.0",
  }));
  // A fresh Response per call: a Response body can only be read once, and the
  // page now fetches the month plan alongside the review versions.
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      const payload = url.includes("/api/plan/month")
        ? monthPlan(prescriptions, activities)
        : versions;
      return Promise.resolve(
        new Response(JSON.stringify(payload), {
          status: url.includes("/api/plan/month") ? planStatus : 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }),
  );
  return render(
    <MemoryRouter initialEntries={["/weekly-reviews/2026-06-15"]}>
      <Routes>
        <Route
          path="/weekly-reviews/:weekStart"
          element={<WeeklyReviewDetail />}
        />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const LONG_22 = {
  prescription_id: 11,
  session_type: "long",
  title: "ロング 22km",
  target_km: 22,
  target_minutes: null,
  hr_high: 150,
  rating: "🟡",
  rationale: "心拍を上げないように。",
  status: "prescribed",
};

const RUN_21 = {
  activity_id: 9000000301,
  activity_name: "ラン",
  total_distance_km: 21.4,
  avg_pace_seconds_per_km: 380,
  avg_heart_rate: 146,
};

describe("WeeklyReviewDetail", () => {
  it("test_week_page_title_names_the_week_and_links_its_neighbours", async () => {
    renderDetail(fullReview);

    expect(
      await screen.findByRole("heading", { level: 1, name: "6/15〜6/21 の週" }),
    ).toBeInTheDocument();
    const link = (name: string) => screen.getByRole("link", { name });
    expect(link("← 一覧へ")).toHaveAttribute("href", "/weekly-reviews");
    expect(link("前の週")).toHaveAttribute("href", "/weekly-reviews/2026-06-08");
    expect(link("次の週")).toHaveAttribute("href", "/weekly-reviews/2026-06-22");
  });

  it("test_week_page_opens_with_the_overall_comment", async () => {
    renderDetail(fullReview);

    const overall = await screen.findByText("総じて順調です。");
    expect(screen.getByText("コーチの見立て（6/22 時点）")).toBeInTheDocument();
    const days = screen.getByRole("heading", { level: 2, name: "7日間" });
    expect(
      overall.compareDocumentPosition(days) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // What the review was weighed from is one fold, closed.
    const fold = screen.getByText("レビューの材料").closest("details");
    expect(fold).not.toHaveAttribute("open");
    expect(within(fold!).getByText("目標との整合")).toBeInTheDocument();
  });

  it("test_week_days_pair_the_plan_with_the_run", async () => {
    renderDetail(fullReview, [LONG_22], [RUN_21]);

    const run = await screen.findByRole("link", { name: /21\.4km/ });
    expect(run).toHaveAttribute("href", "/activities/9000000301");
    const day = run.closest("li");
    expect(day).toHaveTextContent("16 火");
    expect(day).toHaveTextContent("ロング 22km");
    expect(day).toHaveTextContent("6:20/km · 146bpm");
    // The prescription's own comment wins over the stored verdict (#1021).
    expect(day).toHaveTextContent("心拍を上げないように。");
    expect(day).not.toHaveTextContent("good");
    expect(screen.getByText("走った 21.4km · 1回")).toBeInTheDocument();
  });

  it("test_week_page_has_no_table_to_scroll_for_the_days", async () => {
    renderDetail(fullReview, [LONG_22]);

    const days = await screen.findByRole("region", { name: "7日間" });
    expect(within(days).getByText("ロング 22km")).toBeInTheDocument();
    expect(days.querySelector("table")).toBeNull();
  });

  it("test_empty_actuals_are_not_drawn", async () => {
    renderDetail({ ...fullReview, this_week: { note: "自由記述だけ" } });

    await screen.findByText("総じて順調です。");
    expect(screen.queryByText("実績サマリー")).not.toBeInTheDocument();
    expect(screen.queryByText("実績データがありません")).not.toBeInTheDocument();
  });

  it("test_stale_version_shows_its_own_plan", async () => {
    renderVersions(
      [
        { ...fullReview, overall: "最新版の総評です。" },
        {
          ...fullReview,
          overall: "旧版の総評です。",
          verdict: [{ date: "2026-06-16", session: "閾値走", rating: "✅" }],
        },
      ],
      [LONG_22],
    );

    expect(await screen.findByText("ロング 22km")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("版を選択:"), {
      target: { value: "1" },
    });
    expect(screen.getByText("旧版の総評です。")).toBeInTheDocument();
    expect(screen.getByText("前に保存した版のレビューです。")).toBeInTheDocument();
    expect(screen.getByText("閾値走")).toBeInTheDocument();
    expect(screen.queryByText("ロング 22km")).not.toBeInTheDocument();
  });

  it("opens the next week at its latest version", async () => {
    renderVersions(
      [
        { ...fullReview, overall: "最新版の総評です。" },
        { ...fullReview, overall: "旧版の総評です。" },
      ],
      [LONG_22],
    );
    fireEvent.change(await screen.findByLabelText("版を選択:"), {
      target: { value: "1" },
    });
    expect(screen.getByText("旧版の総評です。")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "次の週" }));
    expect(await screen.findByText("最新版の総評です。")).toBeInTheDocument();
    expect(
      screen.queryByText("前に保存した版のレビューです。"),
    ).not.toBeInTheDocument();
  });

  it("says when the plan could not be read, not that nobody ran", async () => {
    renderVersions([{ overall: "総評です。" }], [], [], 500);
    expect(
      await screen.findByText(/予定と記録を読み込めませんでした/),
    ).toBeInTheDocument();
    expect(screen.queryByText("予定も記録もありません")).not.toBeInTheDocument();
  });

  it("test_unreviewed_week_still_shows_its_days", async () => {
    renderVersions([], [LONG_22], [RUN_21]);

    expect(
      await screen.findByText("この週のレビューはありません"),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("link", { name: /21\.4km/ }),
    ).toBeInTheDocument();
  });

  it("shows the review's own rows for a week without prescriptions", async () => {
    renderDetail(fullReview);

    expect(await screen.findByText("Easy Run", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByText("good")).toBeInTheDocument();
  });

  it("test_renders_garmin_next_week_table", async () => {
    renderDetail({
      garmin_next_week: [
        { date: "2026-06-22", title: "Easy Run", type: "easy" },
        { date: "2026-06-24", title: "Interval", type: "anaerobic" },
      ],
    });

    expect(
      await screen.findByRole("heading", {
        level: 3,
        name: "来週のGarminワークアウト",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("2026-06-22")).toBeInTheDocument();
    expect(screen.getByText("Easy Run")).toBeInTheDocument();
    expect(screen.getByText("easy")).toBeInTheDocument();
    expect(screen.getByText("2026-06-24")).toBeInTheDocument();
    expect(screen.getByText("Interval")).toBeInTheDocument();
    expect(screen.getByText("anaerobic")).toBeInTheDocument();
  });

  it("test_renders_garmin_conflicts_table", async () => {
    renderDetail({
      ...fullReview,
      garmin_conflicts: [
        {
          date: "2026-06-20",
          garmin_title: "Anaerobic Base",
          reason: "ロング走の前日に高強度が入っています",
        },
      ],
    });

    // The conflicts replace the raw planned-workout table (#980).
    expect(
      await screen.findByRole("heading", {
        level: 3,
        name: "Garmin との衝突",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Anaerobic Base")).toBeInTheDocument();
    expect(
      screen.getByText("ロング走の前日に高強度が入っています"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "来週のGarminワークアウト" }),
    ).toBeNull();
  });

  it("test_renders_intensity_distribution", async () => {
    renderDetail({
      this_week: {
        volume_km: 35.5,
        intensity_distribution: { aerobic_base: 0.5, tempo: 0.25, foo_bar: 0.25 },
      },
    });

    expect(
      await screen.findByRole("heading", { level: 3, name: "実績サマリー" }),
    ).toBeInTheDocument();
    // Buckets read as Japanese shares, not "aerobic base: 0.5" (#1144)...
    expect(screen.getByText("有酸素ベース 50%")).toBeInTheDocument();
    expect(screen.getByText("テンポ 25%")).toBeInTheDocument();
    // ...and an unknown bucket still loses its underscores (#915).
    expect(screen.getByText("foo bar 25%")).toBeInTheDocument();
    expect(screen.queryByText(/aerobic_base|: 0\.5/)).not.toBeInTheDocument();
  });

  it("test_stat_tiles_rounded", async () => {
    renderDetail({ this_week: { volume_km: 42.53333333333333, run_count: 4 } });

    expect(
      await screen.findByRole("heading", { level: 3, name: "実績サマリー" }),
    ).toBeInTheDocument();
    // The raw payload carries float noise; a weekly total needs one decimal.
    expect(screen.getByText("42.5")).toBeInTheDocument();
    expect(screen.queryByText(/42\.53/)).not.toBeInTheDocument();
  });

  it("test_renders_weight_tracking_section", async () => {
    renderDetail({
      weight_tracking: {
        recent_median_kg: 79.6,
        bmi: 24.1,
        trend: "微減",
      },
    });

    expect(
      await screen.findByRole("heading", {
        level: 3,
        name: "体重トラッキング",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/79\.6/)).toBeInTheDocument();
    expect(screen.getByText(/24\.1/)).toBeInTheDocument();
    expect(screen.getByText("微減")).toBeInTheDocument();
    // No energy object -> the row is exactly the two weight cells.
    expect(screen.queryByText("平均収支")).not.toBeInTheDocument();
  });

  it("WeeklyReviewDetail shows the 平均収支 cell when weight_tracking.energy exists", async () => {
    renderDetail({
      weight_tracking: {
        recent_median_kg: 78.0,
        bmi: 28.0,
        energy: {
          mean_balance_kcal: -469,
          paired_days: 7,
          required_days: 5,
          verdict: "deeper_than_target",
        },
      },
    });

    expect(await screen.findByText("平均収支")).toBeInTheDocument();
    expect(screen.getByText("-469")).toBeInTheDocument();
    const note = screen.getByText("目標帯より赤字側 · 7日分");
    expect(note).toHaveClass("text-status-warn");
  });

  it("drops the 平均収支 cell when the skill wrote no numeric mean", async () => {
    renderDetail({
      weight_tracking: {
        recent_median_kg: 78.0,
        energy: { mean_balance_kcal: "-469", verdict: "deeper_than_target" },
      },
    });

    expect(
      await screen.findByRole("heading", { level: 3, name: "体重トラッキング" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("平均収支")).not.toBeInTheDocument();
  });

  it("test_renders_continuity_note", async () => {
    renderDetail({
      continuity_note: "前回からの継続性は良好です。",
    });

    expect(
      await screen.findByRole("heading", {
        level: 3,
        name: "前回からの継続性",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("前回からの継続性は良好です。"),
    ).toBeInTheDocument();
  });

  it("test_omits_absent_optional_sections", async () => {
    renderDetail({
      this_week: { volume_km: 35.5, run_count: 4 },
      overall: "順調です。",
    });

    // 実績サマリー is always present; the optional sections must not render.
    expect(
      await screen.findByRole("heading", { level: 3, name: "実績サマリー" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("来週のGarminワークアウト"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("体重トラッキング")).not.toBeInTheDocument();
    expect(screen.queryByText("リカバリー")).not.toBeInTheDocument();
    expect(screen.queryByText("前回からの継続性")).not.toBeInTheDocument();
    expect(screen.queryByText("週次ランプ")).not.toBeInTheDocument();
  });

  it("places 実績サマリー under the actuals group", async () => {
    renderDetail(fullReview);

    const group = await screen.findByRole("region", { name: ACTUALS_GROUP });
    expect(within(group).getByText("実績サマリー")).toBeInTheDocument();
  });

  it("test_actuals_group_title_shows_range", async () => {
    renderDetail({
      actuals_week_start: "2026-08-10",
      this_week: { volume_km: 35.5, run_count: 4 },
    });

    // The heading names the week the numbers came from...
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "実績（2026-08-10 〜 2026-08-16）",
      }),
    ).toBeInTheDocument();
    // ...instead of claiming they are the week being viewed (#931).
    expect(screen.queryByText("今週の実績")).not.toBeInTheDocument();
  });

  it("test_actuals_group_title_fallback", async () => {
    // A review saved before the field existed still gets a truthful label.
    renderDetail({ this_week: { volume_km: 35.5, run_count: 4 } });

    expect(
      await screen.findByRole("heading", { level: 2, name: "実績" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("今週の実績")).not.toBeInTheDocument();
  });

  it("still hides 目標逆算フェーズ when periodization absent", async () => {
    renderDetail({ this_week: { volume_km: 30 } });

    expect(
      await screen.findByRole("heading", { level: 3, name: "実績サマリー" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("目標逆算フェーズ")).not.toBeInTheDocument();
  });

  it("test_actuals_rendered_as_stat_tiles", async () => {
    renderDetail({ this_week: { volume_km: 42.5, run_count: 4 } });

    await screen.findByRole("heading", { level: 3, name: "実績サマリー" });

    // The figures are the shared VitalsRow now, not SUBCARD tiles (#1187):
    // one rule-separated row of mono numbers with muted unit suffixes.
    const row = screen.getByLabelText("今週の数値");
    expect(row).toHaveClass("grid", "md:grid-cols-3");

    const volume = within(row).getByText("42.5");
    expect(volume.tagName).toBe("P");
    expect(volume.textContent).toBe("42.5km");
    expect(within(row).getByText("4").textContent).toBe("4回");

    // The label is the cell caption, not a "走行距離: 42.5 km" prose row.
    expect(within(row).getByText("走行距離")).toBeInTheDocument();
    expect(screen.queryByText(/走行距離:/)).not.toBeInTheDocument();

    // No card chrome left behind.
    expect(document.querySelector(".rounded-md")).toBeNull();
  });

  it("test_weight_flag_renders_warn_chip", async () => {
    renderDetail({
      weight_tracking: {
        recent_median_kg: 79.6,
        trend: "微増",
        week_classification: "維持週",
        flag: "増加傾向",
      },
    });

    await screen.findByRole("heading", { level: 3, name: "体重トラッキング" });

    // trend / week_classification are descriptions, so they are one muted mono
    // line — no badge. Only the flag, the agent's actual concern, is marked.
    const flag = screen.getByText("増加傾向");
    expect(flag.tagName).toBe("SPAN");
    expect(flag).toHaveClass("font-bold", "text-status-warn");
    expect(flag).not.toHaveAttribute("data-tone");

    const line = flag.closest("p") as HTMLElement;
    expect(line).toHaveClass("font-mono", "text-xs", "text-ink-soft");
    expect(line).toHaveTextContent("微増 · 維持週 · 増加傾向");

    // 微増 / 維持週 are no longer badges.
    expect(screen.getByText(/微増/).closest("[data-tone]")).toBeNull();
  });

  it("test_periodization_countdown_chips", async () => {
    renderDetail({
      periodization: { weeks_to_a_race: 12, expected_phase: "基礎構築" },
    });

    await screen.findByRole("heading", { level: 3, name: "目標逆算フェーズ" });

    expect(screen.getByText(/Aレースまで 12週/)).toBeInTheDocument();
    expect(screen.getByText(/基礎構築/)).toBeInTheDocument();

    // The countdown is a muted mono line now, not a neutral badge (#1187), so
    // the card holds two paragraphs: the countdown and the expected phase.
    const card = document.getElementById("wr-periodization");
    expect(card?.querySelectorAll("p")).toHaveLength(2);
    expect(card?.querySelector("[data-tone]")).toBeNull();
    expect(screen.queryByText(/あるべきフェーズ/)).not.toBeInTheDocument();
    expect(screen.queryByText(/ギャップ/)).not.toBeInTheDocument();
  });

  it("test_periodization_garmin_phase_marked_only_on_gap", async () => {
    renderDetail({
      periodization: {
        expected_phase: "基礎構築",
        garmin_phase: "BASE",
        gap: "1 フェーズ先行",
      },
    });

    await screen.findByRole("heading", { level: 3, name: "目標逆算フェーズ" });

    // expected ("基礎構築") and Garmin ("BASE") disagree → the line is marked.
    const phase = screen.getByText("Garmin BASE");
    expect(phase.tagName).toBe("P");
    expect(phase).toHaveClass("font-bold", "text-status-warn");
    expect(phase).not.toHaveAttribute("data-tone");
  });

  it("test_prose_sections_clamped", async () => {
    renderDetail({ overall: LONG_OVERALL });

    await screen.findByRole("region", { name: "総評" });

    const toggle = screen.getByRole("button", { name: "続きを読む" });
    fireEvent.click(toggle);

    expect(screen.getByRole("button", { name: "閉じる" })).toBeInTheDocument();
    expect(screen.getByText(/10行目の総評テキストです。/)).toBeInTheDocument();
  });

  it("test_recommendations_first_visible_rest_collapsed", async () => {
    renderDetail({
      recommendations: [
        "月曜は休養に充てる",
        "水曜はテンポ走を20分",
        "日曜はロング走を90分",
      ],
    });

    await screen.findByRole("heading", { level: 2, name: "申し送り" });

    // The lead action stands on its own, outside the disclosure.
    expect(screen.getByText("月曜は休養に充てる").closest("details")).toBeNull();

    const details = screen.getByText("残りの申し送り 2件").closest("details");
    expect(details).not.toBeNull();
    expect(details!.hasAttribute("open")).toBe(false);
    expect(within(details!).getByText("水曜はテンポ走を20分")).toBeInTheDocument();
    expect(within(details!).getByText("日曜はロング走を90分")).toBeInTheDocument();

    // Opening it reveals every remaining action.
    fireEvent.click(details!.querySelector("summary")!);
    expect(details!.hasAttribute("open")).toBe(true);
  });

  it("test_weekly_review_recommendation_markdown", async () => {
    renderDetail({
      recommendations: ["**26km を既定**とする", "補強は **25分**"],
    });

    await screen.findByRole("heading", { level: 2, name: "申し送り" });

    // The lead action and the folded ones are markdown, not raw asterisks.
    expect(screen.getByText("26km を既定").tagName).toBe("STRONG");
    const details = screen.getByText("残りの申し送り 1件").closest("details");
    expect(within(details!).getByText("25分").tagName).toBe("STRONG");
    expect(document.body.textContent).not.toContain("**");
  });

  it("test_weekly_review_gap_markdown", async () => {
    renderDetail({
      periodization: {
        expected_phase: "デロード",
        garmin_phase: "ベース",
        gap: "従い **9/27 は 26km を既定**とし",
      },
    });

    await screen.findByRole("heading", { level: 3, name: "目標逆算フェーズ" });

    expect(screen.getByText("9/27 は 26km を既定").tagName).toBe("STRONG");
    expect(document.body.textContent).not.toContain("**");
  });

  it("test_unknown_week_shows_empty_state", async () => {
    // A week nobody reviewed (or a mistyped URL): the API answers 200 [].
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("[]", {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    render(
      <MemoryRouter initialEntries={["/weekly-reviews/2020-01-01"]}>
        <Routes>
          <Route
            path="/weekly-reviews/:weekStart"
            element={<WeeklyReviewDetail />}
          />
        </Routes>
      </MemoryRouter>,
    );

    // Previously this rendered nothing at all — a white page (#914).
    expect(
      await screen.findByText("この週のレビューはありません"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "週次レビュー一覧へ" }),
    ).toHaveAttribute("href", "/weekly-reviews");
  });

  it("test_weekly_review_hr_discipline_wraps", async () => {
    renderDetail({
      this_week: { volume_km: 35.5, hr_discipline: LONG_HR_DISCIPLINE },
    });

    await screen.findByRole("heading", { level: 3, name: "実績サマリー" });

    // The sentence is prose, not a tag: as a `shrink-0` mono chip it kept one
    // line and ran 100px past the content width, widening the page (#1144).
    const text = screen.getByText(LONG_HR_DISCIPLINE);
    expect(text.tagName).toBe("P");
    expect(text).not.toHaveClass("shrink-0");
    expect(text).not.toHaveAttribute("data-tone");
  });

  it("test_weekly_review_expected_phase_wraps", async () => {
    renderDetail({ periodization: { expected_phase: LONG_PHASE } });

    await screen.findByRole("heading", { level: 3, name: "目標逆算フェーズ" });

    const text = screen.getByText(`想定 ${LONG_PHASE}`);
    expect(text.tagName).toBe("P");
    expect(text).not.toHaveClass("shrink-0");
    expect(text).not.toHaveAttribute("data-tone");
  });

});
