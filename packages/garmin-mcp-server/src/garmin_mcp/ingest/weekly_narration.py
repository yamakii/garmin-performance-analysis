"""What to say when last week's coach narration is missing (issue #1880).

The narration is written unattended, by a Claude Duet schedule, so nothing else
would say that it stopped. The Web app shows a line from this.
"""

from __future__ import annotations

import json
from datetime import date, datetime, time, timedelta
from typing import Any

import duckdb

from garmin_mcp.database.connection import get_connection, get_db_path
from garmin_mcp.utils.week import get_week_start_day, week_start

# The narration reads the runs and the morning recovery values.
REQUIRED_DOMAINS = ("running", "wellness")
# A Monday-start week ends on Sunday; the line appears on Wednesday at noon.
NOTICE_AFTER_DAYS = 3
NOTICE_TIME = time(12, 0)

REASON_SYNC = "sync"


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


def narration_notice(db_path: str | None, now: datetime) -> dict[str, Any] | None:
    """Last week, when its narration should exist by now and does not.

    ``reason`` is ``"sync"`` when the week's data never came in, else ``None``.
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
    reason = None if synced_after(db_path, end) else REASON_SYNC
    return {"period_start": str(start), "period_end": str(end), "reason": reason}
