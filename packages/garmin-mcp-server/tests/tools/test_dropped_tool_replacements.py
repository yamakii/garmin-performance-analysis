"""Replacements for the read tools dropped in #1733 return the same information.

``get_athlete_profile_version`` and ``get_hiking_sessions`` were thin wrappers
over one table each; ``query_db`` on that table now carries what they returned.
These tests seed a real-schema DuckDB, read through the kept reader method (what
the dropped tool returned) and through ``query_db`` dispatched via the registry,
and compare the two.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, cast

import duckdb
import pytest

from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.database.inserters.athlete import insert_athlete_profile
from garmin_mcp.database.readers.athlete import AthleteReader
from garmin_mcp.tools import ALL_DEFS_BY_NAME
from garmin_mcp.tools.registry import dispatch


def _query_db(reader: GarminDBReader, sql: str) -> list[dict[str, Any]]:
    result = cast(
        dict[str, Any],
        dispatch(ALL_DEFS_BY_NAME, reader, "query_db", {"sql": sql}),
    )
    assert result.get("error") is None, result
    return [dict(zip(result["columns"], row, strict=True)) for row in result["rows"]]


@pytest.mark.integration
def test_query_db_returns_profile_version_snapshot(initialized_db_path: Path) -> None:
    db_path = str(initialized_db_path)
    for notes in ("old", "new"):
        insert_athlete_profile(
            {"user_id": "default", "current_focus": "回復", "focus_notes": notes},
            db_path=db_path,
        )
    athlete = AthleteReader(db_path=db_path)
    older_id = athlete.list_athlete_profile_versions()[1]["version_id"]
    expected = athlete.get_athlete_profile_version(older_id)
    assert expected is not None

    rows = _query_db(
        GarminDBReader(db_path=db_path),
        "SELECT version_id, user_id, profile_data FROM athlete_profile_versions "
        f"WHERE version_id = {older_id}",
    )

    assert len(rows) == 1
    assert rows[0]["version_id"] == expected["version_id"]
    assert rows[0]["user_id"] == expected["user_id"]
    # query_db returns the stored JSON text; decoded it is the same snapshot.
    profile_data = rows[0]["profile_data"]
    if isinstance(profile_data, str):
        profile_data = json.loads(profile_data)
    assert profile_data == expected["profile_data"]
    assert profile_data["focus_notes"] == "old"


@pytest.mark.integration
def test_query_db_returns_hiking_sessions(initialized_db_path: Path) -> None:
    conn = duckdb.connect(str(initialized_db_path))
    try:
        for aid, day in ((1, "2026-08-09"), (2, "2026-08-12"), (3, "2026-08-20")):
            conn.execute(
                "INSERT INTO hiking_sessions (activity_id, activity_date, "
                "activity_name, distance_km, elevation_gain_m) "
                "VALUES (?, ?, '山行', 8.0, 750.0)",
                [aid, day],
            )
    finally:
        conn.close()
    reader = GarminDBReader(db_path=str(initialized_db_path))
    expected = reader.get_hiking_sessions("2026-08-10", "2026-08-16")

    rows = _query_db(
        reader,
        "SELECT activity_id, CAST(activity_date AS VARCHAR) AS activity_date, "
        "distance_km, elevation_gain_m FROM hiking_sessions "
        "WHERE activity_date BETWEEN '2026-08-10' AND '2026-08-16' "
        "ORDER BY activity_date",
    )

    assert [r["activity_id"] for r in rows] == [e["activity_id"] for e in expected]
    assert rows == [
        {
            k: e[k]
            for k in ("activity_id", "activity_date", "distance_km", "elevation_gain_m")
        }
        for e in expected
    ]
