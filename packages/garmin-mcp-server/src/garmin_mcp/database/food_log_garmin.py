"""What of the food log still has to reach Garmin (issue #1825).

Read and write side of ``food_log_garmin_links``. The state of an item is
derived from its log row and its link:

- ``not_applicable`` -- no energy and no macros; Garmin refuses such a record.
- ``sent`` / ``unsent`` -- a live item with / without a Garmin ``logId``.
- a deleted item is still to be removed while it has a ``logId`` without
  ``removed_at``, or while a send was tried whose outcome is unknown.

``last_attempt_at`` is set while a send may have reached Garmin; a definite
refusal clears it, so such an item never counts as sent.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal

import duckdb

from garmin_mcp.database.connection import get_connection, get_write_connection

GarminState = Literal["sent", "unsent", "not_applicable"]

_SENDABLE = (
    "(i.kcal > 0 OR ROUND(COALESCE(i.protein_g, 0), 2) > 0 "
    "OR ROUND(COALESCE(i.fat_g, 0), 2) > 0 OR ROUND(COALESCE(i.carbs_g, 0), 2) > 0)"
)
_TO_SEND = f"(i.deleted_at IS NULL AND l.garmin_log_id IS NULL AND {_SENDABLE})"
_TO_REMOVE = (
    "(i.deleted_at IS NOT NULL AND l.item_id IS NOT NULL AND l.removed_at IS NULL)"
)
PENDING_SQL = f"({_TO_SEND} OR {_TO_REMOVE})"
STATE_SQL = (
    f"CASE WHEN NOT {_SENDABLE} THEN 'not_applicable' "
    "WHEN l.garmin_log_id IS NULL THEN 'unsent' ELSE 'sent' END"
)
MAY_BE_ON_GARMIN_SQL = "(l.garmin_log_id IS NOT NULL OR l.last_attempt_at IS NOT NULL)"
FROM_SQL = "food_log_items i LEFT JOIN food_log_garmin_links l ON l.item_id = i.item_id"


@dataclass(frozen=True)
class PendingItem:
    """A food-log row that Garmin does not reflect yet."""

    item_id: int
    meal: str
    eaten_at: datetime | None
    created_at: datetime
    name: str
    kcal: int
    protein_g: float
    fat_g: float
    carbs_g: float
    deleted: bool
    garmin_log_id: str | None
    attempts: int
    last_attempt_at: datetime | None


def count_pending(
    conn: duckdb.DuckDBPyConnection, user_id: str, day: str | None = None
) -> int:
    """Sends and removals still to do, on one day or on all of them."""
    row = conn.execute(
        f"SELECT COUNT(*) FROM {FROM_SQL} WHERE i.user_id = ? AND {PENDING_SQL} "
        "AND (CAST(? AS DATE) IS NULL OR i.date = ?)",
        (user_id, day, day),
    ).fetchone()
    assert row is not None
    return int(row[0])


def pending_total(db_path: str, user_id: str) -> int:
    """:func:`count_pending` over every day, on its own connection."""
    with get_connection(db_path) as conn:
        return count_pending(conn, user_id)


def pending_dates(db_path: str, user_id: str) -> list[str]:
    """Days with something to send or remove, newest first."""
    with get_connection(db_path) as conn:
        rows = conn.execute(
            f"SELECT DISTINCT CAST(i.date AS VARCHAR) AS day FROM {FROM_SQL} "
            f"WHERE i.user_id = ? AND {PENDING_SQL} ORDER BY day DESC",
            (user_id,),
        ).fetchall()
    return [str(r[0]) for r in rows]


def load_day(
    db_path: str, user_id: str, day: str
) -> tuple[list[PendingItem], set[str]]:
    """The day's pending items (oldest first) and the ``logId`` already linked."""
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT i.item_id, i.meal, i.eaten_at, i.created_at, i.name, i.kcal, "
            "COALESCE(i.protein_g, 0), COALESCE(i.fat_g, 0), COALESCE(i.carbs_g, 0), "
            "i.deleted_at IS NOT NULL, l.garmin_log_id, COALESCE(l.attempts, 0), "
            f"l.last_attempt_at FROM {FROM_SQL} "
            f"WHERE i.user_id = ? AND i.date = ? AND {PENDING_SQL} ORDER BY i.item_id",
            (user_id, day),
        ).fetchall()
        linked = conn.execute(
            f"SELECT l.garmin_log_id FROM {FROM_SQL} WHERE i.user_id = ? "
            "AND i.date = ? AND l.garmin_log_id IS NOT NULL AND l.removed_at IS NULL",
            (user_id, day),
        ).fetchall()
    return [PendingItem(*r) for r in rows], {str(r[0]) for r in linked}


def _upsert(
    db_path: str, item_id: int, assignments: str, args: tuple[Any, ...]
) -> None:
    with get_write_connection(db_path) as conn:
        conn.execute(
            "INSERT INTO food_log_garmin_links (item_id) VALUES (?) "
            "ON CONFLICT DO NOTHING",
            (item_id,),
        )
        conn.execute(
            f"UPDATE food_log_garmin_links SET {assignments} WHERE item_id = ?",
            (*args, item_id),
        )


def record_attempt(db_path: str, item_id: int, now: datetime) -> None:
    """Note that a send is about to happen, before its outcome is known."""
    _upsert(db_path, item_id, "attempts = attempts + 1, last_attempt_at = ?", (now,))


def record_error(db_path: str, item_id: int, error_type: str) -> None:
    """Keep the exception's type name; its text may carry account details."""
    _upsert(db_path, item_id, "last_error = ?", (error_type,))


def record_not_applied(db_path: str, item_id: int) -> None:
    """Garmin surely does not have the item from the last attempt."""
    _upsert(db_path, item_id, "last_attempt_at = NULL", ())


def record_sent(db_path: str, item_id: int, log_id: str, now: datetime) -> None:
    _upsert(
        db_path,
        item_id,
        "garmin_log_id = ?, sent_at = ?, last_error = NULL",
        (log_id, now),
    )


def record_removed(db_path: str, item_id: int, now: datetime) -> None:
    _upsert(db_path, item_id, "removed_at = ?, last_error = NULL", (now,))
