"""The training load day by day (Issue #1897)."""

from __future__ import annotations

import datetime as _dt
from typing import Any

import duckdb
from garmin_mcp.database.db_reader import GarminDBReader

_SELECT_LAST_RUNS = """
    SELECT DISTINCT activity_date FROM activities
    WHERE activity_date <= ?
    ORDER BY activity_date DESC LIMIT ?
"""


def get_daily_load(
    conn: duckdb.DuckDBPyConnection, end: _dt.date, days: int
) -> list[dict[str, Any]]:
    """Return ``{date, acwr, acute_load_7d}`` for the ``days`` days up to ``end``.

    A day without a run keeps the load of the last run before it, the reference
    day ``get_acwr`` takes by default, so the last entry always equals the
    current value shown elsewhere. A day before the first run has nulls.
    """
    reader = GarminDBReader.from_connection(conn)
    rows = conn.execute(_SELECT_LAST_RUNS, (end, days + 1)).fetchall()
    run_days = [_dt.date.fromisoformat(str(row[0])[:10]) for row in rows]
    loads: dict[_dt.date, dict[str, Any]] = {}
    result: list[dict[str, Any]] = []
    for back in range(days - 1, -1, -1):
        day = end - _dt.timedelta(days=back)
        last_run = next((run for run in run_days if run <= day), None)
        if last_run is not None and last_run not in loads:
            loads[last_run] = reader.get_acwr(last_run.isoformat())
        load = loads[last_run] if last_run is not None else {}
        result.append(
            {
                "date": day.isoformat(),
                "acwr": load.get("acwr"),
                "acute_load_7d": load.get("acute_load_7d"),
            }
        )
    return result
