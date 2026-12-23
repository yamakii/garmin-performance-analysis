"""Tests for VDOTCalculator predictions and RaceReader.get_race_readiness().

The VDOT prediction tests are unit-level regression guards on the rescued
``VDOTCalculator`` (#60). The readiness tests are integration-level: they build a
tmp DuckDB (schema via the ``reader_db_path`` fixture) populated with a single
activity + VO2max (so a VDOT is derivable) and, where relevant, an athlete goal.
"""

from __future__ import annotations

import json
from datetime import date, timedelta
from pathlib import Path

import duckdb
import pytest

from garmin_mcp.database.readers.race import RaceReader
from garmin_mcp.fitness.vdot import VDOTCalculator

# ---------------------------------------------------------------------------
# VDOTCalculator prediction regression (unit)
# ---------------------------------------------------------------------------


@pytest.mark.unit
def test_predict_full_from_vdot() -> None:
    """VDOT 48.2 predicts a full-marathon time around 3:16 (deterministic)."""
    seconds = VDOTCalculator.predict_race_time(48.2, 42.195)
    # Current rescued-asset output is 11798s (~3:16:38). Guard a tight band.
    assert 11700 <= seconds <= 11900


@pytest.mark.unit
def test_predict_10k_from_vdot() -> None:
    """VDOT 48.2 predicts a 10k time around 42:39 (deterministic)."""
    seconds = VDOTCalculator.predict_race_time(48.2, 10.0)
    # Current rescued-asset output is 2559s (~42:39). Guard a tight band.
    assert 2500 <= seconds <= 2600


# ---------------------------------------------------------------------------
# RaceReader.get_race_readiness() integration helpers
# ---------------------------------------------------------------------------


def _insert_activity_with_vo2max(
    db_path: Path,
    *,
    activity_id: int,
    activity_date: str,
    vo2max: float,
) -> None:
    """Insert one running activity + its VO2max so a VDOT can be derived."""
    conn = duckdb.connect(str(db_path))
    try:
        conn.execute(
            """
            INSERT INTO activities (
                activity_id, activity_date, total_distance_km,
                total_time_seconds, avg_pace_seconds_per_km, avg_heart_rate
            ) VALUES (?, ?, ?, ?, ?, ?)
            """,
            [activity_id, activity_date, 10.0, 3000, 300.0, 150],
        )
        conn.execute(
            "INSERT INTO vo2_max (activity_id, precise_value, value, date) "
            "VALUES (?, ?, ?, ?)",
            [activity_id, vo2max, vo2max, activity_date],
        )
    finally:
        conn.close()


def _insert_goal(
    db_path: Path,
    *,
    race_name: str,
    race_date: str | None,
    distance_km: float,
    target_time_seconds: int,
    priority: str = "A",
    status: str = "active",
    user_id: str = "default",
) -> None:
    """Insert a single athlete goal row."""
    conn = duckdb.connect(str(db_path))
    try:
        conn.execute("CREATE SEQUENCE IF NOT EXISTS seq_athlete_goals_id START 1")
        conn.execute(
            """
            INSERT INTO athlete_goals (
                goal_id, user_id, race_name, race_date, priority,
                goal_type, distance_km, target_time_seconds, status, notes
            ) VALUES (
                nextval('seq_athlete_goals_id'), ?, ?, ?, ?, ?, ?, ?, ?, ?
            )
            """,
            [
                user_id,
                race_name,
                race_date,
                priority,
                "race",
                distance_km,
                target_time_seconds,
                status,
                None,
            ],
        )
    finally:
        conn.close()


def _insert_run_with_splits(
    db_path: Path,
    *,
    activity_id: int,
    activity_date: str,
    split_seconds: float,
    n_splits: int = 2,
) -> None:
    """Insert one activity + ``n_splits`` 1 km laps (``splits.distance`` is km).

    Splits are the only input to the objective fitness curve, so this is what
    makes ``vdot_source == "objective"`` reachable. Two 1 km laps cover the
    2 km best-effort bucket and nothing longer, which pins the derived VDOT to
    ``vdot_from_race(2.0, 2 * split_seconds)``.
    """
    conn = duckdb.connect(str(db_path))
    try:
        conn.execute(
            """
            INSERT INTO activities (
                activity_id, activity_date, total_distance_km,
                total_time_seconds, avg_pace_seconds_per_km, avg_heart_rate
            ) VALUES (?, ?, ?, ?, ?, ?)
            """,
            [
                activity_id,
                activity_date,
                float(n_splits),
                int(split_seconds * n_splits),
                split_seconds,
                150,
            ],
        )
        for index in range(n_splits):
            conn.execute(
                """
                INSERT INTO splits (
                    activity_id, split_index, distance, duration_seconds
                ) VALUES (?, ?, ?, ?)
                """,
                [activity_id, index, 1.0, split_seconds],
            )
    finally:
        conn.close()


def _days_ago(days: int) -> str:
    return (date.today() - timedelta(days=days)).strftime("%Y-%m-%d")


def _recent_date() -> str:
    """A date within the default 8-week lookback window."""
    return (date.today() - timedelta(days=7)).strftime("%Y-%m-%d")


def _future_date(days: int = 200) -> str:
    return (date.today() + timedelta(days=days)).strftime("%Y-%m-%d")


# ---------------------------------------------------------------------------
# RaceReader.get_race_readiness() integration tests
# ---------------------------------------------------------------------------


@pytest.mark.integration
def test_readiness_with_active_goal(reader_db_path: Path) -> None:
    """VO2max + a future sub-4.5 goal yields a computed progress block."""
    _insert_activity_with_vo2max(
        reader_db_path, activity_id=111, activity_date=_recent_date(), vo2max=50.0
    )
    _insert_goal(
        reader_db_path,
        race_name="Saitama Marathon",
        race_date=_future_date(),
        distance_km=42.195,
        target_time_seconds=16200,  # sub-4.5
    )

    result = RaceReader(db_path=str(reader_db_path)).get_race_readiness()

    assert result["current_vdot"] is not None
    assert result["goal"]["race_name"] == "Saitama Marathon"
    assert result["goal"]["target_time_seconds"] == 16200

    progress = result["progress"]
    assert progress is not None
    expected_gap = progress["predicted_time_seconds"] - 16200
    assert progress["gap_seconds"] == expected_gap
    assert progress["status"] in {"ahead", "on_track", "behind"}
    assert progress["weeks_remaining"] is not None


@pytest.mark.integration
def test_readiness_no_goal_returns_predictions_only(reader_db_path: Path) -> None:
    """Without a goal, predictions are present but goal/progress are None."""
    _insert_activity_with_vo2max(
        reader_db_path, activity_id=222, activity_date=_recent_date(), vo2max=50.0
    )

    result = RaceReader(db_path=str(reader_db_path)).get_race_readiness()

    assert result["goal"] is None
    assert result["progress"] is None
    assert result["current_vdot"] is not None
    assert result["predicted_times"]  # non-empty
    assert set(result["predicted_times"]) == {"race_5k", "race_10k", "half", "full"}


@pytest.mark.integration
def test_readiness_no_vdot(reader_db_path: Path) -> None:
    """No activities/VO2max -> current_vdot None and empty predictions."""
    result = RaceReader(db_path=str(reader_db_path)).get_race_readiness()

    assert result["current_vdot"] is None
    assert result["predicted_times"] == {}
    assert result["progress"] is None


@pytest.mark.integration
def test_race_readiness_includes_blended_predictions(reader_db_path: Path) -> None:
    """get_race_readiness exposes JSON-serializable blended_predictions."""
    _insert_activity_with_vo2max(
        reader_db_path, activity_id=444, activity_date=_recent_date(), vo2max=50.0
    )

    result = RaceReader(db_path=str(reader_db_path)).get_race_readiness()

    assert "blended_predictions" in result
    blended = result["blended_predictions"]
    # VDOT is derivable but this tmp DB has no splits, so the curve is empty and
    # every distance falls back to the VDOT-only prediction.
    assert set(blended) == {"race_5k", "race_10k", "half", "full"}
    entry = blended["race_10k"]
    assert entry["confidence"] == "low"
    assert entry["sources"] == ["vdot"]
    assert entry["predicted_seconds"] == VDOTCalculator.predict_race_time(
        result["current_vdot"], 10.0
    )
    # The whole readiness payload must serialize across the MCP boundary.
    json.dumps(result, default=str)


@pytest.mark.integration
def test_readiness_status_behind(reader_db_path: Path) -> None:
    """A target faster than the prediction yields status=behind, gap>0."""
    # Low fitness (vo2max=40 -> vdot 39.2, full ~14006s) vs an aggressive
    # sub-3:30 target (12600s): the prediction is far slower than target.
    _insert_activity_with_vo2max(
        reader_db_path, activity_id=333, activity_date=_recent_date(), vo2max=40.0
    )
    _insert_goal(
        reader_db_path,
        race_name="Ambitious Marathon",
        race_date=_future_date(),
        distance_km=42.195,
        target_time_seconds=12600,
    )

    result = RaceReader(db_path=str(reader_db_path)).get_race_readiness()

    progress = result["progress"]
    assert progress is not None
    assert progress["gap_seconds"] > 0
    assert progress["status"] == "behind"


# ---------------------------------------------------------------------------
# VDOT source selection (#1146): the headline must rest on the same fitness
# the prediction-history chart plots.
# ---------------------------------------------------------------------------

# Two 1 km laps of 338 s cover the 2 km bucket in 676 s -> performance VDOT
# 31.10 (rounded to one decimal, as the readiness and history reads both do).
_OBJECTIVE_SPLIT_SECONDS = 338.0
_OBJECTIVE_VDOT = 31.1


@pytest.mark.integration
def test_race_readiness_prefers_objective_vdot(reader_db_path: Path) -> None:
    """A fresh objective curve wins over Garmin's optimistic VO2max VDOT."""
    _insert_run_with_splits(
        reader_db_path,
        activity_id=555,
        activity_date=_days_ago(30),
        split_seconds=_OBJECTIVE_SPLIT_SECONDS,
    )
    _insert_activity_with_vo2max(
        reader_db_path, activity_id=556, activity_date=_recent_date(), vo2max=52.0
    )
    _insert_goal(
        reader_db_path,
        race_name="さいたまマラソン",
        race_date=_future_date(),
        distance_km=42.195,
        target_time_seconds=16200,
    )

    result = RaceReader(db_path=str(reader_db_path)).get_race_readiness()

    assert result["vdot_source"] == "objective"
    assert result["current_vdot"] == _OBJECTIVE_VDOT
    # The Garmin conversion would have been ~10 VDOT more optimistic.
    assert result["current_vdot"] < VDOTCalculator.vdot_from_vo2max(52.0)

    progress = result["progress"]
    assert progress is not None
    assert progress["predicted_time_seconds"] == VDOTCalculator.predict_race_time(
        _OBJECTIVE_VDOT, 42.195
    )


@pytest.mark.integration
def test_race_readiness_falls_back_to_garmin_vdot(reader_db_path: Path) -> None:
    """Without splits there is no objective curve, so Garmin's VO2max stands in."""
    _insert_activity_with_vo2max(
        reader_db_path, activity_id=557, activity_date=_recent_date(), vo2max=52.0
    )

    result = RaceReader(db_path=str(reader_db_path)).get_race_readiness()

    assert result["vdot_source"] == "garmin_vo2max"
    assert result["current_vdot"] == round(VDOTCalculator.vdot_from_vo2max(52.0), 1)


@pytest.mark.integration
def test_race_readiness_falls_back_when_objective_curve_stale(
    reader_db_path: Path,
) -> None:
    """A 120-day-old best effort is not current fitness: Garmin takes over."""
    _insert_run_with_splits(
        reader_db_path,
        activity_id=558,
        activity_date=_days_ago(120),
        split_seconds=_OBJECTIVE_SPLIT_SECONDS,
    )
    _insert_activity_with_vo2max(
        reader_db_path, activity_id=559, activity_date=_recent_date(), vo2max=52.0
    )

    result = RaceReader(db_path=str(reader_db_path)).get_race_readiness()

    assert result["vdot_source"] == "garmin_vo2max"
    assert result["current_vdot"] == round(VDOTCalculator.vdot_from_vo2max(52.0), 1)


@pytest.mark.integration
def test_race_readiness_matches_prediction_history_tail(reader_db_path: Path) -> None:
    """The headline prediction equals the chart's last point (the #1146 bug)."""
    _insert_run_with_splits(
        reader_db_path,
        activity_id=560,
        activity_date=_days_ago(30),
        split_seconds=_OBJECTIVE_SPLIT_SECONDS,
    )
    _insert_activity_with_vo2max(
        reader_db_path, activity_id=561, activity_date=_recent_date(), vo2max=52.0
    )
    _insert_goal(
        reader_db_path,
        race_name="さいたまマラソン",
        race_date=_future_date(),
        distance_km=42.195,
        target_time_seconds=16200,
    )

    reader = RaceReader(db_path=str(reader_db_path))
    readiness = reader.get_race_readiness()
    history = reader.get_race_prediction_history()

    assert history["source"] == readiness["vdot_source"] == "objective"
    assert history["series"][-1]["vdot"] == readiness["current_vdot"]
    assert (
        history["series"][-1]["predicted_time_seconds"]
        == readiness["progress"]["predicted_time_seconds"]
    )


@pytest.mark.integration
def test_half_race_predicts_its_own_time(reader_db_path: Path) -> None:
    """After a half marathon, the half prediction matches the time just run.

    The best 10 km inside the race implies a lower VDOT than the whole race, so
    without a half-distance bucket the prediction came out minutes slower.
    """
    laps = [330.0] * 7 + [322.0] * 7 + [334.0] * 7
    _insert_run_with_splits(
        reader_db_path,
        activity_id=1,
        activity_date=_recent_date(),
        split_seconds=330.0,
        n_splits=len(laps),
    )
    conn = duckdb.connect(str(reader_db_path))
    try:
        conn.executemany(
            "UPDATE splits SET duration_seconds = ? "
            "WHERE activity_id = 1 AND split_index = ?",
            [[seconds, index] for index, seconds in enumerate(laps)],
        )
    finally:
        conn.close()
    race_seconds = sum(laps) * 21.0975 / len(laps)

    reader = RaceReader(db_path=str(reader_db_path))
    result = reader.get_race_readiness()

    assert result["vdot_source"] == "objective"
    assert abs(result["predicted_times"]["half"] - race_seconds) <= 60
    curve = reader._objective_fitness_curve()
    assert curve is not None
    assert curve["objective_curve"][-1]["source_distance_km"] == 21.0
