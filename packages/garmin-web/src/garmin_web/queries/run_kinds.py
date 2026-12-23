"""What each run of the list was: its session type, purpose and race (#1845).

The run page resolves the same thing through the run report, which reads a
90-day window per run -- too heavy for a list of hundreds. This module asks the
same functions (``prescription_for_activity``, ``resolve_purpose``) with what
one query per table gives, so the two agree wherever a prescription, a race or
the run's length settles it. What only the laps can tell (an unprescribed rep
session) stays unnamed here.
"""

from collections import defaultdict
from typing import Any

import duckdb
from garmin_mcp.analysis.derivations import intensity_class, prescription_for_activity
from garmin_mcp.analysis.run_purpose import resolve_purpose

# A race of the goals is the run of that day and that distance; the warm-up of
# a race day is a run of its own. The same 5% as the goal page's result.
_RACE_TOLERANCE = 0.05

_OFFICIAL_TIME = (
    "official_net_seconds",
    "official_gross_seconds",
    "official_announced_seconds",
    "official_status",
)

_SELECT_RACES = f"""
    SELECT race_date, race_name, distance_km, {", ".join(_OFFICIAL_TIME)}
    FROM athlete_goals
    WHERE user_id = ? AND race_date IS NOT NULL AND distance_km IS NOT NULL
"""

# Latest batch per week, as the plan page reads it.
_SELECT_PRESCRIPTIONS = """
    WITH latest AS (
        SELECT week_start_date, MAX(batch_id) AS batch_id
        FROM weekly_prescriptions WHERE user_id = ?
        GROUP BY week_start_date
    )
    SELECT p.*
    FROM weekly_prescriptions p
    JOIN latest l ON p.week_start_date = l.week_start_date
                 AND p.batch_id = l.batch_id
    WHERE p.user_id = ?
    ORDER BY p.date, p.prescription_id
"""

_SELECT_TRAINING_TYPES = "SELECT activity_id, training_type FROM hr_efficiency"

# How the plan writes an inferred purpose. Goal pace is what a plan asks for,
# so a long run nobody prescribed is a long run and no more.
_SESSION_BY_INFERRED = {
    "race": "race",
    "long_easy": "long",
    "long_goal_pace": "long",
    "tempo": "tempo",
    "recovery": "recovery",
    "easy": "easy",
}


def _rows(
    conn: duckdb.DuckDBPyConnection, sql: str, params: list[Any]
) -> list[dict[str, Any]]:
    """The rows as dicts; none from a database without the table."""
    try:
        result = conn.execute(sql, params)
    except duckdb.CatalogException:
        return []
    columns = [desc[0] for desc in result.description]
    return [dict(zip(columns, row, strict=True)) for row in result.fetchall()]


def _registered_race(
    races: list[dict[str, Any]], day: str, km: float | None
) -> dict[str, Any] | None:
    """The race of the goals this run was, by its day and distance."""
    if km is None:
        return None
    for race in races:
        distance = race["distance_km"]
        if (
            str(race["race_date"]) == day
            and abs(km - distance) <= _RACE_TOLERANCE * distance
        ):
            return race
    return None


def _answered(
    prescriptions: list[dict[str, Any]],
    activity_id: int,
    day_runs: list[dict[str, Any]],
) -> dict[str, Any] | None:
    """The prescription the run carried out, None when it did something else."""
    row = prescription_for_activity(prescriptions, activity_id, day_runs)
    if row is None or row.get("status") in ("replaced", "skipped"):
        return None
    return None if (intensity_class(row.get("session_type")) or 0) == 0 else row


def _inferred_session(run: dict[str, Any], training_type: str | None) -> str | None:
    """The session type the run's own data points to, None when it is not clear."""
    seconds = run["total_time_seconds"]
    effort = intensity_class(training_type)
    purpose = resolve_purpose(
        None,
        {
            "activity_name": run["activity_name"],
            "moving_minutes": seconds / 60 if seconds is not None else None,
            "intensity_class": effort,
            "training_type": training_type,
        },
    )
    # Without a reading of the effort, or with a hard one, "easy" is only what
    # is left when nothing else matched.
    if purpose.id == "easy" and effort != 1:
        return None
    return _SESSION_BY_INFERRED.get(purpose.id)


def attach_run_kinds(
    conn: duckdb.DuckDBPyConnection,
    activities: list[dict[str, Any]],
    user_id: str = "default",
) -> None:
    """Add ``session_type``, ``purpose`` and ``race_name`` to each activity.

    A race also gets the organiser's result (``official_*``, #1852), beside the
    watch's ``total_time_seconds``; every other run has None there.

    ``session_type`` / ``purpose`` use the plan's vocabulary; ``session_type``
    is None when nothing says what the run was. ``activities`` must hold every
    run of each day it touches, which a list bounded by dates does.
    """
    races = _rows(conn, _SELECT_RACES, [user_id])
    prescriptions: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in _rows(conn, _SELECT_PRESCRIPTIONS, [user_id, user_id]):
        prescriptions[str(row["date"])].append(row)
    training_types = {
        row["activity_id"]: row["training_type"]
        for row in _rows(conn, _SELECT_TRAINING_TYPES, [])
    }
    day_runs: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for run in activities:
        seconds = run["total_time_seconds"]
        day_runs[run["activity_date"]].append(
            {
                "activity_id": run["activity_id"],
                "distance_km": run["total_distance_km"],
                "duration_min": seconds / 60 if seconds is not None else None,
            }
        )
    for runs in day_runs.values():
        runs.sort(key=lambda run: (-(run["distance_km"] or 0), run["activity_id"]))

    for run in activities:
        day = run["activity_date"]
        run.update(session_type=None, purpose=None, race_name=None)
        run.update(dict.fromkeys(_OFFICIAL_TIME))
        race = _registered_race(races, day, run["total_distance_km"])
        if race is not None:
            run.update(session_type="race", purpose="race", race_name=race["race_name"])
            run.update({key: race[key] for key in _OFFICIAL_TIME})
            continue
        asked = _answered(prescriptions[day], run["activity_id"], day_runs[day])
        if asked is not None:
            run.update(session_type=asked["session_type"], purpose=asked.get("purpose"))
            continue
        run["session_type"] = _inferred_session(
            run, training_types.get(run["activity_id"])
        )
