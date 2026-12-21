"""Acceptance tests for the food-log tools (issue #1810, Epic #1809).

The athlete's own food log is the source of truth for intake. These tests drive
the four tools end to end through the worker's request handler with the remote
scope -- the same path claude.ai reaches through the remote garmin-db -- on a
fresh DB with the full schema.
"""

from __future__ import annotations

import asyncio
import json
import logging
from pathlib import Path
from typing import Any

import duckdb
import pytest

from garmin_mcp import remote_server
from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.tools import REMOTE_DEFS_BY_NAME
from garmin_mcp.worker import handle

FOOD_LOG_TOOLS = ("log_meal", "get_food_log", "update_food_item", "delete_food_item")
_SNAPSHOT = Path(__file__).resolve().parents[1] / "snapshots" / "remote_tools.json"

TOAST = {
    "name": "トースト",
    "amount_text": "6枚切り1枚",
    "kcal": 200,
    "protein_g": 7,
    "fat_g": 3,
    "carbs_g": 36,
    "basis": "estimate",
}
EGGS = {
    "name": "ゆで卵",
    "amount_text": "2個",
    "kcal": 150,
    "protein_g": 12,
    "fat_g": 10,
    "carbs_g": 1,
    "basis": "estimate",
}
LUNCH = {
    "name": "鶏の照り焼き定食",
    "kcal": 600,
    "protein_g": 30,
    "fat_g": 18,
    "carbs_g": 75,
    "basis": "estimate",
}


@pytest.fixture
def db_path(initialized_db_path: Path) -> Path:
    return initialized_db_path


@pytest.fixture
def call(db_path: Path):
    """Call a tool through the remote-scoped worker handler; return the response."""
    reader = GarminDBReader(db_path=str(db_path))

    def _call(tool: str, args: dict[str, Any]) -> dict[str, Any]:
        resp: dict[str, Any] = handle(
            {"op": "call", "tool": tool, "args": args}, reader, "remote"
        )
        return resp

    return _call


def _ok(resp: dict[str, Any]) -> Any:
    assert resp["ok"], resp.get("error")
    data = resp["data"]
    assert not (isinstance(data, dict) and "error" in data), data
    return data


def _is_error(resp: dict[str, Any]) -> bool:
    if not resp["ok"]:
        return True
    data = resp["data"]
    return isinstance(data, dict) and "error" in data


def _rows(db_path: Path) -> list[tuple[Any, ...]]:
    conn = duckdb.connect(str(db_path))
    try:
        return conn.execute(
            "SELECT item_id, name, kcal, deleted_at IS NOT NULL, replaces_item_id "
            "FROM food_log_items ORDER BY item_id"
        ).fetchall()
    finally:
        conn.close()


def _log_breakfast(call) -> dict[str, Any]:
    out: dict[str, Any] = _ok(
        call(
            "log_meal",
            {"date": "2026-12-20", "meal": "breakfast", "items": [TOAST, EGGS]},
        )
    )
    return out


@pytest.mark.integration
def test_log_meal_returns_day_total(call) -> None:
    out = _log_breakfast(call)

    assert out["saved"] is True
    assert out["date"] == "2026-12-20"
    assert out["meal"] == "breakfast"
    assert [i["name"] for i in out["items"]] == ["トースト", "ゆで卵"]
    assert all(isinstance(i["item_id"], int) for i in out["items"])
    total = out["day_total"]
    assert total["kcal"] == 350
    assert total["protein_g"] == pytest.approx(19)
    assert total["fat_g"] == pytest.approx(13)
    assert total["carbs_g"] == pytest.approx(37)
    assert total["item_count"] == 2


@pytest.mark.integration
def test_get_food_log_groups_by_meal(call) -> None:
    _log_breakfast(call)
    _ok(call("log_meal", {"date": "2026-12-20", "meal": "lunch", "items": [LUNCH]}))

    out = _ok(call("get_food_log", {"start_date": "2026-12-20"}))

    assert [d["date"] for d in out["days"]] == ["2026-12-20"]
    day = out["days"][0]
    assert [i["name"] for i in day["meals"]["breakfast"]] == ["トースト", "ゆで卵"]
    assert [i["name"] for i in day["meals"]["lunch"]] == ["鶏の照り焼き定食"]
    assert day["total"]["kcal"] == 950
    assert day["total"]["item_count"] == 3


@pytest.mark.integration
def test_update_food_item_keeps_history(call, db_path: Path) -> None:
    logged = _log_breakfast(call)
    egg_id = logged["items"][1]["item_id"]

    out = _ok(
        call(
            "update_food_item",
            {"item_id": egg_id, "amount_text": "1個", "kcal": 75},
        )
    )

    assert out["saved"] is True
    assert out["replaced_item_id"] == egg_id
    assert out["item"]["kcal"] == 75
    assert out["item"]["name"] == "ゆで卵"  # untouched fields carry over
    assert out["item"]["protein_g"] == pytest.approx(12)
    assert out["day_total"]["kcal"] == 275

    day = _ok(call("get_food_log", {"start_date": "2026-12-20"}))["days"][0]
    assert day["total"]["kcal"] == 275

    rows = _rows(db_path)
    assert len(rows) == 3
    old = next(r for r in rows if r[0] == egg_id)
    new = next(r for r in rows if r[0] == out["item"]["item_id"])
    assert old[3] is True  # soft-deleted
    assert new[3] is False
    assert new[4] == egg_id


@pytest.mark.integration
def test_delete_food_item_is_soft(call, db_path: Path) -> None:
    logged = _log_breakfast(call)
    toast_id = logged["items"][0]["item_id"]

    out = _ok(call("delete_food_item", {"item_id": toast_id}))

    assert out["deleted"] is True
    assert out["item_id"] == toast_id
    assert out["day_total"]["kcal"] == 150
    day = _ok(call("get_food_log", {"start_date": "2026-12-20"}))["days"][0]
    assert [i["name"] for i in day["meals"]["breakfast"]] == ["ゆで卵"]
    assert [(r[0], r[3]) for r in _rows(db_path)] == [
        (toast_id, True),
        (logged["items"][1]["item_id"], False),
    ]

    assert _is_error(call("delete_food_item", {"item_id": toast_id}))
    assert _is_error(call("delete_food_item", {"item_id": 999_999}))


@pytest.mark.integration
@pytest.mark.parametrize(
    "args",
    [
        {"date": "2026-12-20", "meal": "brunch", "items": [TOAST]},
        {"date": "2026-12-20", "meal": "breakfast", "items": [TOAST | {"kcal": -1}]},
        {"date": "2026-12-20", "meal": "breakfast", "items": [TOAST | {"kcal": 5001}]},
        {"date": "2026-12-20", "meal": "breakfast", "items": [EGGS | {"fat_g": -2}]},
        {"date": "2099-01-01", "meal": "breakfast", "items": [TOAST]},
        {"date": "2026-12-20", "meal": "breakfast", "items": []},
    ],
    ids=[
        "unknown_meal",
        "negative_kcal",
        "kcal_over_5000",
        "negative_g",
        "future",
        "empty",
    ],
)
def test_log_meal_rejects_invalid_input(call, db_path: Path, args: dict) -> None:
    assert _is_error(call("log_meal", args))
    assert _rows(db_path) == []


@pytest.mark.unit
def test_food_log_tools_are_remote() -> None:
    for name in FOOD_LOG_TOOLS:
        assert name in REMOTE_DEFS_BY_NAME, name
    assert set(FOOD_LOG_TOOLS) <= set(json.loads(_SNAPSHOT.read_text()))


class _InProcessWorker:
    """Remote-scoped worker that runs the real handler on the test DB."""

    def __init__(self, db_path: Path) -> None:
        self.reader = GarminDBReader(db_path=str(db_path))

    async def rpc(
        self, op: str, tool: str = "", args: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        req: dict[str, Any] = {"op": op, "tool": tool, "args": args or {}}
        resp: dict[str, Any] = handle(req, self.reader, "remote")
        return resp


@pytest.mark.integration
def test_food_log_remote_calls_are_audited_without_values(
    db_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    """Through the remote shim, each call writes one audit line with names only."""
    from mcp.types import CallToolRequestParams

    shim = remote_server.RemoteShim(_InProcessWorker(db_path))  # type: ignore[arg-type]
    args = {"date": "2026-12-20", "meal": "breakfast", "items": [TOAST]}

    async def _call(name: str, arguments: dict[str, Any]) -> Any:
        params = CallToolRequestParams(name=name, arguments=arguments)
        return await shim.call_tool(None, params)  # type: ignore[arg-type]

    with caplog.at_level(logging.INFO, logger="garmin_mcp.remote.audit"):
        result = asyncio.run(_call("log_meal", args))
        asyncio.run(_call("get_food_log", {"start_date": "2026-12-20"}))

    assert result.is_error in (False, None)
    lines = [
        r.getMessage() for r in caplog.records if r.name == "garmin_mcp.remote.audit"
    ]
    assert len(lines) == 2
    first = json.loads(lines[0])
    assert first["tool"] == "log_meal"
    assert first["outcome"] == "ok"
    assert sorted(first["arg_keys"]) == ["date", "items", "meal"]
    for value in ("トースト", "200", "2026-12-20", "breakfast"):
        assert all(value not in line for line in lines), value
