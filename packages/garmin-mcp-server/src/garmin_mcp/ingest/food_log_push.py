"""Send the athlete's own food log on to the Garmin nutrition log (issue #1825).

The own log is the source of truth and is saved before anything here runs; a
Garmin failure only leaves items unsent, to be picked up by the next logged
meal, the daily ``scheduled_sync`` or ``sync_food_log_to_garmin``.

A day is evened out rather than replayed: read Garmin's records for the day,
remove the ones whose item was deleted, then send the live items that have no
record. An edit is a delete plus a new item, because Garmin cannot update a
quick add. Before sending, a record that already looks exactly like the item
and belongs to no other item is adopted: that is how a write whose answer got
lost is not repeated. The Garmin web app marks its quick adds the same way, so an
equal one typed in there is adopted too (it is the same food, not a second one).
A record is only ever deleted when it is linked to a deleted item, or when its
timestamp shows that it came from our own unanswered send.

Nothing is sent unless ``GARMIN_FOOD_LOG_PUSH=1``, so that tests and evals on a
throwaway database never write to a real account.
"""

from __future__ import annotations

import fcntl
import logging
import os
import time
from collections.abc import Generator
from contextlib import contextmanager
from datetime import date as date_cls
from datetime import datetime, timedelta
from typing import Any

from garmin_mcp.database import food_log_garmin as links
from garmin_mcp.database.connection import get_connection, is_memory_db_path
from garmin_mcp.database.food_log import day_total
from garmin_mcp.ingest.api_client import get_garmin_client, reset_client
from garmin_mcp.ingest.retry import is_auth_error, is_rate_limit_error

logger = logging.getLogger(__name__)

PUSH_ENV = "GARMIN_FOOD_LOG_PUSH"
# How long one call may keep starting new work; the rest waits for the next one.
BUDGET_SECONDS = 30.0
# An item that keeps failing after this many sends waits for a sync of its own
# day, so that an unforeseen answer can never pile up records on Garmin.
MAX_ATTEMPTS = 5
# Our send stamps the record itself, right after the attempt is noted.
_OWN_SEND_WINDOW = timedelta(minutes=2)
MAX_NAME = 100  # Garmin's limit for a quick add
_GARMIN_MEALS = {
    "breakfast": "BREAKFAST",
    "lunch": "LUNCH",
    "dinner": "DINNER",
    "snack": "SNACKS",
}
# Garmin gives the snack meal no time window.
_DEFAULT_MEAL_TIME = "15:00:00"
# Rounding of the own total (0.1 g) plus Garmin's, never a real difference.
_MACRO_TOLERANCE_G = 0.15


class PushBusyError(RuntimeError):
    """Another process is sending the food log right now."""


class PushBudgetError(RuntimeError):
    """The time for one call is used up."""


class TooManyAttemptsError(RuntimeError):
    """The item failed too often to be sent again on its own."""


class UnreadableFoodLogError(RuntimeError):
    """Garmin's food log does not have the expected shape."""


def push_enabled() -> bool:
    return os.environ.get(PUSH_ENV) == "1"


def _now() -> datetime:
    return datetime.now().replace(microsecond=0)


@contextmanager
def _single_push(db_path: str) -> Generator[None]:
    """One sender at a time: two would both see an item as unsent."""
    if is_memory_db_path(db_path):
        yield
        return
    with open(f"{db_path}.garmin-push.lock", "w") as handle:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as exc:
            raise PushBusyError("another push is running") from exc
        yield


def _status_code(exc: Exception) -> int | None:
    status = getattr(getattr(exc, "response", None), "status_code", None)
    return status if isinstance(status, int) else None


def _is_refused(exc: Exception) -> bool:
    """Garmin refused this one record; the others may still go through."""
    status = _status_code(exc)
    if status is not None:
        return 400 <= status < 500 and status not in (401, 403, 429)
    return isinstance(exc, ValueError)


def _is_not_applied(exc: Exception) -> bool:
    """The write surely did not happen (a timeout or a 5xx may have)."""
    return (
        _is_refused(exc)
        or 400 <= (_status_code(exc) or 0) < 500
        or is_auth_error(exc)
        or is_rate_limit_error(exc)
    )


@contextmanager
def _no_retries(client: Any) -> Generator[None]:
    """One try per request: the library would repeat a timed-out read for a minute."""
    before = getattr(client, "retry_attempts", None)
    client.retry_attempts = 0
    try:
        yield
    finally:
        client.retry_attempts = before if before is not None else 3


# ----------------------------------------------------------------------------
# Garmin's records of one day
# ----------------------------------------------------------------------------


class _GarminDay:
    """The day's Garmin records, kept current while the day is evened out."""

    def __init__(self, client: Any, day: str, linked: set[str]) -> None:
        self.client = client
        self.day = day
        self.linked = linked
        self._load(client.get_nutrition_daily_food_log(day))

    def _load(self, food_log: Any) -> None:
        details = food_log.get("mealDetails") if isinstance(food_log, dict) else None
        if not isinstance(details, list):
            raise UnreadableFoodLogError("no mealDetails in the food log")
        self.meals = {
            d["meal"].get("defaultMealName") or d["meal"].get("mealName"): d["meal"]
            for d in details
        }
        self.records: dict[str, dict[str, Any]] = {
            f["logId"]: f for d in details for f in d.get("loggedFoods") or []
        }

    def _meal(self, item: links.PendingItem) -> dict[str, Any]:
        meal = self.meals.get(_GARMIN_MEALS[item.meal])
        if meal is None:
            raise UnreadableFoodLogError(f"Garmin has no {item.meal} meal")
        return dict(meal)

    def find(self, item: links.PendingItem) -> str | None:
        """A record equal to the item that belongs to no item yet.

        Food entered in the Garmin phone app has another source and never counts.
        """
        meal_id = self._meal(item)["mealId"]
        for log_id, record in self.records.items():
            if (
                log_id not in self.linked
                and record.get("logCategory") == "QUICK_ADD"
                and record.get("logSource") == "GCW"
                and record.get("mealId") == meal_id
                and _same_food(record, item)
            ):
                return log_id
        return None

    def find_own_send(self, item: links.PendingItem) -> str | None:
        """The record our own unanswered send of ``item`` left, if it did."""
        if item.last_attempt_at is None:
            return None
        log_id = self.find(item)
        if log_id is None:
            return None
        stamp = _local_time(self.records[log_id].get("logTimestamp"))
        if stamp is None or abs(stamp - item.last_attempt_at) > _OWN_SEND_WINDOW:
            return None
        return log_id

    def remove(self, log_id: str) -> None:
        if log_id in self.records:
            self.client.delete_food_logs(self.day, log_id)
            del self.records[log_id]
        self.linked.discard(log_id)

    def add(self, item: links.PendingItem) -> str:
        meal = self._meal(item)
        before = set(self.records)
        answer = self.client.quick_add_food(
            self.day,
            meal["mealId"],
            item.kcal,
            name=_garmin_name(item),
            protein=round(item.protein_g, 2),
            fat=round(item.fat_g, 2),
            carbs=round(item.carbs_g, 2),
            meal_time=_meal_time(item, meal, self.day),
        )
        # The answer is the whole day in no particular order. What is new in it is
        # ours, whatever Garmin made of the values; only if something else came
        # in at the same moment do the values have to tell them apart.
        self._load(answer)
        new = self.records.keys() - before
        log_id = next(iter(new)) if len(new) == 1 else self.find(item)
        if log_id is None or log_id in before:
            raise UnreadableFoodLogError("the new record is not in the answer")
        return log_id


def _local_time(stamp: Any) -> datetime | None:
    """Garmin's UTC timestamp as naive local time, like the link's own times."""
    try:
        return datetime.fromisoformat(stamp).astimezone().replace(tzinfo=None)
    except (TypeError, ValueError):
        return None


def _garmin_name(item: links.PendingItem) -> str:
    return item.name.strip()[:MAX_NAME].strip()


def _same_food(record: dict[str, Any], item: links.PendingItem) -> bool:
    content = record.get("nutritionContent") or {}
    name = (record.get("foodMetaData") or {}).get("foodName") or ""
    return (
        name == _garmin_name(item)
        and content.get("calories") == item.kcal
        and all(
            abs((content.get(key) or 0) - grams) < 0.011
            for key, grams in (
                ("protein", item.protein_g),
                ("fat", item.fat_g),
                ("carbs", item.carbs_g),
            )
        )
    )


def _meal_time(item: links.PendingItem, meal: dict[str, Any], day: str) -> str:
    """When the food was eaten, as far as known.

    The time of logging stands in only on the day itself and inside the meal's
    window: food is often logged later than it was eaten.
    """
    if item.eaten_at is not None:
        return item.eaten_at.strftime("%H:%M:%S")
    start, end = meal.get("startTime"), meal.get("endTime")
    logged = item.created_at.strftime("%H:%M:%S")
    same_day = item.created_at.date().isoformat() == day
    if same_day and (not start or not end or start <= logged <= end):
        return logged
    return str(start or _DEFAULT_MEAL_TIME)


# ----------------------------------------------------------------------------
# Evening out
# ----------------------------------------------------------------------------


def _sync_day(
    client: Any,
    db_path: str,
    user_id: str,
    day: str,
    *,
    deadline: float,
    force: bool,
    result: dict[str, Any],
) -> None:
    """Even out one day, counting into ``result`` as it goes.

    Raises on the first failure that is not one item's own.
    """
    items, linked = links.load_day(db_path, user_id, day)
    if not items:
        return
    garmin = _GarminDay(client, day, linked)

    # Removals first, so a record left by a deleted item is not adopted.
    for item in sorted(items, key=lambda i: not i.deleted):
        if time.monotonic() > deadline:
            raise PushBudgetError("time for one call is used up")
        try:
            if item.deleted:
                log_id = item.garmin_log_id or garmin.find_own_send(item)
                if log_id is not None:
                    garmin.remove(log_id)
                else:
                    links.record_not_applied(db_path, item.item_id)
                links.record_removed(db_path, item.item_id, _now())
                result["removed"] += 1
                continue
            log_id = garmin.find(item)
            if log_id is None:
                if item.attempts >= MAX_ATTEMPTS and not force:
                    result["reason"] = TooManyAttemptsError.__name__
                    continue
                log_id = _send(garmin, db_path, item)
            garmin.linked.add(log_id)
            links.record_sent(db_path, item.item_id, log_id, _now())
            result["sent"] += 1
        except Exception as exc:
            links.record_error(db_path, item.item_id, type(exc).__name__)
            if not _is_refused(exc):
                raise
            result["reason"] = type(exc).__name__


def _send(garmin: _GarminDay, db_path: str, item: links.PendingItem) -> str:
    """Write the item, with the attempt on record before the outcome is known."""
    links.record_attempt(db_path, item.item_id, _now())
    try:
        return garmin.add(item)
    except Exception as exc:
        if _is_not_applied(exc):
            links.record_not_applied(db_path, item.item_id)
        raise


def _compare_day(client: Any, db_path: str, user_id: str, day: str) -> dict[str, Any]:
    """Own total next to Garmin's.

    The calorie summary keeps the decimals that the food log's totals round.
    """
    with get_connection(db_path) as conn:
        own = day_total(conn, user_id, day)
    summary = client.get_calorie_summary(day, day)
    content: dict[str, Any] = next(
        (
            d.get("nutritionContent") or {}
            for d in summary.get("dailyNutritionContents") or []
            if d.get("mealDate") == day
        ),
        {},
    )
    garmin = {
        "kcal": int(content.get("calories") or 0),
        "protein_g": round(float(content.get("protein") or 0), 2),
        "fat_g": round(float(content.get("fat") or 0), 2),
        "carbs_g": round(float(content.get("carbs") or 0), 2),
    }
    own = {key: own[key] for key in garmin}
    return {
        "date": day,
        "own_total": own,
        "garmin_total": garmin,
        "match": own["kcal"] == garmin["kcal"]
        and all(
            abs(own[key] - garmin[key]) <= _MACRO_TOLERANCE_G
            for key in ("protein_g", "fat_g", "carbs_g")
        ),
    }


def push_food_log(
    db_path: str,
    *,
    day: str | None = None,
    compare: bool = False,
    user_id: str = "default",
) -> dict[str, Any]:
    """Send what is unsent, on ``day`` or on every day; never raises for Garmin.

    Returns ``{status, unsent, reason, sent, removed}`` plus ``days`` (own and
    Garmin totals) when ``compare`` is set. ``status`` is ``synced`` when
    nothing is left to send, ``pending`` when something is, ``off`` when
    sending is not switched on. ``reason`` is only ever an exception's type
    name.
    """
    if day is not None:
        date_cls.fromisoformat(day)
    result: dict[str, Any] = {
        "status": "off",
        "unsent": 0,
        "reason": None,
        "sent": 0,
        "removed": 0,
    }
    if compare:
        result["days"] = []
    if not push_enabled():
        result["unsent"] = links.pending_total(db_path, user_id)
        return result

    deadline = time.monotonic() + BUDGET_SECONDS
    try:
        with _single_push(db_path):
            dates = [day] if day else links.pending_dates(db_path, user_id)
            reauthed = False
            while dates:
                try:
                    client = get_garmin_client()
                    with _no_retries(client):
                        _sync_day(
                            client,
                            db_path,
                            user_id,
                            dates[0],
                            deadline=deadline,
                            force=day is not None,
                            result=result,
                        )
                        if compare:
                            result["days"].append(
                                _compare_day(client, db_path, user_id, dates[0])
                            )
                except Exception as exc:
                    if not is_auth_error(exc) or reauthed:
                        raise
                    # An expired login: sign in again once and redo the day,
                    # which picks up where it stopped.
                    reauthed = True
                    reset_client()
                    continue
                dates = dates[1:]
    except Exception as exc:  # noqa: BLE001 - the meal is saved; report and go on
        logger.warning("food log push stopped: %s", type(exc).__name__)
        result["reason"] = type(exc).__name__
    result["unsent"] = links.pending_total(db_path, user_id)
    result["status"] = "pending" if result["unsent"] else "synced"
    return result
