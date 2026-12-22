"""Edge cases of sending the food log to Garmin (issue #1825)."""

from __future__ import annotations

import fcntl
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import duckdb
import pytest
from garminconnect import (
    GarminConnectAuthenticationError,
    GarminConnectConnectionError,
)

from garmin_mcp.database import food_log
from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.ingest import api_client, food_log_push
from tests.fakes_garmin_nutrition import MEAL_IDS, FakeGarminNutrition

DAY = "2026-12-20"


@pytest.fixture
def garmin(monkeypatch: pytest.MonkeyPatch) -> FakeGarminNutrition:
    fake = FakeGarminNutrition()
    monkeypatch.setattr(api_client, "_client", fake)
    monkeypatch.setenv("GARMIN_FOOD_LOG_PUSH", "1")
    return fake


@pytest.fixture
def db_path(initialized_db_path: Path) -> str:
    return str(initialized_db_path)


def _log(db_path: str, name: str, kcal: int = 100, **kwargs: Any) -> int:
    args: dict[str, Any] = {"date": DAY, "meal": "breakfast", **kwargs}
    out = food_log.log_meal(
        items=[{"name": name, "kcal": kcal, "basis": "estimate"}],
        db_path=db_path,
        **args,
    )
    return int(out["items"][0]["item_id"])


@pytest.mark.integration
def test_one_refused_item_does_not_block_the_others(
    garmin: FakeGarminNutrition, db_path: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    _log(db_path, "だめな品")
    _log(db_path, "おにぎり")
    send = garmin.quick_add_food

    def refuse(cdate: str, meal_id: int, calories: int, **kw: Any) -> Any:
        if kw["name"] == "だめな品":
            err = GarminConnectConnectionError("400")
            err.response = SimpleNamespace(status_code=400)  # type: ignore[assignment]
            raise err
        return send(cdate, meal_id, calories, **kw)

    monkeypatch.setattr(garmin, "quick_add_food", refuse)

    out = food_log_push.push_food_log(db_path)

    assert (out["status"], out["sent"], out["unsent"]) == ("pending", 1, 1)
    assert out["reason"] == "GarminConnectConnectionError"
    assert [f[0] for f in garmin.foods(DAY)] == ["おにぎり"]


@pytest.mark.integration
def test_expired_login_is_renewed_once(
    garmin: FakeGarminNutrition, db_path: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    class Expired:
        def get_nutrition_daily_food_log(self, _day: str) -> Any:
            raise GarminConnectAuthenticationError("401")

    _log(db_path, "おにぎり")
    clients = [garmin, Expired()]
    monkeypatch.setattr(food_log_push, "get_garmin_client", lambda: clients.pop())

    assert food_log_push.push_food_log(db_path)["status"] == "synced"

    _log(db_path, "味噌汁")
    clients[:] = [garmin, Expired(), Expired()]
    out = food_log_push.push_food_log(db_path)
    assert (out["status"], len(clients)) == ("pending", 1)  # no third login


@pytest.mark.integration
def test_deleted_after_a_lost_answer_leaves_nothing_on_garmin(
    garmin: FakeGarminNutrition, db_path: str
) -> None:
    item_id = _log(db_path, "おにぎり")
    garmin.fail_next = ["lost"]
    assert food_log_push.push_food_log(db_path)["status"] == "pending"
    food_log.delete_food_item(item_id=item_id, db_path=db_path)

    assert food_log_push.push_food_log(db_path)["status"] == "synced"
    assert garmin.foods(DAY) == []


@pytest.mark.integration
def test_record_already_deleted_in_the_app_counts_as_removed(
    garmin: FakeGarminNutrition, db_path: str
) -> None:
    item_id = _log(db_path, "おにぎり")
    food_log_push.push_food_log(db_path)
    garmin.days[DAY].clear()
    food_log.delete_food_item(item_id=item_id, db_path=db_path)

    out = food_log_push.push_food_log(db_path)
    assert (out["status"], out["removed"]) == ("synced", 1)


@pytest.mark.integration
def test_waits_while_another_process_is_sending(
    garmin: FakeGarminNutrition, db_path: str
) -> None:
    _log(db_path, "おにぎり")
    with open(f"{db_path}.garmin-push.lock", "w") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        out = food_log_push.push_food_log(db_path)
    assert (out["status"], out["reason"]) == ("pending", "PushBusyError")
    assert garmin.calls == []


@pytest.mark.integration
def test_equal_record_from_the_garmin_app_is_not_taken_for_ours(
    garmin: FakeGarminNutrition, db_path: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    garmin.quick_add_food(DAY, MEAL_IDS["BREAKFAST"], 100, name="おにぎり")
    logged_food = garmin._logged_food
    monkeypatch.setattr(
        garmin,
        "_logged_food",
        lambda f: logged_food(f) | ({"logSource": "GCM"} if not f["mealTime"] else {}),
    )
    _log(db_path, "おにぎり")

    food_log_push.push_food_log(db_path)

    assert len(garmin.foods(DAY)) == 2


@pytest.mark.integration
@pytest.mark.parametrize(
    ("meal", "eaten_at", "created_at", "expected"),
    [
        ("breakfast", "2026-12-20T06:40", "2026-12-20 12:30:00", "06:40:00"),
        ("breakfast", None, "2026-12-20 08:10:05", "08:10:05"),
        ("breakfast", None, "2026-12-20 12:30:00", "07:00:00"),  # logged at noon
        ("dinner", None, "2026-12-21 18:30:00", "18:00:00"),  # logged the day after
        ("snack", None, "2026-12-20 22:15:00", "22:15:00"),
        ("snack", None, "2026-12-21 08:00:00", "15:00:00"),
    ],
)
def test_meal_time(
    garmin: FakeGarminNutrition,
    db_path: str,
    meal: str,
    eaten_at: str | None,
    created_at: str,
    expected: str,
) -> None:
    _log(db_path, "x" * 120, meal=meal, eaten_at=eaten_at)
    with duckdb.connect(db_path) as conn:
        conn.execute("UPDATE food_log_items SET created_at = ?", [created_at])

    assert food_log_push.push_food_log(db_path)["status"] == "synced"

    (record,) = garmin.days[DAY]
    assert record["mealTime"] == expected
    assert len(record["name"]) == 100  # Garmin's limit


@pytest.mark.integration
def test_values_changed_by_garmin_do_not_pile_up_records(
    garmin: FakeGarminNutrition, db_path: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Garmin may store other values than it was sent; the link must still hold."""
    send = garmin.quick_add_food
    monkeypatch.setattr(
        garmin, "quick_add_food", lambda d, m, kcal, **kw: send(d, m, kcal + 1, **kw)
    )
    _log(db_path, "おにぎり")
    for _ in range(3):
        assert food_log_push.push_food_log(db_path)["status"] == "synced"
    assert len(garmin.foods(DAY)) == 1


@pytest.mark.integration
def test_unreadable_answers_stop_after_a_few_attempts(
    garmin: FakeGarminNutrition, db_path: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    send = garmin.quick_add_food

    def odd(d: str, m: int, kcal: int, **kw: Any) -> Any:
        send(d, m, kcal + 1, **kw)
        return {}

    monkeypatch.setattr(garmin, "quick_add_food", odd)
    _log(db_path, "おにぎり")
    for _ in range(9):
        out = food_log_push.push_food_log(db_path)
    assert out["reason"] == "TooManyAttemptsError"
    assert len(garmin.foods(DAY)) == food_log_push.MAX_ATTEMPTS


@pytest.mark.integration
def test_food_typed_in_by_hand_after_a_failed_send_survives_the_delete(
    garmin: FakeGarminNutrition, db_path: str
) -> None:
    item_id = _log(db_path, "おにぎり")
    garmin.fail_next = ["down"]
    food_log_push.push_food_log(db_path)
    garmin.quick_add_food(DAY, MEAL_IDS["BREAKFAST"], 100, name="おにぎり")
    garmin.days[DAY][0]["logTimestamp"] = "2099-01-01T00:00:00.000Z"
    food_log.delete_food_item(item_id=item_id, db_path=db_path)

    assert food_log_push.push_food_log(db_path)["status"] == "synced"
    assert len(garmin.foods(DAY)) == 1


@pytest.mark.integration
def test_refused_send_does_not_mark_the_day_as_a_copy(
    garmin: FakeGarminNutrition, db_path: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Garmin's own intake stays usable on a day nothing of ours reached."""
    with duckdb.connect(db_path) as conn:
        conn.execute(
            "INSERT INTO daily_energy (date, consumed_kcal, includes_consumed, "
            "fetched_at, first_fetched_at, post_close_revisions) VALUES "
            "(?, 1500, TRUE, '2026-12-28', '2026-12-28', 0)",
            [DAY],
        )

    def refuse(*_: Any, **__: Any) -> Any:
        err = GarminConnectConnectionError("400")
        err.response = SimpleNamespace(status_code=400)  # type: ignore[assignment]
        raise err

    monkeypatch.setattr(garmin, "quick_add_food", refuse)
    item_id = _log(db_path, "おにぎり")
    food_log_push.push_food_log(db_path)
    food_log.delete_food_item(item_id=item_id, db_path=db_path)
    food_log_push.push_food_log(db_path)

    out = GarminDBReader(db_path=db_path).get_energy_balance(
        end_date=DAY, as_of="2026-12-28"
    )
    day = next(d for d in out["days"] if d["date"] == DAY)
    assert (day["intake_kcal"], day["intake_source"]) == (1500, "garmin")


@pytest.mark.integration
def test_counts_what_was_sent_before_a_failure(
    garmin: FakeGarminNutrition, db_path: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    for name in ("おにぎり", "味噌汁"):
        _log(db_path, name)
    send = garmin.quick_add_food

    def second_fails(d: str, m: int, kcal: int, **kw: Any) -> Any:
        if garmin.days.get(d):
            raise GarminConnectConnectionError("503")
        return send(d, m, kcal, **kw)

    monkeypatch.setattr(garmin, "quick_add_food", second_fails)
    out = food_log_push.push_food_log(db_path)
    assert (out["sent"], out["unsent"]) == (1, 1)
