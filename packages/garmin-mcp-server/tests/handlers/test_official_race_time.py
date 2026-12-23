"""The official time of a race: saved, read back, and never lost by accident.

The coach saves the whole goal list whenever one goal changes. An official time
is entered once, months before the last such save, so a list that does not
mention it must leave it alone.
"""

import json
from pathlib import Path
from typing import Any

import pytest

from garmin_mcp.database.connection import get_write_connection
from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.worker import handle

_HALF = {
    "race_name": "見本ハーフ",
    "race_date": "2026-03-08",
    "priority": "B",
    "goal_type": "half",
    "distance_km": 21.0975,
    "target_time_seconds": 7200,
    "status": "completed",
}
_OFFICIAL = {
    "official_net_seconds": 7000,
    "official_gross_seconds": 7030,
    "official_announced_seconds": None,
    "official_status": "provisional",
}
# A small meet publishes one time and does not say whether it is net or gross.
_ANNOUNCED = {
    "official_net_seconds": None,
    "official_gross_seconds": None,
    "official_announced_seconds": 7025,
    "official_status": None,
}


def _call(db_path: Path, tool: str, **args: Any) -> str:
    reader = GarminDBReader(db_path=str(db_path))
    return json.dumps(
        handle({"op": "call", "tool": tool, "args": args}, reader), ensure_ascii=False
    )


def _save(db_path: Path, **profile: Any) -> str:
    return _call(db_path, "save_athlete_profile", profile=profile)


def _official(db_path: Path) -> dict[str, Any]:
    """The official time of the only goal, as get_athlete_profile returns it."""
    reader = GarminDBReader(db_path=str(db_path))
    response = handle({"op": "call", "tool": "get_athlete_profile", "args": {}}, reader)
    (goal,) = response["data"]["goals"]
    return {key: goal[key] for key in _OFFICIAL}


@pytest.mark.integration
@pytest.mark.parametrize("official", [_OFFICIAL, _ANNOUNCED])
def test_official_time_is_saved_and_read_back(
    initialized_db_path: Path, official: dict[str, Any]
) -> None:
    _save(initialized_db_path, goals=[{**_HALF, **official}])

    assert _official(initialized_db_path) == official


@pytest.mark.integration
@pytest.mark.parametrize(
    "later_save",
    [
        {"goals": [{**_HALF, "notes": "振り返りを書き足した"}]},
        {"current_focus": "次の期に入る"},
    ],
    ids=["goals_without_the_time", "no_goals_at_all"],
)
def test_official_time_survives_a_save_that_does_not_mention_it(
    initialized_db_path: Path, later_save: dict[str, Any]
) -> None:
    _save(initialized_db_path, goals=[{**_HALF, **_OFFICIAL}])

    _save(initialized_db_path, **later_save)

    assert _official(initialized_db_path) == _OFFICIAL


@pytest.mark.integration
def test_official_time_stays_with_its_race_on_a_day_with_two(
    initialized_db_path: Path,
) -> None:
    short = {**_HALF, "race_name": "見本5km", "distance_km": 5.0}
    _save(initialized_db_path, goals=[{**_HALF, **_OFFICIAL}])

    # Once when the second race is added, once when both are stored.
    for _ in range(2):
        _save(initialized_db_path, goals=[short, _HALF])

        with get_write_connection(str(initialized_db_path)) as conn:
            rows = conn.execute(
                "SELECT race_name, official_net_seconds FROM athlete_goals"
            ).fetchall()
        assert dict(rows) == {"見本5km": None, "見本ハーフ": 7000}


@pytest.mark.integration
def test_official_time_changes_only_where_the_save_says_so(
    initialized_db_path: Path,
) -> None:
    """The result becomes final; later a null takes a wrong gross time out."""
    _save(initialized_db_path, goals=[{**_HALF, **_OFFICIAL}])

    _save(initialized_db_path, goals=[{**_HALF, "official_status": "final"}])
    assert _official(initialized_db_path) == {**_OFFICIAL, "official_status": "final"}

    _save(initialized_db_path, goals=[{**_HALF, "official_gross_seconds": None}])
    assert _official(initialized_db_path) == {
        **_OFFICIAL,
        "official_gross_seconds": None,
        "official_status": "final",
    }


@pytest.mark.integration
@pytest.mark.parametrize(
    "wrong",
    [
        # A net time without a mark reads as final: nobody said it is.
        {"official_net_seconds": 7000},
        {**_OFFICIAL, "official_status": "速報"},
        # Net starts at the line, so it is never longer than gross.
        {**_OFFICIAL, "official_gross_seconds": 6990},
    ],
    ids=["no_status", "unknown_status", "gross_shorter_than_net"],
)
def test_official_time_that_cannot_be_right_is_refused(
    initialized_db_path: Path, wrong: dict[str, Any]
) -> None:
    _save(initialized_db_path, goals=[{**_HALF, **_OFFICIAL}])
    # A race with nothing stored yet, so nothing fills in what is missing.
    other = {**_HALF, "race_name": "別の大会", "race_date": "2026-04-05"}

    response = _save(initialized_db_path, goals=[{**other, **wrong}])

    assert "error" in response
    assert "official_" in response
    assert _official(initialized_db_path) == _OFFICIAL


@pytest.mark.integration
def test_migration_adds_official_time_and_keeps_the_goals(
    initialized_db_path: Path,
) -> None:
    from garmin_mcp.database.migrations.add_goal_official_time import (
        add_goal_official_time,
    )

    _save(initialized_db_path, goals=[_HALF])
    with get_write_connection(str(initialized_db_path)) as conn:
        for column in _OFFICIAL:
            conn.execute(f"ALTER TABLE athlete_goals DROP COLUMN {column}")

        add_goal_official_time(conn)
        add_goal_official_time(conn)

        rows = conn.execute(
            f"SELECT race_name, {', '.join(_OFFICIAL)} FROM athlete_goals"
        ).fetchall()
    assert rows == [("見本ハーフ", None, None, None, None)]
