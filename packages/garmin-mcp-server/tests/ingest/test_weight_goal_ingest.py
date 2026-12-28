"""The target weight set in Garmin, from the nutrition settings to the reader (#1908).

The Garmin client is a mock that knows only the one read; any other call,
a write above all, fails the test. All weights are made up.
"""

from __future__ import annotations

from collections.abc import Iterator
from datetime import date, timedelta
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

import pytest

from garmin_mcp.database.connection import get_connection
from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.ingest.catch_up import catch_up_ingest
from garmin_mcp.scripts.scheduled_sync import _classify_status
from tests.support.schema import init_schema

DAY = "2026-03-10"


def _settings(target_grams: int | None, until: str | None = "2026-09-01") -> dict:
    """What Garmin answers; weights in grams, the pace in grams per week."""
    return {
        "effectiveDate": "2026-03-01",
        "startingWeight": 62000,
        "targetWeightGoal": target_grams,
        "targetDate": until,
        "weightChangeRate": 250,
        "calorieGoal": 2000,
    }


@pytest.fixture
def garmin() -> Iterator[MagicMock]:
    client = MagicMock(spec=["get_nutrition_daily_settings", "get_daily_weigh_ins"])
    client.get_nutrition_daily_settings.return_value = _settings(58000)
    client.get_daily_weigh_ins.return_value = {
        "dateWeightList": [{"date": DAY, "weight": 61000.0, "bodyFat": 15.0}]
    }
    with (
        patch(
            "garmin_mcp.ingest.weight_goal_ingest.get_garmin_client",
            return_value=client,
        ),
        patch(
            "garmin_mcp.ingest.raw_data_fetcher.get_garmin_client", return_value=client
        ),
    ):
        yield client


@pytest.fixture
def sync(temp_db_path: Path, tmp_path: Path, garmin: MagicMock) -> Any:
    """Run the weight part of the daily sync for one day."""
    init_schema(temp_db_path)

    def _sync(day: str = DAY) -> dict[str, Any]:
        with patch(
            "garmin_mcp.ingest.weight_ingest.get_weight_raw_dir",
            return_value=tmp_path / "weight",
        ):
            return catch_up_ingest(
                start_date=day,
                end_date=day,
                domains=["weight"],
                db_path=str(temp_db_path),
            )

    return _sync


def _goal(db_path: Path) -> dict[str, Any] | None:
    return GarminDBReader(db_path=str(db_path)).get_weight_goal()


def _count(db_path: Path, table: str) -> int:
    with get_connection(str(db_path)) as conn:
        row = conn.execute(f"SELECT count(*) FROM {table}").fetchone()
    assert row is not None
    return int(row[0])


@pytest.mark.integration
def test_goal_is_read_once_and_stored_in_kg(
    sync: Any, garmin: MagicMock, temp_db_path: Path
) -> None:
    """58000 g until 2026-09-01 at 250 g a week -> 58.0 kg, one Garmin read."""
    sync()

    garmin.get_nutrition_daily_settings.assert_called_once_with(DAY)
    goal = _goal(temp_db_path)
    assert goal is not None
    assert goal["target_weight_kg"] == 58.0
    assert goal["target_date"] == date(2026, 9, 1).isoformat()
    assert goal["weekly_change_kg"] == 0.25


@pytest.mark.integration
def test_unchanged_goal_adds_no_row_and_a_change_adds_one(
    sync: Any, garmin: MagicMock, temp_db_path: Path
) -> None:
    """The same goal on two days is one row; 57 kg the day after is the second."""
    sync("2026-03-10")
    sync("2026-03-11")
    assert _count(temp_db_path, "weight_goals") == 1

    garmin.get_nutrition_daily_settings.return_value = _settings(57000)
    sync("2026-03-12")
    assert _count(temp_db_path, "weight_goals") == 2
    goal = _goal(temp_db_path)
    assert goal is not None and goal["target_weight_kg"] == 57.0


@pytest.mark.integration
def test_removed_goal_is_not_served_any_more(
    sync: Any, garmin: MagicMock, temp_db_path: Path
) -> None:
    """A goal taken away in Garmin leaves the page, and may come back later."""
    sync("2026-03-10")
    garmin.get_nutrition_daily_settings.return_value = _settings(None, until=None)
    sync("2026-03-11")
    assert _goal(temp_db_path) is None

    garmin.get_nutrition_daily_settings.return_value = _settings(58000)
    sync("2026-03-12")
    goal = _goal(temp_db_path)
    assert goal is not None and goal["target_weight_kg"] == 58.0


@pytest.mark.integration
def test_failed_goal_read_keeps_the_weights_and_the_last_goal(
    sync: Any, garmin: MagicMock, temp_db_path: Path
) -> None:
    """Garmin fails on the goal: the weigh-in is stored, the last goal stays."""
    sync("2026-03-10")
    garmin.get_nutrition_daily_settings.side_effect = RuntimeError("secret text")
    result = sync("2026-03-11")

    assert result["weight"]["with_data"] == 1
    assert result["weight"]["goal"] == {"error": "RuntimeError"}
    assert _count(temp_db_path, "body_composition") == 2
    goal = _goal(temp_db_path)
    assert goal is not None and goal["target_weight_kg"] == 58.0


@pytest.mark.integration
def test_weight_catch_up_reads_the_goal(
    sync: Any, garmin: MagicMock, temp_db_path: Path
) -> None:
    """The daily sync reports what it did with the goal; other parts never ask."""
    assert sync()["weight"]["goal"] == {"changed": True}
    assert sync()["weight"]["goal"] == {"changed": False}

    garmin.get_nutrition_daily_settings.reset_mock()
    with patch(
        "garmin_mcp.ingest.wellness_ingest.ingest_wellness_range", return_value={}
    ):
        catch_up_ingest(
            start_date=DAY,
            end_date=DAY,
            domains=["wellness"],
            db_path=str(temp_db_path),
        )
    garmin.get_nutrition_daily_settings.assert_not_called()


@pytest.mark.integration
def test_backfill_of_old_days_does_not_ask_about_the_goal(
    sync: Any, garmin: MagicMock, temp_db_path: Path
) -> None:
    """Filling in January must not bring January's goal back."""
    sync("2026-03-10")
    garmin.get_nutrition_daily_settings.reset_mock()
    sync("2026-01-05")
    garmin.get_nutrition_daily_settings.assert_not_called()


@pytest.mark.integration
def test_an_answer_without_settings_is_a_failure_not_a_removal(
    sync: Any, garmin: MagicMock, temp_db_path: Path
) -> None:
    sync("2026-03-10")
    garmin.get_nutrition_daily_settings.return_value = {}
    assert sync("2026-03-11")["weight"]["goal"] == {"error": "ValueError"}
    assert _goal(temp_db_path) is not None


@pytest.mark.integration
def test_window_ending_in_the_future_reads_today(sync: Any, garmin: MagicMock) -> None:
    """A future end date must not block the reads until that day comes."""
    today = date.today()
    sync((today + timedelta(days=5)).isoformat())
    garmin.get_nutrition_daily_settings.assert_called_once_with(today.isoformat())


@pytest.mark.unit
def test_failed_goal_read_makes_the_scheduled_sync_partial() -> None:
    """Otherwise an old goal would stay on the page with no sign of it."""
    weighed = {"ingested_days": 1, "with_data": 1}
    assert (
        _classify_status({"weight": {**weighed, "goal": {"error": "ValueError"}}})
        == "partial"
    )
    assert (
        _classify_status({"weight": {**weighed, "goal": {"changed": False}}})
        == "success"
    )
