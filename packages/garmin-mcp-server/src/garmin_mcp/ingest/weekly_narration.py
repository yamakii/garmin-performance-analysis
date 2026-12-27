"""When the weekly narration is due, and what to say when it is missing (#1880).

Shared by the unattended runner (``scripts/weekly_narration.py``), which makes
one narration at a time, and by the Web app, which shows a line when last week's
is still missing.

The attempts are kept in a small JSON file beside the database instead of a
table: they are bookkeeping of one timer, worthless once the week is narrated.
"""

from __future__ import annotations

import json
import os
from datetime import date, datetime, time, timedelta
from pathlib import Path
from typing import Any

import duckdb

from garmin_mcp.database.connection import get_connection, get_db_path
from garmin_mcp.ingest.catch_up import find_pending_trend_period
from garmin_mcp.utils.week import get_week_start_day, week_start

MAX_ATTEMPTS = 3
# The narration reads the runs and the morning recovery values.
REQUIRED_DOMAINS = ("running", "wellness")
# A Monday-start week ends on Sunday; the line appears on Wednesday at noon.
NOTICE_AFTER_DAYS = 3
NOTICE_TIME = time(12, 0)

REASON_SYNC = "sync"


def state_path(db_path: str | None = None) -> Path:
    """The attempts file, beside the database it belongs to."""
    return Path(get_db_path(db_path)).with_name("weekly_narration_state.json")


def load_attempts(db_path: str | None = None) -> dict[str, dict[str, Any]]:
    """``{period_start: {"attempts", "reason", ...}}``; empty when unreadable."""
    try:
        data = json.loads(state_path(db_path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def save_attempts(
    attempts: dict[str, dict[str, Any]], db_path: str | None = None
) -> None:
    """Replace the attempts file in one step, so a reader never sees half of it."""
    path = state_path(db_path)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(attempts, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def synced_after(db_path: str | None, period_end: date) -> bool:
    """Whether a sync started after ``period_end`` brought in what is read.

    Any later day counts: the sync covers every day since the latest stored one.
    """
    with get_connection(get_db_path(db_path)) as conn:
        try:
            rows = conn.execute(
                "SELECT results FROM sync_runs "
                "WHERE started_at >= ? AND results IS NOT NULL",
                [period_end + timedelta(days=1)],
            ).fetchall()
        except duckdb.CatalogException:  # never synced on a schedule
            return False
    for (raw,) in rows:
        results = json.loads(raw)
        domains = [results.get(name) for name in REQUIRED_DOMAINS]
        if all(isinstance(d, dict) and "error" not in d for d in domains):
            return True
    return False


def next_period(db_path: str | None, now: datetime) -> dict[str, Any] | None:
    """The oldest finished week to narrate now, or ``None``.

    Judged as of yesterday: on its last day a week already counts as completed
    for ``find_pending_trend_period``, and a Sunday morning run would leave out
    Sunday's run.
    """
    given_up = [
        start
        for start, entry in load_attempts(db_path).items()
        if entry.get("attempts", 0) >= MAX_ATTEMPTS
    ]
    return find_pending_trend_period(
        db_path, now.date() - timedelta(days=1), skip=given_up
    )


def narration_notice(db_path: str | None, now: datetime) -> dict[str, Any] | None:
    """Last week, when its narration should exist by now and does not.

    Looks at the narrations themselves rather than at the runner's record, so it
    also speaks up when the timer never ran. ``reason`` is ``None`` when unknown.
    A database without any weekly narration does not use the feature: ``None``.
    """
    with get_connection(get_db_path(db_path)) as conn:
        start = week_start(now.date(), get_week_start_day(conn)) - timedelta(days=7)
        end = start + timedelta(days=6)
        if now < datetime.combine(end + timedelta(days=NOTICE_AFTER_DAYS), NOTICE_TIME):
            return None
        row = conn.execute(
            "SELECT count(*), count(*) FILTER (WHERE period_start = ?) "
            "FROM trend_analyses WHERE granularity = 'week'",
            [start],
        ).fetchone()
    if row is None or row[0] == 0 or row[1] > 0:
        return None

    entry = load_attempts(db_path).get(str(start))
    if entry is not None:
        reason = entry.get("reason")
    else:
        reason = None if synced_after(db_path, end) else REASON_SYNC
    return {"period_start": str(start), "period_end": str(end), "reason": reason}
