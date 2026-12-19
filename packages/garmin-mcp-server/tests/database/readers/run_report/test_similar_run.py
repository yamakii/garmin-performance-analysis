"""``get_similar_run``: the earlier run worth setting beside this one (#1766).

"The last run of this kind" set a 16 km long run against a 5 km jog. The page
compares with the last run of the same kind *and* a like distance instead, and
says nothing when there is none.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import duckdb
import pytest

from garmin_mcp.database.db_reader import GarminDBReader
from tests.database.readers.run_report._helpers import (
    ACTIVITY_ID,
    TODAY,
    _day,
    _seed_run,
)
from tests.database.readers.run_report.test_vs_previous_comparability import (
    _seed_load,
)


def _similar(db_path: Path, activity_id: int = ACTIVITY_ID) -> dict[str, Any] | None:
    return GarminDBReader(str(db_path)).get_similar_run(activity_id)


def _seed_today(db_path: Path) -> None:
    _seed_run(
        db_path,
        activity_id=ACTIVITY_ID,
        activity_date=TODAY,
        distance_km=10.0,
        pace=360.0,
        avg_hr=140,
        temp_c=15.0,
    )


def _seed_earlier(db_path: Path, offset: int, **run: Any) -> int:
    activity_id = ACTIVITY_ID + 900 - offset
    _seed_run(
        db_path,
        activity_id=activity_id,
        activity_date=_day(-offset),
        **{"distance_km": 10.0, **run},
    )
    return activity_id


@pytest.mark.integration
def test_similar_run_picks_latest_run_of_like_distance(reader_db_path: Path) -> None:
    _seed_today(reader_db_path)
    _seed_earlier(reader_db_path, 7, distance_km=5.0)
    like = _seed_earlier(
        reader_db_path, 20, distance_km=11.0, pace=380.0, avg_hr=143, temp_c=20.0
    )
    _seed_earlier(reader_db_path, 40)

    assert _similar(reader_db_path) == {
        "activity_id": like,
        "activity_date": _day(-20),
        "distance_km": 11.0,
        "pace_delta_s_per_km": -20.0,
        "hr_delta_bpm": -3.0,
        "temp_delta_c": -5.0,
    }


@pytest.mark.integration
def test_similar_run_skips_other_kind_and_load(reader_db_path: Path) -> None:
    _seed_today(reader_db_path)
    _seed_earlier(
        reader_db_path,
        10,
        training_type="tempo",
        zone_pcts=(5.0, 15.0, 60.0, 20.0, 0.0),
    )
    loaded = _seed_earlier(reader_db_path, 20)
    _seed_load(reader_db_path, loaded, 5.0)
    plain = _seed_earlier(reader_db_path, 30)

    similar = _similar(reader_db_path)

    assert similar is not None
    assert similar["activity_id"] == plain


@pytest.mark.integration
def test_similar_run_drops_hr_across_hr_sensors(reader_db_path: Path) -> None:
    _seed_today(reader_db_path)
    _seed_earlier(reader_db_path, 20, pace=380.0)
    with duckdb.connect(str(reader_db_path)) as conn:
        conn.execute("UPDATE activities SET hr_source = 'strap'")
        conn.execute(
            "UPDATE activities SET hr_source = 'wrist' WHERE activity_id = ?",
            [ACTIVITY_ID],
        )

    similar = _similar(reader_db_path)

    assert similar is not None
    assert similar["hr_delta_bpm"] is None
    assert similar["pace_delta_s_per_km"] == -20.0


@pytest.mark.integration
def test_similar_run_none_without_candidate(reader_db_path: Path) -> None:
    _seed_today(reader_db_path)
    _seed_earlier(reader_db_path, 7, distance_km=5.0)

    assert _similar(reader_db_path) is None
    assert _similar(reader_db_path, activity_id=1) is None
