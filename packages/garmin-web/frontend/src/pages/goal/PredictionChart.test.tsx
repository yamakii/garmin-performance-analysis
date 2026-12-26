import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RacePredictionHistory } from "../../types";
import PredictionChart from "./PredictionChart";

const served = vi.hoisted(() => ({ data: null as unknown }));

vi.mock("../../api/hooks", () => ({
  useRacePredictionHistory: () => ({ data: served.data }),
}));
vi.mock("../../components/EChart", () => ({ default: () => null }));

const SLOPE_KEY = "目標に届くのに必要な縮め方";

function renderWith(predicted: number, target: number | null = 16200) {
  served.data = {
    goal: {
      race_name: "見本マラソン",
      race_date: "2027-02-14",
      distance_km: 42.195,
      target_time_seconds: target,
    },
    source: "objective",
    series: [
      {
        date: "2026-09-15",
        vdot: 45,
        predicted_time_seconds: predicted,
        gap_seconds: 0,
      },
    ],
  } satisfies RacePredictionHistory;
  return render(<PredictionChart />);
}

describe("PredictionChart", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-09-20T12:00:00") });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not call a prediction older than 90 days the current one", () => {
    vi.setSystemTime(new Date("2026-12-14T12:00:00"));
    const { unmount } = renderWith(14700);
    expect(screen.getByText(/いまの予測は/)).toBeInTheDocument();
    unmount();

    vi.setSystemTime(new Date("2026-12-15T12:00:00"));
    renderWith(14700);
    expect(screen.queryByText(/いまの予測は/)).toBeNull();
  });

  it("test_prediction_lead_names_the_gap", () => {
    const { container, unmount } = renderWith(14700);
    expect(container).toHaveTextContent(
      "いまの予測は、目標より 25分00秒 速いです。",
    );
    expect(screen.getByText("予測タイム（下が速い）")).toBeInTheDocument();
    expect(screen.queryByText(SLOPE_KEY)).toBeNull();
    unmount();

    renderWith(16334);
    expect(document.body).toHaveTextContent("目標より 2分14秒 遅いです。");
    expect(screen.getByText(SLOPE_KEY)).toBeInTheDocument();
  });

  it("says so when the prediction is the target, and nothing without one", () => {
    const { unmount } = renderWith(16200);
    expect(document.body).toHaveTextContent("いまの予測は、目標と同じです。");
    unmount();

    renderWith(16200, null);
    expect(screen.queryByText(/いまの予測は/)).toBeNull();
  });
});
