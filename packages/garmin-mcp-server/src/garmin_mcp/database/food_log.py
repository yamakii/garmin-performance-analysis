"""The athlete's own food log: write and read ``food_log_items`` (issue #1810).

Rows are never removed. A delete sets ``deleted_at``; an edit sets
``deleted_at`` on the old row and inserts a new row whose ``replaces_item_id``
names it, so every change stays traceable. Reads see only live rows
(``deleted_at IS NULL``).

Timestamps are naive local time, the convention of ``daily_energy.fetched_at``
and ``intake_confirmations.confirmed_at``, so the energy-balance reader can
compare an edit against a confirmation (#1811).
"""

from __future__ import annotations

from datetime import date as date_cls
from datetime import datetime
from typing import Any

import duckdb

from garmin_mcp.database.connection import get_connection, get_write_connection
from garmin_mcp.database.food_log_garmin import FROM_SQL, STATE_SQL, count_pending
from garmin_mcp.validation.pictographs import reject_pictographs

MEALS: tuple[str, ...] = ("breakfast", "lunch", "dinner", "snack")
BASES: tuple[str, ...] = ("my_food", "label", "estimate")
MAX_ITEM_KCAL = 5000

_ITEM_COLUMNS = (
    "item_id, CAST(date AS VARCHAR), meal, eaten_at, name, amount_text, kcal, "
    "protein_g, fat_g, carbs_g, basis, my_food_id, created_at, replaces_item_id"
)
_ITEM_KEYS = (
    "item_id",
    "date",
    "meal",
    "eaten_at",
    "name",
    "amount_text",
    "kcal",
    "protein_g",
    "fat_g",
    "carbs_g",
    "basis",
    "my_food_id",
    "created_at",
    "replaces_item_id",
)
_EDITABLE = (
    "name",
    "amount_text",
    "kcal",
    "protein_g",
    "fat_g",
    "carbs_g",
    "meal",
    "basis",
)


def _now() -> datetime:
    return datetime.now().replace(microsecond=0)


def _validate_date(value: str) -> date_cls:
    day = date_cls.fromisoformat(value)
    if day > date_cls.today():
        raise ValueError(f"date {value} is in the future")
    return day


def _validate_item(item: dict[str, Any], *, where: str) -> None:
    if not item.get("name"):
        raise ValueError(f"{where}: every item needs a name")
    kcal = item.get("kcal")
    if not isinstance(kcal, int) or not 0 <= kcal <= MAX_ITEM_KCAL:
        raise ValueError(f"{where}: kcal must be 0-{MAX_ITEM_KCAL}, got {kcal!r}")
    for key in ("protein_g", "fat_g", "carbs_g"):
        grams = item.get(key)
        if grams is not None and grams < 0:
            raise ValueError(f"{where}: {key} must not be negative, got {grams!r}")
    if item.get("basis") not in BASES:
        raise ValueError(
            f"{where}: basis must be one of {BASES}, got {item.get('basis')!r}"
        )
    if item.get("meal") is not None and item["meal"] not in MEALS:
        raise ValueError(f"{where}: meal must be one of {MEALS}, got {item['meal']!r}")
    reject_pictographs({k: item.get(k) for k in ("name", "amount_text")}, where=where)


def _row_to_item(row: tuple[Any, ...]) -> dict[str, Any]:
    item = dict(zip(_ITEM_KEYS, row, strict=True))
    for key in ("eaten_at", "created_at"):
        if item[key] is not None:
            item[key] = item[key].isoformat()
    return item


def day_total(
    conn: duckdb.DuckDBPyConnection, user_id: str, day: str
) -> dict[str, Any]:
    row = conn.execute(
        "SELECT COALESCE(SUM(kcal), 0), COALESCE(SUM(protein_g), 0), "
        "COALESCE(SUM(fat_g), 0), COALESCE(SUM(carbs_g), 0), COUNT(*) "
        "FROM food_log_items WHERE user_id = ? AND date = ? AND deleted_at IS NULL",
        (user_id, day),
    ).fetchone()
    assert row is not None
    return {
        "date": day,
        "kcal": int(row[0]),
        "protein_g": round(float(row[1]), 1),
        "fat_g": round(float(row[2]), 1),
        "carbs_g": round(float(row[3]), 1),
        "item_count": int(row[4]),
    }


def _fetch_item(
    conn: duckdb.DuckDBPyConnection, item_id: int, user_id: str
) -> dict[str, Any]:
    row = conn.execute(
        f"SELECT {_ITEM_COLUMNS} FROM food_log_items "
        "WHERE item_id = ? AND user_id = ? AND deleted_at IS NULL",
        (item_id, user_id),
    ).fetchone()
    if row is None:
        raise ValueError(f"food log item {item_id} not found or already deleted")
    return _row_to_item(row)


def _insert(
    conn: duckdb.DuckDBPyConnection,
    *,
    user_id: str,
    day: str,
    meal: str,
    eaten_at: str | None,
    item: dict[str, Any],
    created_at: datetime,
    replaces_item_id: int | None = None,
) -> int:
    row = conn.execute(
        """
        INSERT INTO food_log_items (
            user_id, date, meal, eaten_at, name, amount_text, kcal, protein_g,
            fat_g, carbs_g, basis, my_food_id, created_at, replaces_item_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        RETURNING item_id
        """,
        (
            user_id,
            day,
            meal,
            eaten_at,
            item["name"],
            item.get("amount_text"),
            item["kcal"],
            item.get("protein_g"),
            item.get("fat_g"),
            item.get("carbs_g"),
            item["basis"],
            item.get("my_food_id"),
            created_at,
            replaces_item_id,
        ),
    ).fetchone()
    assert row is not None
    return int(row[0])


def log_meal(
    *,
    date: str,
    meal: str,
    items: list[dict[str, Any]],
    eaten_at: str | None = None,
    user_id: str = "default",
    db_path: str,
) -> dict[str, Any]:
    """Save one meal's items and return them with the day's new total."""
    _validate_date(date)
    if meal not in MEALS:
        raise ValueError(f"log_meal: meal must be one of {MEALS}, got {meal!r}")
    if not items:
        raise ValueError("log_meal: items must not be empty")
    for item in items:
        _validate_item(item, where="log_meal")
    if eaten_at is not None:
        datetime.fromisoformat(eaten_at)

    created_at = _now()
    with get_write_connection(db_path) as conn:
        ids = [
            _insert(
                conn,
                user_id=user_id,
                day=date,
                meal=meal,
                eaten_at=eaten_at,
                item=item,
                created_at=created_at,
            )
            for item in items
        ]
        saved = [_fetch_item(conn, item_id, user_id) for item_id in ids]
        total = day_total(conn, user_id, date)
    return {
        "saved": True,
        "date": date,
        "meal": meal,
        "items": saved,
        "day_total": total,
    }


def update_food_item(
    *,
    item_id: int,
    changes: dict[str, Any],
    user_id: str = "default",
    db_path: str,
) -> dict[str, Any]:
    """Replace one live item: soft-delete it and insert the edited copy."""
    unknown = set(changes) - set(_EDITABLE)
    if unknown:
        raise ValueError(f"update_food_item: cannot change {sorted(unknown)}")
    if not changes:
        raise ValueError("update_food_item: nothing to change")

    now = _now()
    with get_write_connection(db_path) as conn:
        old = _fetch_item(conn, item_id, user_id)
        new = {**old, **changes}
        _validate_item(new, where="update_food_item")
        conn.execute(
            "UPDATE food_log_items SET deleted_at = ? WHERE item_id = ?",
            (now, item_id),
        )
        new_id = _insert(
            conn,
            user_id=user_id,
            day=old["date"],
            meal=new["meal"],
            eaten_at=old["eaten_at"],
            item=new,
            created_at=now,
            replaces_item_id=item_id,
        )
        saved = _fetch_item(conn, new_id, user_id)
        total = day_total(conn, user_id, old["date"])
    return {
        "saved": True,
        "item": saved,
        "replaced_item_id": item_id,
        "day_total": total,
    }


def delete_food_item(
    *, item_id: int, user_id: str = "default", db_path: str
) -> dict[str, Any]:
    """Soft-delete one live item and return the day's new total."""
    with get_write_connection(db_path) as conn:
        old = _fetch_item(conn, item_id, user_id)
        conn.execute(
            "UPDATE food_log_items SET deleted_at = ? WHERE item_id = ?",
            (_now(), item_id),
        )
        total = day_total(conn, user_id, old["date"])
    return {"deleted": True, "item_id": item_id, "day_total": total}


def get_food_log(
    *,
    start_date: str,
    end_date: str | None = None,
    user_id: str = "default",
    db_path: str,
) -> dict[str, Any]:
    """Live items per day, grouped by meal, with each day's total.

    Each item says whether Garmin has it (``garmin``), each day how many sends
    and removals are still open (``garmin_unsent``).
    """
    start = date_cls.fromisoformat(start_date)
    end = date_cls.fromisoformat(end_date) if end_date else start
    if end < start:
        raise ValueError("get_food_log: end_date is before start_date")

    with get_connection(db_path) as conn:
        rows = conn.execute(
            f"SELECT {_ITEM_COLUMNS} FROM food_log_items "
            "WHERE user_id = ? AND date BETWEEN ? AND ? AND deleted_at IS NULL "
            "ORDER BY date, item_id",
            (user_id, str(start), str(end)),
        ).fetchall()
        items = [_row_to_item(r) for r in rows]
        states = dict(
            conn.execute(
                f"SELECT i.item_id, {STATE_SQL} FROM {FROM_SQL} "
                "WHERE i.user_id = ? AND i.date BETWEEN ? AND ? "
                "AND i.deleted_at IS NULL",
                (user_id, str(start), str(end)),
            ).fetchall()
        )
        for item in items:
            item["garmin"] = states[item["item_id"]]
        days: list[dict[str, Any]] = []
        for day in sorted({i["date"] for i in items}):
            meals: dict[str, list[dict[str, Any]]] = {m: [] for m in MEALS}
            for item in items:
                if item["date"] == day:
                    meals[item["meal"]].append(item)
            days.append(
                {
                    "date": day,
                    "meals": meals,
                    "total": day_total(conn, user_id, day),
                    "garmin_unsent": count_pending(conn, user_id, day),
                }
            )
    return {"start_date": str(start), "end_date": str(end), "days": days}
