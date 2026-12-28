"""API tests for GET /api/training-load (Issue #363)."""

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from garmin_web.app import create_app


@pytest.mark.integration
def test_training_load_endpoint_shape(training_load_db_path):
    client = TestClient(create_app(db_path=training_load_db_path))
    response = client.get("/api/training-load")

    assert response.status_code == 200
    payload = response.json()

    # Top-level keys: current snapshot + weekly trend.
    assert set(payload) == {"current", "trend"}

    # Current ACWR snapshot keys/types.
    current = payload["current"]
    assert set(current) >= {
        "acute_load_7d",
        "chronic_load_28d_weekly",
        "acwr",
        "status",
        "load_metric",
    }
    assert isinstance(current["acute_load_7d"], (int, float))
    assert isinstance(current["chronic_load_28d_weekly"], (int, float))
    assert isinstance(current["acwr"], (int, float))
    assert current["load_metric"] == "distance_km"
    # Steady ~20 km/week -> optimal range (~1.0).
    assert current["status"] == "optimal"

    # Trend has a chronological weeks array of week buckets.
    trend = payload["trend"]
    assert "weeks" in trend
    weeks = trend["weeks"]
    assert isinstance(weeks, list)
    assert len(weeks) == 12  # default lookback_weeks
    for week in weeks:
        assert set(week) >= {"week_start", "load_km", "acwr", "status"}
        assert isinstance(week["week_start"], str)
        assert isinstance(week["load_km"], (int, float))


@pytest.mark.integration
def test_training_load_high_risk(training_load_high_risk_db_path):
    client = TestClient(create_app(db_path=training_load_high_risk_db_path))
    response = client.get("/api/training-load")

    assert response.status_code == 200
    payload = response.json()

    # A recent volume spike pushes the current ACWR into the high-risk band.
    current = payload["current"]
    assert current["status"] == "high_risk"
    assert current["acwr"] > 1.5


@pytest.mark.integration
def test_daily_load_keeps_the_last_runs_value_on_rest_days(training_load_db_path):
    client = TestClient(create_app(db_path=training_load_db_path))
    today = date.today()
    response = client.get(
        "/api/training-load/daily", params={"end_date": today.isoformat(), "days": 9}
    )

    assert response.status_code == 200
    days = response.json()
    assert [day["date"] for day in days] == [
        (today - timedelta(days=back)).isoformat() for back in range(8, -1, -1)
    ]
    # The latest run was yesterday: today carries it, and equals the snapshot.
    current = client.get("/api/training-load").json()["current"]
    assert days[-1]["acwr"] == days[-2]["acwr"] == current["acwr"]
    assert days[-1]["acute_load_7d"] == current["acute_load_7d"]


@pytest.mark.integration
def test_daily_load_is_empty_before_the_first_run(training_load_db_path):
    client = TestClient(create_app(db_path=training_load_db_path))
    before = date.today() - timedelta(days=90)
    days = client.get(
        "/api/training-load/daily", params={"end_date": before.isoformat(), "days": 2}
    ).json()

    assert [day["acwr"] for day in days] == [None, None]
