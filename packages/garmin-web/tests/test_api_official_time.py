"""The official time of a race reaches the goal page and the run list."""

import duckdb
import pytest
from fastapi.testclient import TestClient

from garmin_web.app import create_app

_NET, _GROSS, _WATCH = 15980, 16100, 16000


@pytest.mark.integration
def test_goal_and_run_list_carry_the_official_time(goal_db_path) -> None:
    """Beside the watch's time, never in its place: the page marks which is which."""
    conn = duckdb.connect(str(goal_db_path))
    try:
        conn.execute(
            "CREATE TABLE activities (activity_id BIGINT, activity_date DATE, "
            "activity_name VARCHAR, location_name VARCHAR, "
            "total_distance_km DOUBLE, total_time_seconds INTEGER, "
            "avg_pace_seconds_per_km DOUBLE, avg_heart_rate INTEGER, "
            "start_time_local TIMESTAMP)"
        )
        conn.execute(
            "CREATE TABLE section_analyses (activity_id BIGINT, run_id INTEGER, "
            "analysis_id INTEGER, section_type VARCHAR, analysis_data VARCHAR)"
        )
        conn.execute(
            "INSERT INTO activities VALUES "
            "(901, '2026-11-22', 'ラン', NULL, 2.0, 800, 400, 120, NULL), "
            "(902, '2026-11-22', 'ラン', NULL, 42.6, ?, 376, 150, NULL)",
            [_WATCH],
        )
        conn.execute(
            "UPDATE athlete_goals SET official_net_seconds = ?, "
            "official_gross_seconds = ?, official_status = 'provisional' "
            "WHERE race_name = 'つくばマラソン'",
            [_NET, _GROSS],
        )
    finally:
        conn.close()
    client = TestClient(create_app(db_path=goal_db_path))

    goal = client.get("/api/goal").json()["goals"][0]
    runs = {run["activity_id"]: run for run in client.get("/api/activities").json()}

    assert goal["result_time_seconds"] == _WATCH
    for row in (goal, runs[902]):
        assert row["official_net_seconds"] == _NET
        assert row["official_gross_seconds"] == _GROSS
        assert row["official_announced_seconds"] is None
        assert row["official_status"] == "provisional"
    assert runs[902]["total_time_seconds"] == _WATCH
    # The warm-up of the day is a run of its own.
    assert runs[901]["official_net_seconds"] is None
