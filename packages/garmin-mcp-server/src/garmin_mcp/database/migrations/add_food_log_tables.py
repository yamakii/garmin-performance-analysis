"""Migration: Add the ``food_log_items`` and ``my_foods`` tables (issue #1810).

The athlete's own food log is the source of truth for intake (Epic #1809): one
``food_log_items`` row per food eaten, with kcal and PFC as estimated in the
chat (``basis``: ``estimate``), read off a nutrition label (``label``) or taken
from a registered food (``my_food``). Rows are never removed: a delete sets
``deleted_at`` and an edit soft-deletes the old row and inserts a new one whose
``replaces_item_id`` names it, so every change can be traced afterwards.

``my_foods`` holds the athlete's registered foods (M3); this migration only
creates it so the schema of the milestone lands in one step.

The migration is idempotent (``CREATE SEQUENCE / TABLE IF NOT EXISTS``). The
same DDL runs from ``db_writer.py:_ensure_tables`` so a freshly-constructed
``GarminDBWriter`` already has both tables (the ``athlete_symptoms``
convention).
"""

import duckdb

FOOD_LOG_ITEMS_DDL = """
    CREATE TABLE IF NOT EXISTS food_log_items (
        item_id INTEGER PRIMARY KEY DEFAULT nextval('food_log_items_seq'),
        user_id VARCHAR NOT NULL DEFAULT 'default',
        date DATE NOT NULL,
        meal VARCHAR NOT NULL,
        eaten_at TIMESTAMP,
        name VARCHAR NOT NULL,
        amount_text VARCHAR,
        kcal INTEGER NOT NULL,
        protein_g DOUBLE,
        fat_g DOUBLE,
        carbs_g DOUBLE,
        basis VARCHAR NOT NULL,
        my_food_id INTEGER,
        created_at TIMESTAMP NOT NULL,
        deleted_at TIMESTAMP,
        replaces_item_id INTEGER
    )
"""

MY_FOODS_DDL = """
    CREATE TABLE IF NOT EXISTS my_foods (
        my_food_id INTEGER PRIMARY KEY DEFAULT nextval('my_foods_seq'),
        user_id VARCHAR NOT NULL DEFAULT 'default',
        name VARCHAR NOT NULL,
        aliases VARCHAR[],
        serving_text VARCHAR,
        kcal INTEGER NOT NULL,
        protein_g DOUBLE,
        fat_g DOUBLE,
        carbs_g DOUBLE,
        source VARCHAR NOT NULL,
        active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP NOT NULL
    )
"""


def add_food_log_tables(conn: duckdb.DuckDBPyConnection) -> None:
    """Create ``food_log_items`` and ``my_foods`` with their sequences."""
    conn.execute("CREATE SEQUENCE IF NOT EXISTS food_log_items_seq START 1")
    conn.execute(FOOD_LOG_ITEMS_DDL)
    conn.execute("CREATE SEQUENCE IF NOT EXISTS my_foods_seq START 1")
    conn.execute(MY_FOODS_DDL)
