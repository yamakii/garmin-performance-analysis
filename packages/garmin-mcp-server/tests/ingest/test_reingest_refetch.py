"""Re-ingesting a run on request re-reads it from Garmin (issue #1870).

``refetch=["all"]`` re-reads the run's data, ``refetch=[<name>, ...]`` only what is
named, and without ``refetch`` a stored run adds no Garmin connection.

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


def _activity(name: str) -> dict[str, Any]:
    return {
        "activityId": ACTIVITY_ID,
        "activityName": name,
        "activityTypeDTO": {"typeKey": "running"},
        "summaryDTO": {
            "startTimeLocal": f"{DATE}T06:00:00.0",
            "startTimeGMT": "2026-06-14T21:00:00.0",
            "distance": 7400.0,
            "duration": 2643.0,
            "averageSpeed": 2.8,
        },
    }


SHOE_A = _gear("Shoe A", "uuid-a")
SHOE_B = _gear("Shoe B", "uuid-b")


# What Garmin holds now, by raw file: every value differs from the cached one.
NEW_FILES: dict[str, Any] = {
    "activity.json": _activity("New name"),
    "activity_details.json": {"activityId": ACTIVITY_ID, "edited": True},
    "splits.json": {"activityId": ACTIVITY_ID, "lapDTOs": [], "edited": True},
    "weather.json": {"temp": 68},
    "gear.json": SHOE_B,
    "hr_zones.json": [{"zoneNumber": 1, "secsInZone": 60.0, "zoneLowBoundary": 100}],
    "vo2_max.json": {
        "vo2MaxValue": 50.0,
        "vo2MaxPreciseValue": 50.1,
        "calendarDate": DATE,
    },
}


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    mock = MagicMock()
    mock.get_daily_weigh_ins.return_value = {}
    mock.get_activity.return_value = NEW_FILES["activity.json"]
    mock.get_activity_details.return_value = NEW_FILES["activity_details.json"]
    mock.get_activity_splits.return_value = NEW_FILES["splits.json"]
    mock.get_activity_weather.return_value = NEW_FILES["weather.json"]
    mock.get_activity_gear.return_value = NEW_FILES["gear.json"]
    mock.get_activity_hr_in_timezones.return_value = NEW_FILES["hr_zones.json"]
    mock.get_max_metrics.return_value = [{"generic": NEW_FILES["vo2_max.json"]}]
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
        "activity.json": _activity("Old name"),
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


def _files(activity_dir: Path) -> dict[str, Any]:
    return {name: json.loads((activity_dir / name).read_text()) for name in NEW_FILES}


def _name_and_temp(db_path: Path) -> tuple[Any, ...]:
    with duckdb.connect(str(db_path)) as conn:
        row = conn.execute("SELECT activity_name, temp_celsius FROM activities")
        result: tuple[Any, ...] | None = row.fetchone()
    assert result is not None
    return result


@pytest.mark.integration
def test_refetch_all_replaces_the_runs_data(
    call: Any, client: MagicMock, activity_dir: Path, initialized_db_path: Path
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

    result = call("ingest_activity", {"date": DATE, "refetch": ["all"]})

    assert result["success"] is True
    assert _files(activity_dir) == NEW_FILES
    assert _name_and_temp(initialized_db_path) == ("New name", 20.0)
    assert _shoe(call) == "Shoe B"
    wear = call("get_gear_wear", {"as_of": DATE})["gear"]
    assert [(g["gear_uuid"], g["km"]) for g in wear] == [("uuid-b", 7.4)]
    # The coach review and what the athlete said survive.
    with duckdb.connect(str(initialized_db_path)) as conn:
        assert conn.execute("SELECT activity_id FROM section_analyses").fetchall() == [
            (ACTIVITY_ID,)
        ]
        assert conn.execute("SELECT note FROM activity_context").fetchall() == [
            ("もう1本いけた",)
        ]
    # Garmin only serves today's threshold, which would overwrite the run's own.
    client.get_lactate_threshold.assert_not_called()


@pytest.mark.integration
def test_refetch_named_data_reads_only_that(
    call: Any, client: MagicMock, activity_dir: Path, initialized_db_path: Path
) -> None:
    before = _files(activity_dir)

    result = call("ingest_activity", {"date": DATE, "refetch": ["gear"]})

    assert result["success"] is True
    assert _shoe(call) == "Shoe B"
    assert [c[0] for c in client.mock_calls] == ["get_activity_gear"]
    assert _files(activity_dir) == before | {"gear.json": SHOE_B}
    assert _name_and_temp(initialized_db_path) == ("Old name", 10.0)


@pytest.mark.integration
def test_plain_ingest_of_stored_run_does_not_contact_garmin(
    call: Any, client: MagicMock
) -> None:
    assert call("ingest_activity", {"date": DATE})["success"] is True

    assert client.mock_calls == []
    assert _shoe(call) == "Shoe A"


@pytest.mark.integration
def test_refetch_names_what_garmin_did_not_return(
    call: Any, client: MagicMock, activity_dir: Path, initialized_db_path: Path
) -> None:
    client.get_activity_weather.side_effect = RuntimeError("garmin down")

    result = call("ingest_activity", {"date": DATE, "refetch": ["all"]})

    assert result["success"] is False
    assert "weather" in result["error"]
    # What failed keeps its stored value; the rest is new.
    assert _files(activity_dir) == NEW_FILES | {"weather.json": {"temp": 50}}
    assert _name_and_temp(initialized_db_path) == ("New name", 10.0)
    assert _shoe(call) == "Shoe B"


@pytest.mark.integration
def test_failed_refetch_says_how_to_retry_and_still_evaluates_form(
    call: Any, client: MagicMock, monkeypatch: pytest.MonkeyPatch
) -> None:
    evaluated: list[int] = []

    def evaluate(activity_id: int, *_: Any) -> str:
        evaluated.append(activity_id)
        return "success"

    monkeypatch.setattr(
        "garmin_mcp.form_baseline.evaluator.evaluate_form_safely",
        evaluate,
    )
    client.get_activity.side_effect = RuntimeError("garmin down")

    result = call("ingest_activity", {"date": DATE, "refetch": ["all"]})

    assert result["success"] is False
    assert "refetch=['activity']" in result["error"]
    assert evaluated == [ACTIVITY_ID]


@pytest.mark.integration
def test_empty_response_does_not_wipe_stored_data(
    call: Any, client: MagicMock, activity_dir: Path, initialized_db_path: Path
) -> None:
    (activity_dir / "vo2_max.json").write_text('{"vo2MaxValue": 49.0}')
    client.get_activity_weather.return_value = {}
    client.get_max_metrics.return_value = []

    result = call("ingest_activity", {"date": DATE, "refetch": ["weather", "vo2_max"]})

    assert result["success"] is False
    assert "vo2_max" in result["error"] and "weather" in result["error"]
    assert _files(activity_dir)["vo2_max.json"] == {"vo2MaxValue": 49.0}
    assert _name_and_temp(initialized_db_path) == ("Old name", 10.0)


@pytest.mark.integration
@pytest.mark.parametrize("empty", [{}, None])
@pytest.mark.parametrize(
    ("name", "method"),
    [
        ("activity", "get_activity"),
        ("activity_details", "get_activity_details"),
        ("splits", "get_activity_splits"),
        ("weather", "get_activity_weather"),
        ("gear", "get_activity_gear"),
        ("hr_zones", "get_activity_hr_in_timezones"),
        ("vo2_max", "get_max_metrics"),
    ],
)
def test_empty_response_keeps_each_stored_file(
    call: Any,
    client: MagicMock,
    activity_dir: Path,
    initialized_db_path: Path,
    name: str,
    method: str,
    empty: dict[str, Any] | None,
) -> None:
    (activity_dir / "vo2_max.json").write_text('{"vo2MaxValue": 49.0}')
    (activity_dir / "hr_zones.json").write_text(json.dumps(NEW_FILES["hr_zones.json"]))
    before = _files(activity_dir)
    getattr(client, method).return_value = empty

    result = call("ingest_activity", {"date": DATE, "refetch": [name]})

    assert getattr(client, method).called
    assert _files(activity_dir) == before
    assert result["success"] is False
    assert f"refetch=['{name}']" in result["error"]
    assert _name_and_temp(initialized_db_path) == ("Old name", 10.0)
    assert _shoe(call) == "Shoe A"


@pytest.mark.integration
def test_empty_summary_does_not_stop_the_rest_of_a_full_refetch(
    call: Any, client: MagicMock, activity_dir: Path
) -> None:
    client.get_activity.return_value = {}

    result = call("ingest_activity", {"date": DATE, "refetch": ["all"]})

    assert result["success"] is False
    assert "refetch=['activity']" in result["error"]
    assert _files(activity_dir) == NEW_FILES | {"activity.json": _activity("Old name")}


@pytest.mark.integration
def test_refetch_accepts_that_the_shoe_was_removed(
    call: Any, client: MagicMock, activity_dir: Path
) -> None:
    client.get_activity_gear.return_value = []

    result = call("ingest_activity", {"date": DATE, "refetch": ["gear"]})

    assert result["success"] is True
    assert _files(activity_dir)["gear.json"] == []


@pytest.mark.integration
def test_refetch_does_not_ask_for_body_weight(
    call: Any, client: MagicMock, monkeypatch: pytest.MonkeyPatch
) -> None:
    # On a recent run the "no weight that day" markers are not trusted yet.
    monkeypatch.setattr(
        "garmin_mcp.ingest.raw_data_fetcher._marker_is_authoritative",
        lambda *_, **__: False,
    )

    call("ingest_activity", {"date": DATE, "refetch": ["gear"]})

    assert [c[0] for c in client.mock_calls] == ["get_activity_gear"]


@pytest.mark.integration
@pytest.mark.parametrize("refetch", [["all"], ["gear"]])
def test_first_ingest_with_refetch_stores_body_weight(
    initialized_db_path: Path,
    activity_dir: Path,
    client: MagicMock,
    refetch: list[str],
) -> None:
    """A run not in the DB yet gets its weight, whatever refetch says."""
    client.get_activities_fordate.return_value = {
        "ActivitiesForDay": {"payload": [{"activityId": ACTIVITY_ID}]}
    }
    client.get_daily_weigh_ins.side_effect = lambda day: (
        {"dateWeightList": [{"date": day, "weight": 65000.0}]} if day == DATE else {}
    )
    reader = GarminDBReader(db_path=str(initialized_db_path))

    resp = handle(
        {
            "op": "call",
            "tool": "ingest_activity",
            "args": {"date": DATE, "refetch": refetch},
        },
        reader,
        "remote",
    )

    assert resp["data"]["success"] is True, resp
    with duckdb.connect(str(initialized_db_path), read_only=True) as conn:
        assert conn.execute(
            "SELECT base_weight_kg FROM activities WHERE activity_id = ?",
            [ACTIVITY_ID],
        ).fetchall() == [(65.0,)]


@pytest.mark.integration
def test_refetch_refuses_a_day_with_several_runs(
    call: Any, client: MagicMock, initialized_db_path: Path
) -> None:
    with duckdb.connect(str(initialized_db_path)) as conn:
        conn.execute(
            "INSERT INTO activities (activity_id, activity_date, activity_name)"
            " VALUES (30000000002, ?, 'Second run')",
            [DATE],
        )

    result = call("ingest_activity", {"date": DATE, "refetch": ["gear"]})

    assert result["success"] is False
    assert "Second run" in result["error"]
    assert client.mock_calls == []
