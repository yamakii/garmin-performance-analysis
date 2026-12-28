import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "../../test/utils";
import { addDays } from "../dates";
import NextGoal from "./NextGoal";

const TODAY = "2026-04-01";
const RACE_DAY = "2026-05-10";
const TARGET = 12600; // 3:30:00

const race = (changes: Record<string, unknown> = {}) => ({
  goal_id: 1,
  race_name: "見本マラソン",
  race_date: RACE_DAY,
  priority: "A",
  goal_type: "marathon",
  distance_km: 42.195,
  target_time_seconds: TARGET,
  result_time_seconds: null,
  status: "active",
  notes: "はじめての大会。\n【本番の運び】前半は抑えて入る。",
  ...changes,
});

const HALF = race({
  goal_id: 2,
  race_name: "見本ハーフ",
  race_date: "2026-03-20",
  priority: "B",
  distance_km: 21.0975,
  target_time_seconds: 6000,
  official_net_seconds: 5900,
  official_status: "provisional",
  status: "completed",
  notes: null,
});

const OLD_HALF = race({
  ...HALF,
  goal_id: 3,
  race_name: "去年のハーフ",
  race_date: "2025-03-20",
  target_time_seconds: null,
  official_net_seconds: 6200,
  official_status: "final",
});

const PROFILE = {
  current_focus: "脚の持ちを伸ばす。",
  focus_notes:
    "【守ること】\n1. 急に伸ばさない。\n2. 痛いときは止める。\n【ペース】T 4:40/km、I 4:20/km（10kmから計算）。暑い日は落とす。\n【週の型】入れ替えてよい。火=質／水=ジョグ50分／木=イージー／土=休み／日=ロング／月=休み。\n【靴】軽い靴は速い日だけ。長い日は別の靴。",
  updated_at: "2026-03-30 08:00:00",
};

const RETRO = (id: number, end: string, words: string) => ({
  retro_id: id,
  season_label: `第${id}期`,
  period_start: "2025-01-01",
  period_end: end,
  narrative: `${words}のできごと。`,
  key_learnings: `${words}の学び。`,
});

interface Setup {
  goals?: unknown[];
  predicted?: number | null;
  without?: string[];
  changes?: Record<string, unknown>;
  /** The day of the race the server predicts. */
  raceDay?: string;
}

/** Runs every other day; the half on 3/20 lifted the curve. */
const DAYS = Array.from({ length: 40 }, (_, index) =>
  addDays("2026-01-13", index * 2),
).filter((date) => date <= TODAY);

function open({
  goals = [race(), HALF, OLD_HALF],
  predicted = 12300,
  without = [],
  changes = {},
  raceDay = RACE_DAY,
}: Setup = {}) {
  const goal = {
    race_name: "見本マラソン",
    race_date: raceDay,
    distance_km: 42.195,
    target_time_seconds: TARGET,
  };
  const served: Record<string, unknown> = {
    "/api/goal": {
      profile: PROFILE,
      goals,
      retrospectives: [
        RETRO(1, "2025-06-30", "古い期間"),
        RETRO(2, "2026-03-22", "新しい期間"),
      ],
    },
    "/api/race-readiness": {
      current_vdot: predicted == null ? null : 45,
      vdot_source: predicted == null ? null : "objective",
      predicted_times:
        predicted == null
          ? {}
          : { full: predicted, half: 5910, race_10k: 2680, race_5k: 1290 },
      goal,
      progress:
        predicted == null ? null : { predicted_time_seconds: predicted },
    },
    "/api/race-prediction-history": {
      goal,
      source: "objective",
      series: DAYS.map((date) => {
        const seconds = date < "2026-03-20" ? 13800 : (predicted ?? 13800);
        return {
          date,
          vdot: 45,
          predicted_time_seconds: seconds,
          gap_seconds: seconds - TARGET,
        };
      }),
    },
    "/api/trends/objective-fitness": {
      objective_curve: DAYS.map((date) =>
        date < "2026-03-20"
          ? { date, vdot: 40, source_distance_km: 5 }
          : { date, vdot: 45, source_distance_km: 21 },
      ),
      garmin_vo2max: [],
      optimism_gap: null,
    },
    "/api/plan/blocks": [
      {
        block_id: 1,
        phase: "build",
        title: "見本の積み上げ",
        start_date: "2026-03-23",
        end_date: "2026-04-19",
      },
      {
        block_id: 2,
        phase: "recovery",
        title: "済んだ期間",
        start_date: "2026-03-01",
        end_date: "2026-03-22",
      },
    ],
    ...changes,
  };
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
      <NextGoal today={TODAY} />
    </MemoryRouter>,
  );
}

afterEach(() => vi.unstubAllGlobals());

const OUT = ".nx-out, .nx-t-out, .nx-f-out";

describe("NextGoal", () => {
  it("test_goal_opens_with_prediction_and_gap", async () => {
    const { container } = open();
    await screen.findByText("いまの予測");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "見本マラソン 5月10日 あと39日",
    );
    const lead = container.querySelector(".nx-lead");
    expect(lead).toHaveTextContent("3:25:00");
    // What it was worked out from sits with the number, what it leaves out below.
    expect(lead).toHaveTextContent("3月20日の見本ハーフから換算");
    expect(container.querySelector(".nx-statement")).toHaveTextContent(
      "目標の3:30:00より5分00秒速い",
    );
    expect(screen.getByText(/21kmより先の脚の持ち/)).toBeInTheDocument();
    expect(container.querySelectorAll(OUT)).toHaveLength(0);
  });

  it("test_goal_behind_target", async () => {
    const { container } = open({ predicted: 13200 });
    await screen.findByText("いまの予測");
    expect(container.querySelector(".nx-statement")).toHaveTextContent(
      "目標の3:30:00より10分00秒遅い",
    );
    expect(container.querySelector(OUT)).toHaveTextContent("10分00秒遅い");
    expect(
      await screen.findByText(/点線は、レースの日に目標へ届くまで/),
    ).toBeInTheDocument();
    expect(container.querySelector(".nx-figure .nx-s-guide")).not.toBeNull();
  });

  it("test_goal_less_than_a_minute_behind_stays_ink", async () => {
    const { container } = open({ predicted: TARGET + 59 });
    await screen.findByText("59秒遅い");
    expect(container.querySelectorAll(OUT)).toHaveLength(0);
  });

  it("test_goal_race_finished", async () => {
    const day = "2026-03-29";
    const { container } = open({
      raceDay: day,
      goals: [
        race({ race_date: day, official_net_seconds: 12720, official_status: "provisional" }),
        HALF,
      ],
    });
    await screen.findByText("記録");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("3日前");
    expect(container.querySelector(".nx-lead")).toHaveTextContent(
      "3:32:00ネットタイムの速報",
    );
    expect(container.querySelector(".nx-statement")).toHaveTextContent(
      "目標の3:30:00より2分00秒遅い",
    );
    // A race that is over is not a warning, and nothing is predicted for it.
    expect(container.querySelectorAll(OUT)).toHaveLength(0);
    expect(screen.queryByText("いまの予測")).not.toBeInTheDocument();
    expect(await screen.findByText(/青い点は記録/)).toBeInTheDocument();
    expect(screen.queryByText("本番までの道のり")).not.toBeInTheDocument();
  });

  it("test_goal_race_day_before_and_after_the_run", async () => {
    const before = open({ goals: [race({ race_date: TODAY })] });
    await screen.findByText("いまの予測");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("今日");
    before.unmount();
    open({ goals: [race({ race_date: TODAY, result_time_seconds: 12500 })] });
    expect(await screen.findByText(/^時計のタイム/)).toBeInTheDocument();
  });

  it("test_goal_past_race_without_a_time", async () => {
    open({ goals: [race({ race_date: "2026-03-29" })] });
    expect(await screen.findByText("記録はまだありません")).toBeInTheDocument();
  });

  it("test_goal_without_a_race", async () => {
    open({
      goals: [],
      changes: {
        "/api/race-prediction-history": { goal: null, source: null, series: [] },
      },
    });
    await screen.findByText("いまフルを走るなら");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "目標のレースはまだありません",
    );
    expect(screen.getByText(/^目標のレースは、Claudeで/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "守ること" })).toBeInTheDocument();
  });

  it("test_goal_without_a_prediction_shows_the_target", async () => {
    const { container } = open({ predicted: null });
    await screen.findByText("予測はまだ出せません");
    expect(container.querySelector(".nx-lead")).toHaveTextContent("目標3:30:00");
  });

  it("test_goal_keeps_rules_races_and_lessons", async () => {
    const { container } = open();
    await screen.findByRole("heading", { name: "守ること" });
    expect(screen.getByText("急に伸ばさない。").tagName).toBe("LI");
    expect(screen.getByRole("row", { name: /閾値（T）.*4:40\/km/ })).toBeInTheDocument();
    expect(container.querySelectorAll(".nx-weekdays li")).toHaveLength(7);
    // Everything else is one press away, its first sentence as the hint.
    const shoes = screen.getByText("靴").closest("details");
    expect(shoes).toHaveTextContent("軽い靴は速い日だけ。長い日は別の靴。");
    expect(screen.getByRole("heading", { name: "本番の運び" })).toBeInTheDocument();

    expect(screen.getByText(/2025年3月20日のハーフより5分00秒速く/)).toBeInTheDocument();
    const old = screen.getByRole("row", { name: /去年のハーフ/ });
    expect(within(old).getByText("1:43:20")).toBeInTheDocument();

    expect(screen.getByText("新しい期間の学び。").closest("details")).toBeNull();
    expect(screen.getByText("古い期間の学び。").closest("details")).not.toBeNull();
    expect(await screen.findByText("いま2/4週目")).toBeInTheDocument();
    expect(screen.queryByText(/済んだ期間/)).not.toBeInTheDocument();
  });

  it("test_goal_pressing_a_day_shows_its_prediction", async () => {
    open();
    const figure = await screen.findByRole("slider", { name: "予測タイムの推移" });
    fireEvent.pointerDown(figure, { clientX: 0 });
    expect(screen.getByText("1月13日 火曜")).toBeInTheDocument();
    expect(screen.getByText(/1\/13の5km区間から/)).toBeInTheDocument();
    expect(within(figure).getByText("3:50:00")).toBeInTheDocument();
    expect(
      within(figure).getByText("目標の3:30:00より20分00秒遅い"),
    ).toBeInTheDocument();
  });

  it("test_goal_failed_readings_leave_the_rest", async () => {
    open({
      without: ["/api/race-readiness", "/api/race-prediction-history", "/api/plan/blocks"],
    });
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(3));
    expect(screen.getByText("脚の持ちを伸ばす。")).toBeInTheDocument();
  });

  it("test_goal_prediction_stands_without_the_curve", async () => {
    const { container } = open({ without: ["/api/trends/objective-fitness"] });
    await screen.findByText("いまの予測");
    expect(container.querySelector(".nx-lead")).toHaveTextContent(
      "直近90日でいちばん速い走りから換算",
    );
  });

  it("test_goal_names_the_stretch_of_a_longer_race", async () => {
    const { container } = open({
      changes: {
        "/api/trends/objective-fitness": {
          objective_curve: [
            { date: "2026-03-01", vdot: 40, source_distance_km: 5 },
            { date: "2026-03-20", vdot: 45, source_distance_km: 10 },
          ],
          garmin_vo2max: [],
          optimism_gap: null,
        },
      },
    });
    await screen.findByText("いまの予測");
    expect(container.querySelector(".nx-lead")).toHaveTextContent(
      "3月20日の見本ハーフの10km区間から換算",
    );
  });

  it("test_goal_says_why_there_is_no_history", async () => {
    // Two A races: the page opens with the nearer, the server predicts the other.
    open({ raceDay: "2026-11-01" });
    expect(
      await screen.findByText(/最後に登録したレースの分だけ出ます/),
    ).toBeInTheDocument();
  });
});
