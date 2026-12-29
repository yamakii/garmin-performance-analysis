import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { energyBalanceFixture } from "../../test/energyBalanceFixture";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "../../test/utils";
import { addDays } from "../dates";
import NextCondition from "./NextCondition";

const TODAY = "2026-03-31"; // a Tuesday
const FIRST = "2026-02-02";
const COUNT = 58;

interface Morning {
  resting_hr: number | null;
  training_readiness: number | null;
}

function wellness(changes: Record<string, Partial<Morning>> = {}) {
  return Array.from({ length: COUNT }, (_, index) => {
    const date = addDays(FIRST, index);
    return {
      date,
      resting_hr: 45,
      hrv_overnight_ms: 60,
      sleep_seconds: 25200,
      sleep_score: 80,
      training_readiness: 60,
      body_battery_high: 88,
      ...changes[date],
    };
  });
}

const metric = (name: string, mean: number, std: number) => ({
  metric: name,
  mean,
  std,
  today: mean,
  z: 0,
  flag: "within",
  adverse: false,
  n: 30,
});

function payloads(days: unknown): Record<string, unknown> {
  return {
    "/api/daily-wellness": days,
    "/api/wellness-baseline-deviation": {
      date: TODAY,
      rhr: metric("rhr", 45, 5),
      hrv: metric("hrv", 60, 10),
      readiness: metric("readiness", 60, 20),
      overall_flag: false,
    },
    "/api/training-load": {
      current: { acwr: 1.05, status: "optimal" },
      trend: {
        weeks: Array.from({ length: 9 }, (_, week) => ({
          week_start: addDays(FIRST, week * 7),
          load_km: 40 + week,
          acwr: 1,
          status: "optimal",
        })),
      },
    },
    "/api/recovery-trend": {
      hrv: { hrv_below_baseline_days: 0 },
      series: [],
    },
    "/api/activities": [
      {
        activity_id: 1,
        activity_date: "2026-03-15",
        total_distance_km: 21.1,
        race_name: "見本ハーフ",
        session_type: "race",
        purpose: null,
      },
      {
        activity_id: 2,
        activity_date: "2026-03-30",
        total_distance_km: 24,
        race_name: null,
        session_type: "long_run",
        purpose: null,
      },
    ],
    "/api/body-composition-trend": {
      weeks: 12,
      series: [
        { date: "2026-01-10", weight_kg: 70, fat_mass: 15, lean_mass: 55 },
        { date: "2026-03-30", weight_kg: 69, fat_mass: 14, lean_mass: 55 },
      ],
      change: { muscle_loss_warning: false },
      lean_pwr: null,
    },
    "/api/weight-goal": null,
    "/api/energy-balance": energyBalanceFixture(),
    "/api/form-anomaly-flags": {
      weeks: 2,
      scanned: 7,
      limited: false,
      flags: [],
    },
  };
}

function open(
  days: unknown,
  without: string[] = [],
  changes: Record<string, unknown> = {},
) {
  const served = { ...payloads(days), ...changes };
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      const path = url.split("?")[0];
      return Promise.resolve(
        without.includes(path)
          ? new Response("{}", { status: 500 })
          : new Response(JSON.stringify(served[path])),
      );
    }),
  );
  return render(
    <MemoryRouter>
      <NextCondition today={TODAY} />
    </MemoryRouter>,
  );
}

const OUT = '.nx-out, .nx-t-out, .nx-f-out';

afterEach(() => vi.unstubAllGlobals());

describe("NextCondition", () => {
  it("test_good_morning_has_no_red", async () => {
    const { container } = open(wellness());
    await screen.findByText(/どれもいつもの範囲です/);
    await screen.findByText("1週間に走った距離 km");
    expect(container.querySelectorAll(OUT)).toHaveLength(0);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "3月31日 火曜の朝",
    );
  });

  it("test_number_dot_and_sentence_agree_on_a_low_morning", async () => {
    const { container } = open(
      wellness({
        [TODAY]: { resting_hr: 53 },
        "2026-02-20": { training_readiness: 10 },
      }),
    );
    await screen.findByText(/今朝は安静時心拍が、いつもの範囲を外れています/);
    expect(container.querySelector(".nx-lead .nx-out")).toHaveTextContent("53");
    // One dot: the single low readiness in February stays grey.
    expect(container.querySelectorAll("circle.nx-f-out")).toHaveLength(1);
    expect(screen.getByText(/昨日は24.0km走りました/)).toBeInTheDocument();
  });

  it("test_large_number_says_how_long_it_has_been_out", async () => {
    const { container } = open(
      wellness({
        "2026-03-29": { training_readiness: 20 },
        "2026-03-30": { training_readiness: 20 },
        [TODAY]: { training_readiness: 20, resting_hr: 53 },
      }),
    );
    await screen.findByText(/準備度は3日続けて外れています/);
    const leads = [...container.querySelectorAll(".nx-lead")].map(
      (lead) => lead.textContent,
    );
    // The longer one comes first.
    expect(leads).toEqual([
      "準備度203日続けていつも40–80",
      "安静時心拍53今日が1日目いつも40–50",
      "HRV60msいつも50–70",
    ]);
  });

  it("test_highest_load_stays_inside_the_figure", async () => {
    const load = payloads(null)["/api/training-load"] as {
      trend: { weeks: { acwr: number }[] };
    };
    load.trend.weeks[7].acwr = 1.72;
    open(wellness(), [], { "/api/training-load": load });
    const figure = await screen.findByRole("slider", { name: "体調の8週間" });
    // Last week, two days from the right edge: no room on that side.
    expect(await within(figure).findByText("1.72")).toHaveAttribute(
      "text-anchor",
      "end",
    );
  });

  it("test_week_in_progress_is_stated_in_the_header", async () => {
    open(wellness());
    const figure = await screen.findByRole("slider", { name: "体調の8週間" });
    // The ninth week is two days old: 48 km, in the header and on no bar.
    expect(await within(figure).findByText("48.0")).toBeInTheDocument();
    expect(within(figure).getByText(/今週ここまで/)).toBeInTheDocument();
    expect(within(figure).queryByText("48")).not.toBeInTheDocument();
    expect(within(figure).getByText("47")).toBeInTheDocument();
  });

  it("test_events_are_named_under_the_figure", async () => {
    open(wellness());
    expect(await screen.findByText("見本ハーフ")).toBeInTheDocument();
    expect(screen.getByText("24km")).toBeInTheDocument();
  });

  it("test_pressing_a_day_shows_that_days_values", async () => {
    open(wellness({ "2026-03-30": { resting_hr: 51 } }));
    const figure = await screen.findByRole("slider", { name: "体調の8週間" });
    // 350px for 58 days: the 57th day is centred at 341px.
    fireEvent.pointerDown(figure, { clientX: 341 });
    expect(screen.getByText("3月30日 月曜")).toBeInTheDocument();
    // One day out stays black, so its row says it in words.
    expect(within(figure).getByText(/いつも40–50より高い/)).toBeInTheDocument();
    expect(within(figure).getByText("51")).toBeInTheDocument();
    expect(figure).toHaveAttribute(
      "aria-valuetext",
      expect.stringContaining("安静時心拍 51"),
    );

    fireEvent.keyDown(figure, { key: "ArrowLeft" });
    expect(screen.getByText("3月29日 日曜")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "1つ次" }));
    expect(screen.getByText("3月30日 月曜")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "最新に戻す" }));
    expect(screen.queryByText("3月30日 月曜")).not.toBeInTheDocument();
  });

  it("test_failed_reading_leaves_the_rest", async () => {
    open(wellness(), ["/api/training-load", "/api/body-composition-trend"]);
    await screen.findByText(/どれもいつもの範囲です/);
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(2));
    expect(screen.getByText(/走った距離と負荷を読み込めませんでした/)).toBeInTheDocument();
    expect(screen.getByText("睡眠")).toBeInTheDocument();
    expect(await screen.findByText(/いつもと違う動きは出ていません/)).toBeInTheDocument();
  });

  it("test_page_without_the_usual_range_judges_nothing", async () => {
    const { container } = open(wellness({ [TODAY]: { resting_hr: 70 } }), [
      "/api/wellness-baseline-deviation",
    ]);
    await screen.findByText(/いつもの範囲を読み込めませんでした/);
    expect(screen.getAllByText("70").length).toBeGreaterThan(0);
    expect(container.querySelectorAll(OUT)).toHaveLength(0);
  });

  it("test_no_records_yet", async () => {
    open([]);
    expect(await screen.findByText("朝の記録がまだありません。")).toBeInTheDocument();
  });

  it("test_day_without_a_meal_log_is_a_cross_with_its_reason", async () => {
    const fixture = energyBalanceFixture();
    fixture.days[2] = {
      ...fixture.days[2],
      used: false,
      balance_kcal: null,
      intake_status: "not_logged",
    };
    fixture.window.excluded = [{ date: "2026-09-21", reason: "not_logged" }];
    const served = payloads(wellness());
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        const path = url.split("?")[0];
        return Promise.resolve(
          new Response(
            JSON.stringify(
              path === "/api/energy-balance" ? fixture : served[path],
            ),
          ),
        );
      }),
    );
    const { container } = render(
      <MemoryRouter>
        <NextCondition today={TODAY} />
      </MemoryRouter>,
    );
    expect(await screen.findByText(/×の日: 09\/21 記録なし/)).toBeInTheDocument();
    expect(container.querySelectorAll(".nx-s-cross")).toHaveLength(1);
  });

  it("test_goal_reaches_the_weight_figure", async () => {
    open(wellness(), [], {
      "/api/weight-goal": {
        target_weight_kg: 58,
        target_date: "2026-09-01",
        weekly_change_kg: 0.25,
      },
    });
    expect(await screen.findByText("目標 58.0")).toBeInTheDocument();
  });

  it("test_failed_goal_is_said_and_the_weight_stays", async () => {
    open(wellness(), ["/api/weight-goal"]);
    await screen.findByText(/目標体重/);
    expect(await screen.findByText("69.0kg")).toBeInTheDocument();
  });
});
