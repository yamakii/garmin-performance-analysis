"""API tests for the recovery / body-composition endpoints (Issue #502)."""

import pytest
from fastapi.testclient import TestClient

from garmin_web.app import create_app


@pytest.mark.integration
def test_recovery_trend_endpoint_returns_series(recovery_db_path):
    client = TestClient(create_app(db_path=recovery_db_path))
    response = client.get("/api/recovery-trend")

    assert response.status_code == 200
    payload = response.json()

    assert set(payload) >= {"weeks", "rhr", "hrv", "series"}

    # Series is non-empty and date-ascending with the recovery markers.
    series = payload["series"]
    assert isinstance(series, list)
    assert len(series) == 5
    assert [p["date"] for p in series] == sorted(p["date"] for p in series)
    for point in series:
        assert set(point) >= {"date", "resting_hr", "hrv_overnight_ms"}

    # RHR summary block carries the 7d / 30d medians + trend classification.
    rhr = payload["rhr"]
    assert set(rhr) >= {"median_7d", "median_30d", "rhr_trend"}

    # HRV block flags the two consecutive nights below baseline as under-recovery.
    hrv = payload["hrv"]
    assert set(hrv) >= {
        "latest_ms",
        "status",
        "hrv_below_baseline_days",
        "under_recovery",
    }
    assert hrv["hrv_below_baseline_days"] == 2
    assert hrv["under_recovery"] is True


@pytest.mark.integration
def test_body_composition_trend_endpoint(body_composition_db_path):
    client = TestClient(create_app(db_path=body_composition_db_path))
    response = client.get("/api/body-composition-trend")

    assert response.status_code == 200
    payload = response.json()

    assert set(payload) >= {"weeks", "series", "change", "lean_pwr"}

    # Series carries the weight + fat/lean decomposition, date-ascending.
    series = payload["series"]
    assert len(series) == 4
    assert [p["date"] for p in series] == sorted(p["date"] for p in series)
    for point in series:
        assert set(point) >= {"date", "weight_kg", "fat_mass", "lean_mass"}

    # The "change" key exists and reports a net weight loss over the window.
    change = payload["change"]
    assert set(change) >= {
        "delta_weight",
        "delta_fat",
        "delta_lean",
        "muscle_loss_warning",
    }
    assert change["delta_weight"] is not None
    assert change["delta_weight"] < 0

    # FTP row present -> lean power-to-weight is computed (non-null).
    assert payload["lean_pwr"] is not None


@pytest.mark.integration
def test_recovery_status_endpoint_unknown_when_empty(empty_recovery_db_path):
    client = TestClient(create_app(db_path=empty_recovery_db_path))
    response = client.get("/api/recovery-status")

    assert response.status_code == 200
    payload = response.json()

    # No daily_wellness rows -> go-by-feel unknown recommendation.
    assert payload["recommendation"] == "unknown"
    assert payload["date"] is None


@pytest.mark.integration
def test_energy_balance_endpoint_passes_through(energy_balance_db_path):
    client = TestClient(create_app(db_path=energy_balance_db_path))
    response = client.get("/api/energy-balance", params={"end_date": "2026-09-25"})

    assert response.status_code == 200
    payload = response.json()

    window = payload["window"]
    assert window["status"] == "ok"
    assert window["paired_days"] == 7
    assert window["mean_balance_kcal"] == -469
    assert window["excluded"] == []

    target = payload["target"]
    assert target["weight_mode"] == "維持"
    assert target["verdict"] == "deeper_than_target"

    # Only the 7 window days are in the window; 09-26 is still open.
    in_window = [d["date"] for d in payload["days"] if d["in_window"]]
    assert in_window == [f"2026-09-{day}" for day in range(19, 26)]


@pytest.mark.integration
def test_daily_wellness_endpoint_returns_sleep_and_readiness(recovery_db_path):
    client = TestClient(create_app(db_path=recovery_db_path))
    response = client.get("/api/daily-wellness?weeks=2")

    assert response.status_code == 200
    days = response.json()
    assert 15 <= len(days) <= 21
    assert days[-1]["sleep_seconds"] == 25920
    assert days[-1]["sleep_score"] == 72
    assert days[-1]["training_readiness"] == 72
    assert days[-1]["body_battery_high"] == 78
    assert days[0]["resting_hr"] is None


@pytest.mark.integration
def test_daily_wellness_endpoint_empty(empty_recovery_db_path):
    client = TestClient(create_app(db_path=empty_recovery_db_path))
    assert client.get("/api/daily-wellness").json() == []
