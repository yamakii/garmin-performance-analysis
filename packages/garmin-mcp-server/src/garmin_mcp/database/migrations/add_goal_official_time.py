"""Migration: Add the official race time to ``athlete_goals`` (issue #1852).

The only time a race had was the watch's (``activities.total_time_seconds``);
the organiser's result lived in the prose of the goal's notes. Four nullable
columns give it a place of its own:

- ``official_net_seconds`` / ``official_gross_seconds``
- ``official_announced_seconds``: the one time a small meet publishes without
  saying whether it is net or gross
- ``official_status``: ``provisional`` or ``final``

The migration is idempotent and leaves every existing goal as it is.
"""

import duckdb

OFFICIAL_TIME_COLUMNS = {
    "official_net_seconds": "INTEGER",
    "official_gross_seconds": "INTEGER",
    "official_announced_seconds": "INTEGER",
    "official_status": "VARCHAR",
}


def add_goal_official_time(conn: duckdb.DuckDBPyConnection) -> None:
    """Add the four ``official_*`` columns to ``athlete_goals``."""
    table = conn.execute(
        "SELECT 1 FROM information_schema.tables WHERE table_name = 'athlete_goals'"
    ).fetchone()
    if table is None:
        return
    for column, sql_type in OFFICIAL_TIME_COLUMNS.items():
        conn.execute(
            f"ALTER TABLE athlete_goals ADD COLUMN IF NOT EXISTS {column} {sql_type}"
        )
