"""Migration: Add the ``food_log_garmin_links`` table (issue #1825).

The athlete's own food log is sent on to the Garmin nutrition log (Epic #1824).
One row per ``food_log_items`` row that was ever sent, or tried: the Garmin
``logId``, when it was sent and when it was removed again. What still has to be
sent or removed is derived from the two tables, never stored, so it cannot
drift from the log itself.

The migration is idempotent. The same DDL runs from
``db_writer.py:_ensure_tables`` (the ``food_log_items`` convention).
"""

import duckdb

FOOD_LOG_GARMIN_LINKS_DDL = """
    CREATE TABLE IF NOT EXISTS food_log_garmin_links (
        item_id INTEGER PRIMARY KEY,
        garmin_log_id VARCHAR,
        sent_at TIMESTAMP,
        removed_at TIMESTAMP,
        last_attempt_at TIMESTAMP,
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error VARCHAR
    )
"""


def add_food_log_garmin_links(conn: duckdb.DuckDBPyConnection) -> None:
    """Create ``food_log_garmin_links``."""
    conn.execute(FOOD_LOG_GARMIN_LINKS_DDL)
