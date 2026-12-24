"""Acceptance tests: the food log is sent on to Garmin (issue #1825, Epic #1824).

The athlete's own food log stays the source of truth; Garmin gets a copy that
follows every add, edit and delete. Everything goes through the worker's request
handler with the remote scope, against an in-memory Garmin whose responses have
the shape of the real ones.
"""

from __future__ import annotations

import random
from collections.abc import Callable
from pathlib import Path
from typing import Any

import duckdb
import pytest

from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.ingest import api_client
from garmin_mcp.worker import handle
from tests.fakes_garmin_nutrition import MEAL_IDS, FakeGarminNutrition

DAY = "2026-12-20"
BREAKFAST, SNACK = MEAL_IDS["BREAKFAST"], MEAL_IDS["SNACKS"]

Call = Callable[..., Any]


def _food(name: str, kcal: int, p: float, f: float, c: float) -> dict[str, Any]:
    return {
        "name": name,
        "kcal": kcal,
        "protein_g": p,
        "fat_g": f,
        "carbs_g": c,
        "basis": "estimate",
    }


TOAST = _food("トースト", 200, 7.25, 3, 36)
EGGS = _food("ゆで卵", 150, 12, 10.5, 1)
WATER = {"name": "水", "kcal": 0, "basis": "estimate"}


@pytest.fixture
def garmin(monkeypatch: pytest.MonkeyPatch) -> FakeGarminNutrition:
    """The logged-in Garmin client is the fake, and sending is switched on."""
    fake = FakeGarminNutrition()
    monkeypatch.setattr(api_client, "_client", fake)
    monkeypatch.setenv("GARMIN_FOOD_LOG_PUSH", "1")
    return fake


@pytest.fixture
def db_path(initialized_db_path: Path) -> Path:
    return initialized_db_path


@pytest.fixture
def call(db_path: Path) -> Call:
    return _caller(str(db_path))


@pytest.fixture
def memory_call(initialized_memory_db_path: str) -> Call:
    """``call`` on an in-memory database, for the long edit sequences."""
    return _caller(initialized_memory_db_path)


def _caller(db_path: str) -> Call:
    reader = GarminDBReader(db_path=db_path)
    balance = reader.get_energy_balance
    reader.get_energy_balance = (  # type: ignore[method-assign]
        lambda **kw: balance(**kw, as_of="2026-12-22")
    )

    def _call(tool: str, **args: Any) -> Any:
        resp = handle({"op": "call", "tool": tool, "args": args}, reader, "remote")
        assert resp["ok"], resp.get("error")
        data = resp["data"]
        assert not (isinstance(data, dict) and "error" in data), data
        return data

    return _call


def _log(call: Call, *items: dict[str, Any], meal: str = "breakfast") -> Any:
    return call("log_meal", date=DAY, meal=meal, items=list(items))


def _garmin_states(call: Call) -> dict[str, str]:
    day = call("get_food_log", start_date=DAY)["days"][0]
    return {i["name"]: i["garmin"] for items in day["meals"].values() for i in items}


@pytest.mark.integration
def test_log_meal_sends_to_garmin(call: Call, garmin: FakeGarminNutrition) -> None:
    out = _log(call, TOAST, EGGS, WATER)

    assert out["garmin"]["status"] == "synced"
    assert out["garmin"]["unsent"] == 0
    assert garmin.foods(DAY) == [
        ("ゆで卵", BREAKFAST, 150),
        ("トースト", BREAKFAST, 200),
    ]
    total = garmin.total(DAY)
    assert total == {"calories": 350, "protein": 19.25, "fat": 13.5, "carbs": 37}
    # Water has nothing Garmin accepts: kept here, never counted as unsent.
    assert _garmin_states(call) == {
        "トースト": "sent",
        "ゆで卵": "sent",
        "水": "not_applicable",
    }


@pytest.mark.integration
def test_update_and_delete_follow_to_garmin(
    call: Call, garmin: FakeGarminNutrition
) -> None:
    toast, eggs = _log(call, TOAST, EGGS)["items"]
    toast_log_id = garmin.log_ids(DAY)["トースト"]

    out = call("update_food_item", item_id=eggs["item_id"], kcal=75, meal="snack")
    assert out["garmin"]["status"] == "synced"
    assert garmin.foods(DAY) == [("ゆで卵", SNACK, 75), ("トースト", BREAKFAST, 200)]
    assert garmin.log_ids(DAY)["トースト"] == toast_log_id  # left alone

    out = call("delete_food_item", item_id=toast["item_id"])
    assert out["garmin"]["status"] == "synced"
    assert garmin.foods(DAY) == [("ゆで卵", SNACK, 75)]


@pytest.mark.integration
def test_garmin_failure_keeps_the_meal(call: Call, garmin: FakeGarminNutrition) -> None:
    garmin.offline = True

    out = _log(call, TOAST, EGGS)

    assert out["saved"] is True
    assert out["day_total"]["kcal"] == 350
    assert out["garmin"]["status"] == "pending"
    assert out["garmin"]["unsent"] == 2
    assert _garmin_states(call) == {"トースト": "unsent", "ゆで卵": "unsent"}

    # Garmin is back: the next meal takes the waiting ones along.
    garmin.offline = False
    out = _log(call, _food("バナナ", 90, 1, 0, 22), meal="snack")
    assert out["garmin"]["status"] == "synced"
    assert garmin.total(DAY)["calories"] == 440


@pytest.mark.integration
def test_lost_response_does_not_duplicate(
    call: Call, garmin: FakeGarminNutrition
) -> None:
    garmin.fail_next = ["lost"]  # Garmin saved it, but the answer never came
    assert _log(call, TOAST)["garmin"]["status"] == "pending"

    out = call("sync_food_log_to_garmin", date=DAY)

    assert out["unsent"] == 0
    assert garmin.foods(DAY) == [("トースト", BREAKFAST, 200)]


@pytest.mark.integration
def test_sync_tool_reports_totals(call: Call, garmin: FakeGarminNutrition) -> None:
    garmin.offline = True
    _log(call, TOAST)
    garmin.offline = False

    out = call("sync_food_log_to_garmin")  # no date: every day with unsent items

    assert (out["sent"], out["removed"], out["unsent"]) == (1, 0, 0)
    (day,) = out["days"]
    assert day["date"] == DAY
    assert day["own_total"]["kcal"] == day["garmin_total"]["kcal"] == 200
    assert day["garmin_total"]["protein_g"] == pytest.approx(7.25)
    assert day["match"] is True

    # Something entered in the Garmin app itself: reported, never touched.
    garmin.quick_add_food(DAY, SNACK, 100, name="アプリで入れたもの")
    (day,) = call("sync_food_log_to_garmin", date=DAY)["days"]
    assert day["garmin_total"]["kcal"] == 300
    assert day["match"] is False
    assert len(garmin.foods(DAY)) == 2


@pytest.mark.integration
def test_push_is_off_by_default(
    call: Call, garmin: FakeGarminNutrition, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("GARMIN_FOOD_LOG_PUSH")

    out = _log(call, TOAST)

    assert out["saved"] is True
    assert out["garmin"]["status"] == "off"
    assert garmin.calls == []


@pytest.mark.integration
def test_energy_balance_ignores_echo(
    call: Call, garmin: FakeGarminNutrition, db_path: Path
) -> None:
    """Garmin's intake for a day we sent food to is a copy of our own log."""
    other_day = "2026-12-19"
    with duckdb.connect(str(db_path)) as conn:
        for day, kcal in ((DAY, 350), (other_day, 1500)):
            conn.execute(
                "INSERT INTO daily_energy (date, consumed_kcal, includes_consumed, "
                "total_kcal, active_kcal, bmr_kcal, coverage_seconds, awake_seconds, "
                "asleep_seconds, fetched_at, first_fetched_at, post_close_revisions) "
                "VALUES (?, ?, TRUE, 2400, 430, 1970, 86400, 58000, 28400, "
                "'2026-12-21 06:00:00', '2026-12-21 06:00:00', 0)",
                [day, kcal],
            )
    items = _log(call, TOAST, EGGS)["items"]

    def intake() -> dict[str, tuple[Any, Any]]:
        days = call("get_energy_balance", end_date=DAY)["days"]
        return {d["date"]: (d["intake_kcal"], d["intake_source"]) for d in days}

    assert intake()[DAY] == (350, "food_log")  # not 700
    for item in items:
        call("delete_food_item", item_id=item["item_id"])

    assert intake()[DAY] == (None, None)  # the stale 350 is not intake
    assert intake()[other_day] == (1500, "garmin")  # never sent to: as before


@pytest.mark.integration
@pytest.mark.parametrize("seed", range(15))
def test_garmin_ends_equal_to_the_log_for_any_sequence(
    memory_call: Call, garmin: FakeGarminNutrition, seed: int
) -> None:
    """Property: whatever is edited and whatever fails, one good sync evens out.

    Names and values repeat on purpose, so records can only be told apart by
    their link. The food entered in the Garmin app must survive throughout.
    """
    call = memory_call
    garmin.quick_add_food(DAY, SNACK, 55, name="アプリで入れたもの")
    rng = random.Random(seed)
    live: dict[int, tuple[str, int, int]] = {}
    for _ in range(14):
        garmin.offline = rng.random() < 0.2
        garmin.fail_next = [rng.choice(("down", "lost"))] if rng.random() < 0.4 else []
        action = rng.choice(("add", "add", "update", "delete")) if live else "add"
        name, kcal = rng.choice(("おにぎり", "味噌汁")), rng.choice((100, 200))
        if action == "add":
            out = _log(call, _food(name, kcal, 5, 1, 30))
            live[out["items"][0]["item_id"]] = (name, BREAKFAST, kcal)
            continue
        item_id = rng.choice(sorted(live))
        old = live.pop(item_id)
        if action == "delete":
            call("delete_food_item", item_id=item_id)
        else:
            out = call("update_food_item", item_id=item_id, kcal=kcal)
            live[out["item"]["item_id"]] = (old[0], BREAKFAST, kcal)

    garmin.offline, garmin.fail_next = False, []
    assert call("sync_food_log_to_garmin", date=DAY)["unsent"] == 0

    mine = [("アプリで入れたもの", SNACK, 55)]
    assert garmin.foods(DAY) == sorted([*live.values(), *mine])
