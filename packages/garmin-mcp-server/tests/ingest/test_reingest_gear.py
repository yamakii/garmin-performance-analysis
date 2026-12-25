"""Re-ingesting a run on request picks up a shoe corrected in Garmin (issue #1870).

The shoe is re-read only when asked for with ``refetch_gear``: a plain ingest of a
stored run stays on the cache and adds no Garmin connection.

Drives ``ingest_activity`` end to end through the worker's request handler: real
cache files, real DuckDB, and a mocked Garmin client.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock

import duckdb
import pytest

from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.worker import handle

ACTIVITY_ID = 30000000001
DATE = "2026-06-15"


def _gear(model: str, uuid: str) -> list[dict[str, Any]]:
    return [
        {
            "customMakeModel": model,
            "displayName": None,
            "uuid": uuid,
            "gearTypeName": "Shoes",
            "gearStatusName": "active",
            "maximumMeters": 650000.0,
            "dateBegin": "2026-01-01T00:00:00.0",
        }
    ]


SHOE_A = _gear("Shoe A", "uuid-a")
SHOE_B = _gear("Shoe B", "uuid-b")


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    mock = MagicMock()
    mock.get_daily_weigh_ins.return_value = {}
    for module in ("raw_data_fetcher", "garmin_worker"):
        monkeypatch.setattr(
            f"garmin_mcp.ingest.{module}.get_garmin_client", lambda: mock
        )
    return mock


@pytest.fixture
def activity_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Raw cache of a run that was fetched while Garmin still said Shoe A."""
    monkeypatch.setenv("GARMIN_DATA_DIR", str(tmp_path / "data"))
    from garmin_mcp.utils.paths import get_raw_dir

    path = get_raw_dir() / "activity" / str(ACTIVITY_ID)
    assert path.is_relative_to(tmp_path)
    path.mkdir(parents=True)
    files: dict[str, Any] = {
        "activity.json": {
            "activityId": ACTIVITY_ID,
            "activityName": "Morning Run",
            "activityTypeDTO": {"typeKey": "running"},
            "summaryDTO": {
                "startTimeLocal": f"{DATE}T06:00:00.0",
                "startTimeGMT": "2026-06-14T21:00:00.0",
                "distance": 7400.0,
                "duration": 2643.0,
                "averageSpeed": 2.8,
            },
        },
        "activity_details.json": {"activityId": ACTIVITY_ID},
        "splits.json": {"activityId": ACTIVITY_ID, "lapDTOs": [], "eventDTOs": []},
        "weather.json": {"temp": 50},
        "gear.json": SHOE_A,
        "hr_zones.json": [],
        "vo2_max.json": {},
        "lactate_threshold.json": {},
    }
    for name, data in files.items():
        (path / name).write_text(json.dumps(data), encoding="utf-8")
    return path


@pytest.fixture
def call(initialized_db_path: Path, activity_dir: Path, client: MagicMock) -> Any:
    """Call a tool on a DB where the run is already ingested with Shoe A."""
    reader = GarminDBReader(db_path=str(initialized_db_path))

    def _call(tool: str, args: dict[str, Any]) -> dict[str, Any]:
        resp = handle({"op": "call", "tool": tool, "args": args}, reader, "remote")
        assert resp["ok"], resp.get("error")
        data: dict[str, Any] = resp["data"]
        return data

    client.get_activity_gear.return_value = SHOE_A
    client.get_activities_fordate.return_value = {
        "ActivitiesForDay": {"payload": [{"activityId": ACTIVITY_ID}]}
    }
    assert _call("ingest_activity", {"date": DATE})["success"] is True
    assert _shoe(_call) == "Shoe A"
    client.reset_mock()
    return _call


def _shoe(call: Any) -> str:
    model: str = call("get_activity_by_date", {"date": DATE})["gear_model"]
    return model


@pytest.mark.integration
def test_refetch_gear_picks_up_shoe_corrected_in_garmin(
    call: Any, client: MagicMock, initialized_db_path: Path
) -> None:
    call(
        "save_activity_context",
        {
            "activity_id": ACTIVITY_ID,
            "activity_date": DATE,
            "kind": "other",
            "note": "もう1本いけた",
        },
    )
    with duckdb.connect(str(initialized_db_path)) as conn:
        conn.execute(
            "INSERT INTO section_analyses (analysis_id, activity_id, activity_date,"
            " section_type, analysis_data) VALUES (1, ?, ?, 'run_note', '{}')",
            [ACTIVITY_ID, DATE],
        )
    client.get_activity_gear.return_value = SHOE_B

    result = call("ingest_activity", {"date": DATE, "refetch_gear": True})

    assert result["success"] is True

    assert _shoe(call) == "Shoe B"
    wear = call("get_gear_wear", {"as_of": DATE})["gear"]
    assert [(g["gear_uuid"], g["km"]) for g in wear] == [("uuid-b", 7.4)]
    with duckdb.connect(str(initialized_db_path)) as conn:
        assert conn.execute("SELECT activity_id FROM section_analyses").fetchall() == [
            (ACTIVITY_ID,)
        ]
        assert conn.execute("SELECT note FROM activity_context").fetchall() == [
            ("もう1本いけた",)
        ]
    # Only the shoe is re-read; everything else still comes from the cache.
    client.get_activity_gear.assert_called_once_with(ACTIVITY_ID)
    client.get_activity_splits.assert_not_called()
    client.get_activity_weather.assert_not_called()
    client.get_activity_details.assert_not_called()


@pytest.mark.integration
def test_plain_ingest_of_stored_run_does_not_contact_garmin(
    call: Any, client: MagicMock
) -> None:
    client.get_activity_gear.return_value = SHOE_B

    assert call("ingest_activity", {"date": DATE})["success"] is True

    assert client.mock_calls == []
    assert _shoe(call) == "Shoe A"


@pytest.mark.integration
def test_refetch_gear_reports_failure_when_gear_cannot_be_read(
    call: Any, client: MagicMock, activity_dir: Path
) -> None:
    client.get_activity_gear.side_effect = RuntimeError("garmin down")

    result = call("ingest_activity", {"date": DATE, "refetch_gear": True})

    assert result["success"] is False
    assert "gear" in result["error"]
    assert _shoe(call) == "Shoe A"
    assert json.loads((activity_dir / "gear.json").read_text()) == SHOE_A
