"""Bulk row inserts for test seeding.

DuckDB's ``executemany`` runs one statement per row: a 2000-sample
``time_series_metrics`` series took ~0.9 s per seed, which made the per-second
series tests the slowest reader tests in the suite. Passing each column as one
list and ``unnest``-ing them inserts the same rows in a single statement
(~0.01 s).
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

import duckdb


def bulk_insert(
    conn: duckdb.DuckDBPyConnection,
    table: str,
    columns: Sequence[str],
    rows: Sequence[Sequence[Any]],
) -> None:
    """Insert ``rows`` (one tuple per row, in ``columns`` order) in one statement."""
    if not rows:
        return
    column_lists = [list(values) for values in zip(*rows, strict=True)]
    if len(column_lists) != len(columns):
        raise ValueError(
            f"rows have {len(column_lists)} values, expected {len(columns)}"
        )
    selects = ", ".join("unnest(?)" for _ in columns)
    conn.execute(
        f"INSERT INTO {table} ({', '.join(columns)}) SELECT {selects}",
        column_lists,
    )
