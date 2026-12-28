"""Migration: Add the ``weight_goals`` table (issue #1908).

The athlete keeps the target weight in Garmin. One row is one goal as the sync
saw it: ``first_seen`` is the day it was first read and ``last_seen`` the latest
day it was still there, so the row with the latest ``last_seen`` is the goal in
force. A null ``target_weight_kg`` means there was no goal from that day.

Idempotent. The DDL is owned by this migration alone (issue #342).
"""

import duckdb


def add_weight_goals_table(conn: duckdb.DuckDBPyConnection) -> None:
    """Create ``weight_goals`` (idempotent)."""
    conn.execute("""
        CREATE TABLE IF NOT EXISTS weight_goals (
            first_seen DATE PRIMARY KEY,
            last_seen DATE NOT NULL,
            target_weight_kg DOUBLE,
            target_date DATE,
            weekly_change_kg DOUBLE
        )
    """)
