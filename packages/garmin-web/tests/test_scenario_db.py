"""The made-up database of the weekly Web look answers on every page (#1856)."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from scenario_db import build

from garmin_web.app import create_app

LIST_ENDPOINTS = (
    "/api/activities",
    "/api/energy-balance",
    "/api/goal",
    "/api/plan/blocks",
    "/api/plan/month",
    "/api/race-readiness",
    "/api/recovery-status",
    "/api/training-load",
    "/api/trends/easy-pace",
    "/api/trends/heat-adjusted",
    "/api/trends/narration/weeks",
    "/api/trends/objective-fitness",
    "/api/weekly-reviews",
)


@pytest.mark.integration
def test_scenario_db_opens_every_run(tmp_path: Path) -> None:
    path = tmp_path / "full.duckdb"
    runs = build(path, "full", history_days=30)
    client = TestClient(create_app(db_path=path))

    assert {"no_heart_rate", "indoor_no_gps", "very_short", "race_full"} <= set(runs)
    for name, activity_id in runs.items():
        for part in ("", "/report", "/time-series?metrics=heart_rate"):
            response = client.get(f"/api/activities/{activity_id}{part}")
            assert response.status_code == 200, f"{name}{part}: {response.text}"
    for endpoint in LIST_ENDPOINTS:
        assert client.get(endpoint).status_code == 200, endpoint

    weeks = client.get("/api/trends/narration/weeks").json()
    notes = [
        client.get(
            "/api/trends/narration/versions",
            params={"granularity": "week", "period_start": week["period_start"]},
        ).json()
        for week in weeks
    ]
    assert [len(versions) for versions in notes] == [2, 1]
    assert notes[0][0]["page_records"]["sessions"]
    assert "page" not in notes[1][0]["analysis_data"]
    used = [d["used"] for d in client.get("/api/energy-balance").json()["days"]]
    assert True in used
    assert False in used

    def gct_status(name: str) -> str:
        report = client.get(f"/api/activities/{runs[name]}/report").json()
        return next(s["status"] for s in report["signals"] if s["metric"] == "gct")

    assert gct_status("two_runs_evening") in ("within", "edge")
    assert gct_status("form_outside") == "outside"
    assert gct_status("no_form_sensor") == "insufficient"


@pytest.mark.integration
@pytest.mark.parametrize("kind", ["sparse", "empty"])
def test_sparse_and_empty_db_answer_every_list_page(tmp_path: Path, kind: str) -> None:
    path = tmp_path / f"{kind}.duckdb"
    build(path, kind)
    client = TestClient(create_app(db_path=path))

    for endpoint in LIST_ENDPOINTS:
        assert client.get(endpoint).status_code == 200, endpoint
