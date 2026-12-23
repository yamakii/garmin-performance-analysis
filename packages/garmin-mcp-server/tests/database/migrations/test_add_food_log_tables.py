"""Tests for the food_log_items + my_foods migration (issue #1810)."""

from __future__ import annotations

import duckdb
import pytest

from garmin_mcp.database.migrations.add_food_log_garmin_links import (
    add_food_log_garmin_links,
)
from garmin_mcp.database.migrations.add_food_log_tables import add_food_log_tables
from garmin_mcp.database.migrations.registry import MIGRATIONS


@pytest.mark.unit
def test_add_food_log_tables_idempotent() -> None:
    """Running the migration twice keeps both tables and their sequences."""
    conn = duckdb.connect(":memory:")
    try:
        add_food_log_tables(conn)
        add_food_log_tables(conn)
        for _ in range(2):
            conn.execute(
                "INSERT INTO food_log_items (date, meal, name, kcal, basis, "
                "created_at) VALUES ('2026-12-20', 'lunch', 'うどん', 400, "
                "'estimate', '2026-12-20 12:30:00')"
            )
        ids = conn.execute(
            "SELECT item_id, user_id FROM food_log_items ORDER BY item_id"
        ).fetchall()
        assert ids == [(1, "default"), (2, "default")]
        conn.execute(
            "INSERT INTO my_foods (name, kcal, source, created_at) "
            "VALUES ('いつもの朝', 450, 'user', '2026-12-20 08:00:00')"
        )
        assert conn.execute("SELECT my_food_id, active FROM my_foods").fetchall() == [
            (1, True)
        ]
    finally:
        conn.close()


@pytest.mark.unit
def test_food_log_garmin_links_idempotent() -> None:
    """Running the migration twice keeps the links already stored (#1825)."""
    conn = duckdb.connect(":memory:")
    try:
        add_food_log_garmin_links(conn)
        conn.execute("INSERT INTO food_log_garmin_links (item_id) VALUES (7)")
        add_food_log_garmin_links(conn)
        assert conn.execute(
            "SELECT item_id, attempts, garmin_log_id FROM food_log_garmin_links"
        ).fetchall() == [(7, 0, None)]
    finally:
        conn.close()


@pytest.mark.unit
def test_food_log_migrations_registered_in_order() -> None:
    assert [m[:2] for m in MIGRATIONS[-3:-1]] == [
        (40, "add_food_log_tables"),
        (41, "add_food_log_garmin_links"),
    ]
