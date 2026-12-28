"""API tests for the target weight set in Garmin (#1908)."""

from pathlib import Path

import duckdb
import pytest
from fastapi.testclient import TestClient
from garmin_mcp.database.migrations.add_weight_goals_table import (
    add_weight_goals_table,
)

from garmin_web.app import create_app


def _serve(tmp_path: Path, *rows: tuple[object, ...]) -> object:
    db_path = tmp_path / "goal.duckdb"
    with duckdb.connect(str(db_path)) as conn:
        add_weight_goals_table(conn)
        for row in rows:
            conn.execute("INSERT INTO weight_goals VALUES (?, ?, ?, ?, ?)", row)
    response = TestClient(create_app(db_path=db_path)).get("/api/weight-goal")
    assert response.status_code == 200
    return response.json()


@pytest.mark.integration
def test_the_goal_seen_last_is_served(tmp_path: Path) -> None:
    assert _serve(
        tmp_path,
        ("2026-01-01", "2026-02-01", 60.0, "2026-06-01", 0.5),
        ("2026-02-02", "2026-03-01", 58.0, "2026-09-01", 0.25),
    ) == {
        "target_weight_kg": 58.0,
        "target_date": "2026-09-01",
        "weekly_change_kg": 0.25,
    }


@pytest.mark.integration
def test_no_goal_is_null(tmp_path: Path) -> None:
    assert _serve(tmp_path) is None
