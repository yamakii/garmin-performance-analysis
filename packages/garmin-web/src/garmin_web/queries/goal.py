"""Read-only queries for the athlete goal tables.

Reads the athlete's current focus, race goals, and season retrospectives from
the three athlete-centric tables (``athlete_profile``, ``athlete_goals``,
``season_retrospectives``). Registration/updates are owned by the CLI
(``/set-goal``); the Web app is display-only.

The profile prose is served without emoji (Issue #1428): a profile saved before
the write gate existed may still carry some.
"""

import datetime as _dt

import duckdb
from garmin_mcp.validation.pictographs import strip_pictographs

_SELECT_PROFILE = """
    SELECT current_focus, focus_notes, updated_at
    FROM athlete_profile
    WHERE user_id = ?
"""

_SELECT_GOALS = """
    SELECT
        goal_id,
        race_name,
        race_date,
        priority,
        goal_type,
        distance_km,
        target_time_seconds,
        status,
        notes,
        official_net_seconds,
        official_gross_seconds,
        official_announced_seconds,
        official_status
    FROM athlete_goals
    WHERE user_id = ?
    ORDER BY goal_id
"""

# The watch's time of a race; the organiser's is in the goal itself (#1852).
# The run on race day whose distance is closest to the race's, within 5 %: a
# warm-up jog recorded the same day must not be read as the result.
_SELECT_RACE_RESULT = """
    SELECT CAST(total_time_seconds AS INTEGER)
    FROM activities
    WHERE activity_date = CAST(? AS DATE)
      AND total_time_seconds > 0
      AND abs(total_distance_km - ?) <= 0.05 * ?
    ORDER BY abs(total_distance_km - ?)
    LIMIT 1
"""

_SELECT_RETROSPECTIVES = """
    SELECT
        retro_id,
        season_label,
        period_start,
        period_end,
        narrative,
        key_learnings
    FROM season_retrospectives
    WHERE user_id = ?
    ORDER BY retro_id
"""


def _row_to_dict(columns: list[str], row: tuple) -> dict:
    """Zip a row into a dict, converting date/datetime values to str."""
    record: dict = {}
    for col, value in zip(columns, row, strict=True):
        if isinstance(value, _dt.date | _dt.datetime):
            record[col] = str(value)
        else:
            record[col] = value
    return record


def _race_result_seconds(conn: duckdb.DuckDBPyConnection, goal: dict) -> int | None:
    """Recorded time of the run that matches this race, or None."""
    race_date, distance = goal["race_date"], goal["distance_km"]
    if race_date is None or distance is None:
        return None
    try:
        row = conn.execute(
            _SELECT_RACE_RESULT, [race_date, distance, distance, distance]
        ).fetchone()
    except duckdb.CatalogException:
        # A database with a profile but no runs ingested yet.
        return None
    return row[0] if row is not None else None


def get_goal(
    conn: duckdb.DuckDBPyConnection,
    user_id: str = "default",
) -> dict:
    """Get the athlete goal payload (profile + goals + retrospectives).

    Args:
        conn: Open DuckDB connection (read-only is sufficient).
        user_id: Profile owner identifier (defaults to ``"default"``).

    Returns:
        Dict shaped as::

            {
                "profile": {
                    "current_focus": str | None,
                    "focus_notes": str | None,
                    "updated_at": str | None,
                },
                "goals": [ {goal columns..., "result_time_seconds": int | None}, ... ],
                "retrospectives": [ {retro columns...}, ... ],
            }

        When no profile row exists the profile fields are ``None`` and the
        lists are empty. All date/timestamp values are converted to ``str``.
    """
    profile_row = conn.execute(_SELECT_PROFILE, [user_id]).fetchone()
    if profile_row is None:
        profile: dict = {
            "current_focus": None,
            "focus_notes": None,
            "updated_at": None,
        }
    else:
        profile = {
            "current_focus": (
                strip_pictographs(profile_row[0]) if profile_row[0] else profile_row[0]
            ),
            "focus_notes": (
                strip_pictographs(profile_row[1]) if profile_row[1] else profile_row[1]
            ),
            "updated_at": (str(profile_row[2]) if profile_row[2] is not None else None),
        }

    goal_result = conn.execute(_SELECT_GOALS, [user_id])
    goal_columns = [desc[0] for desc in goal_result.description]
    goals = [_row_to_dict(goal_columns, row) for row in goal_result.fetchall()]
    for goal in goals:
        goal["result_time_seconds"] = _race_result_seconds(conn, goal)

    retro_result = conn.execute(_SELECT_RETROSPECTIVES, [user_id])
    retro_columns = [desc[0] for desc in retro_result.description]
    retrospectives = [
        _row_to_dict(retro_columns, row) for row in retro_result.fetchall()
    ]

    return {
        "profile": profile,
        "goals": goals,
        "retrospectives": retrospectives,
    }
