"""The target weight the athlete set in Garmin (issue #1908).

Garmin is the only place the goal is edited: this module reads it and never
writes back. One request a sync is enough, because the nutrition settings carry
the target, its date and the weekly pace together (weights in grams).
"""

from __future__ import annotations

import logging
from datetime import date
from typing import Any

from garmin_mcp.database.connection import get_db_path, get_write_connection
from garmin_mcp.ingest.api_client import get_garmin_client
from garmin_mcp.ingest.retry import call_with_retry

logger = logging.getLogger(__name__)

#: target_weight_kg, target_date, weekly_change_kg
Goal = tuple[float | None, date | None, float | None]

_NO_GOAL: Goal = (None, None, None)


def _parse_goal(settings: Any) -> Goal:
    """The goal in Garmin's nutrition settings; ``_NO_GOAL`` when none is set.

    Raises:
        ValueError: The answer is not a settings record, so it says nothing
            about the goal and must not be read as "the goal was removed".
    """
    if not isinstance(settings, dict) or "effectiveDate" not in settings:
        raise ValueError("no nutrition settings in Garmin's answer")
    grams = settings.get("targetWeightGoal")
    if not grams:
        return _NO_GOAL
    until = settings.get("targetDate")
    pace = settings.get("weightChangeRate")
    return (
        round(grams / 1000, 2),
        date.fromisoformat(until) if until else None,
        round(pace / 1000, 3) if pace is not None else None,
    )


def ingest_weight_goal(day: str, db_path: str | None = None) -> dict[str, bool]:
    """Read the goal in force on ``day`` and store it when it differs.

    A ``day`` before the latest one already read is a backfill of old weigh-ins:
    it is not asked about, so an old goal never replaces the current one.

    Args:
        day: ``YYYY-MM-DD``, the last day of the sync window.
        db_path: Optional DuckDB path (defaults to the configured database).

    Returns:
        ``{"changed": bool}``: whether the goal differs from the last one read.
    """
    resolved_path = str(get_db_path(db_path))
    # A window that ends in the future would block every read until that day.
    as_of = min(date.fromisoformat(day), date.today())

    with get_write_connection(resolved_path) as conn:
        checked = conn.execute("SELECT max(last_seen) FROM weight_goals").fetchone()
    if checked is not None and checked[0] is not None and as_of < checked[0]:
        return {"changed": False}

    goal = _parse_goal(
        call_with_retry(
            get_garmin_client().get_nutrition_daily_settings, as_of.isoformat()
        )
    )

    with get_write_connection(resolved_path) as conn:
        row = conn.execute("""
            SELECT first_seen, target_weight_kg, target_date, weekly_change_kg
            FROM weight_goals ORDER BY last_seen DESC, first_seen DESC LIMIT 1
            """).fetchone()
        if row is None and goal == _NO_GOAL:
            return {"changed": False}
        if row is not None and tuple(row[1:]) == goal:
            conn.execute(
                "UPDATE weight_goals SET last_seen = ? WHERE first_seen = ?",
                [as_of, row[0]],
            )
            return {"changed": False}
        # A second change on the same day replaces the first.
        conn.execute(
            "INSERT OR REPLACE INTO weight_goals VALUES (?, ?, ?, ?, ?)",
            [as_of, as_of, *goal],
        )
    logger.info("Weight goal changed as of %s", day)
    return {"changed": True}
