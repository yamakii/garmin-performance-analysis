"""Acceptance tests: get_energy_balance reads the athlete's own food log.

Issue #1811, Epic #1809. Everything goes through the worker's request handler
(the path MCP clients reach): meals are logged with ``log_meal``, the day is
confirmed with ``save_intake_confirmation`` and the result is read with
``get_energy_balance``. Only ``daily_energy`` (the Garmin side) is seeded by SQL.
"""

from __future__ import annotations

import json
import random
from collections.abc import Callable
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

import duckdb
import pytest

from garmin_mcp.database import food_log
from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.worker import handle

DAY = "2026-12-20"
_GOLDEN = (
    Path(__file__).resolve().parents[1]
    / "snapshots"
    / "energy_balance_without_food_log.json"
)

Call = Callable[..., Any]


@pytest.fixture
def db_path(initialized_db_path: Path) -> Path:
    return initialized_db_path


@pytest.fixture
def call_tool(db_path: Path) -> Call:
    return _caller(str(db_path))


@pytest.fixture
def memory_call_tool(initialized_memory_db_path: str) -> Call:
    """``call_tool`` on an in-memory database, for the long edit sequences."""
    return _caller(initialized_memory_db_path)


def _caller(db_path: str) -> Call:
    """Call one tool; ``as_of`` sets "today" for ``get_energy_balance``."""
    reader = GarminDBReader(db_path=db_path)
    original = reader.get_energy_balance

    def _call(tool: str, args: dict[str, Any], *, as_of: str = "2026-12-22") -> Any:
        reader.get_energy_balance = (  # type: ignore[method-assign]
            lambda **kw: original(**kw, as_of=as_of)
        )
        resp = handle({"op": "call", "tool": tool, "args": args}, reader)
        assert resp["ok"], resp.get("error")
        return resp["data"]

    return _call


def _seed_garmin_day(db_path: Path | str, day: str, *, consumed: int) -> None:
    """A fully worn day: 2400 kcal spent, ``consumed`` kcal from Garmin/MFP."""
    fetched = datetime.fromisoformat(day) + timedelta(days=1, hours=6)
    with duckdb.connect(str(db_path)) as conn:
        conn.execute(
            "INSERT INTO daily_energy (date, consumed_kcal, includes_consumed, "
            "total_kcal, active_kcal, bmr_kcal, coverage_seconds, awake_seconds, "
            "asleep_seconds, fetched_at, first_fetched_at, post_close_revisions) "
            "VALUES (?, ?, TRUE, 2400, 430, 1970, 86400, 58000, 28400, ?, ?, 0)",
            [day, consumed, fetched, fetched],
        )


def _log_three_meals(call_tool: Call) -> list[int]:
    """Breakfast 500 + lunch 700 + dinner 700 = 1900 kcal; return the item ids."""
    ids = []
    for meal, kcal in (("breakfast", 500), ("lunch", 700), ("dinner", 700)):
        item = {"name": meal, "kcal": kcal, "basis": "estimate"}
        out = call_tool("log_meal", {"date": DAY, "meal": meal, "items": [item]})
        ids.append(out["items"][0]["item_id"])
    return ids


def _day(call_tool: Call, *, as_of: str = "2026-12-22") -> dict[str, Any]:
    out = call_tool("get_energy_balance", {"end_date": DAY}, as_of=as_of)
    row: dict[str, Any] = next(d for d in out["days"] if d["date"] == DAY)
    return row


@pytest.mark.integration
def test_energy_balance_uses_food_log(call_tool: Call, db_path: Path) -> None:
    _seed_garmin_day(db_path, DAY, consumed=0)
    _log_three_meals(call_tool)

    day = _day(call_tool)

    assert day["intake_kcal"] == 1900
    assert day["intake_source"] == "food_log"
    assert day["balance_kcal"] == -500
    assert day["intake_status"] == "provisional"
    assert day["used"] is True


@pytest.mark.integration
def test_food_log_wins_over_garmin_intake(call_tool: Call, db_path: Path) -> None:
    _seed_garmin_day(db_path, DAY, consumed=1500)
    before = _day(call_tool)
    assert (before["intake_kcal"], before["intake_source"]) == (1500, "garmin")

    _log_three_meals(call_tool)

    after = _day(call_tool)
    assert (after["intake_kcal"], after["intake_source"]) == (1900, "food_log")


@pytest.mark.integration
def test_food_log_confirmed_day_is_settled(
    call_tool: Call, db_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _seed_garmin_day(db_path, DAY, consumed=0)
    item_ids = _log_three_meals(call_tool)
    call_tool("save_intake_confirmation", {"date": DAY, "status": "complete"})

    confirmed = _day(call_tool)
    assert confirmed["intake_status"] == "settled"
    assert confirmed["confirmation"]["ignored"] is False

    # One item is removed a minute later: the confirmation no longer describes
    # the log, so the day goes back to provisional.
    later = datetime.now().replace(microsecond=0) + timedelta(minutes=1)
    monkeypatch.setattr(food_log, "_now", lambda: later)
    call_tool("delete_food_item", {"item_id": item_ids[0]})

    edited = _day(call_tool)
    assert edited["intake_kcal"] == 1400
    assert edited["intake_status"] == "provisional"
    assert edited["confirmation"]["ignored"] is True


@pytest.mark.integration
def test_food_log_today_is_in_progress(call_tool: Call) -> None:
    """Today is visible while it is being logged, before any Garmin sync."""
    _log_three_meals(call_tool)

    day = _day(call_tool, as_of=DAY)

    assert day["intake_kcal"] == 1900
    assert day["intake_source"] == "food_log"
    assert day["intake_status"] == "in_progress"
    assert day["used"] is False


def _seed_history_without_food_log(db_path: Path) -> None:
    """36 days (08-22..09-26) reaching every intake and expenditure status."""
    # offset from 08-22 -> overrides of an ordinary logged, fully worn day
    special: dict[int, dict[str, Any] | None] = {
        10: {"consumed": 0},  # not_logged (fetched after the settle time)
        14: {"consumed": 700},  # suspect_low
        15: {"consumed": 700},  # suspect_low lifted by "complete"
        16: {"consumed": 1700},  # "incomplete"
        17: {"consumed": 700, "changed": True},  # "complete" before a change
        20: {"coverage": 40_000},  # unsynced
        22: {"awake": 10_000},  # low_wear
        25: None,  # no_data
        34: {"consumed": 0, "next_morning": True},  # pending
        35: {"consumed": 909, "coverage": 37_260, "next_morning": True},  # today
    }
    first = date(2026, 8, 22)
    with duckdb.connect(str(db_path)) as conn:
        for i in range(36):
            opts = special.get(i, {})
            if opts is None:
                continue
            day = first + timedelta(days=i)
            midnight = datetime.combine(day, datetime.min.time())
            late = i >= 32 or opts.get("next_morning")
            fetched = midnight + timedelta(days=1 if late else 8, hours=6)
            changed = midnight + timedelta(days=3) if opts.get("changed") else None
            conn.execute(
                "INSERT INTO daily_energy (date, consumed_kcal, includes_consumed, "
                "total_kcal, active_kcal, bmr_kcal, coverage_seconds, "
                "awake_seconds, asleep_seconds, fetched_at, first_fetched_at, "
                "post_close_revisions, consumed_changed_at) "
                "VALUES (?, ?, TRUE, ?, 400, 1970, ?, ?, 28000, ?, ?, 0, ?)",
                [
                    day,
                    opts.get("consumed", 1700 + (i * 37) % 300),
                    2200 + (i * 53) % 400,
                    opts.get("coverage", 86_400),
                    opts.get("awake", 58_000),
                    fetched,
                    fetched,
                    changed,
                ],
            )
            if i % 2 == 0:
                conn.execute(
                    "INSERT INTO body_composition (measurement_id, date, weight_kg) "
                    "VALUES (?, ?, ?)",
                    [i + 1, day, round(80 - i * 0.05 + (i % 3) * 0.1, 2)],
                )
        for offset, status in ((15, "complete"), (16, "incomplete"), (17, "complete")):
            day = first + timedelta(days=offset)
            conn.execute(
                "INSERT INTO intake_confirmations "
                "(user_id, date, status, note, confirmed_at) "
                "VALUES ('default', ?, ?, NULL, ?)",
                [
                    day,
                    status,
                    datetime.combine(day, datetime.min.time()) + timedelta(days=2),
                ],
            )
        conn.execute(
            "INSERT INTO training_blocks "
            "(block_id, sequence, phase, title, start_date, end_date, weight_mode) "
            "VALUES (1, 1, 'build', 'block', '2026-08-01', '2026-10-31', '維持')"
        )


@pytest.mark.integration
def test_days_without_food_log_unchanged(call_tool: Call, db_path: Path) -> None:
    """Differential: the golden file is the output of the code before #1811."""
    _seed_history_without_food_log(db_path)

    out = call_tool(
        "get_energy_balance",
        {"end_date": "2026-09-25", "window_days": 35},
        as_of="2026-09-26",
    )

    golden = json.loads(_GOLDEN.read_text())
    assert {d["intake_status"] for d in golden["days"]} == {
        "no_data",
        "in_progress",
        "pending",
        "not_logged",
        "athlete_reported_incomplete",
        "suspect_low",
        "provisional",
        "settled",
    }
    for day in out["days"]:
        source = day.pop("intake_source")
        assert source == (None if day["intake_kcal"] is None else "garmin"), day
    assert out == golden


@pytest.mark.integration
@pytest.mark.parametrize("seed", range(10))
def test_intake_equals_live_items_for_any_edit_sequence(
    memory_call_tool: Call, initialized_memory_db_path: str, seed: int
) -> None:
    """Property: after any adds and deletes, intake is the sum of what is left.

    With nothing left the day falls back to Garmin's own value (1500).
    """
    call_tool = memory_call_tool
    _seed_garmin_day(initialized_memory_db_path, DAY, consumed=1500)
    rng = random.Random(seed)
    live: dict[int, int] = {}
    for _ in range(12):
        if live and rng.random() < 0.5:
            item_id = rng.choice(sorted(live))
            call_tool("delete_food_item", {"item_id": item_id})
            del live[item_id]
        else:
            kcal = rng.randint(0, 1200)
            item = {"name": "x", "kcal": kcal, "basis": "estimate"}
            out = call_tool("log_meal", {"date": DAY, "meal": "snack", "items": [item]})
            live[out["items"][0]["item_id"]] = kcal

        day = _day(call_tool)
        expected = (sum(live.values()), "food_log") if live else (1500, "garmin")
        assert (day["intake_kcal"], day["intake_source"]) == expected
