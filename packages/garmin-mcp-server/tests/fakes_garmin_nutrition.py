"""An in-memory Garmin nutrition log with the shape of the real responses.

The key layout follows what the live API returned on 2026-12-22 (issue #1825);
every id, goal and food here is made up. Notable details kept on purpose:

- a meal or a day with nothing logged has no nutrition key at all (not null),
- the food log's own totals round PFC to whole grams; the calorie summary keeps
  the decimals,
- the snack meal has no ``startTime`` / ``endTime``,
- the answer to a delete is empty.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from garminconnect import GarminConnectConnectionError

MEAL_IDS = {"BREAKFAST": 9001, "LUNCH": 9002, "DINNER": 9003, "SNACKS": 9004}
_TIMES = {
    "BREAKFAST": ("07:00:00", "08:59:00"),
    "LUNCH": ("12:00:00", "13:59:00"),
    "DINNER": ("18:00:00", "20:59:00"),
}
_NUTRIENTS = ("calories", "protein", "fat", "carbs")


class FakeGarminNutrition:
    """Quick adds per day. ``fail_next`` queues how the next writes go wrong.

    ``"down"``: the write is lost. ``"lost"``: the write is applied but its
    answer never arrives. ``offline`` makes every call fail.
    """

    def __init__(self) -> None:
        self.days: dict[str, list[dict[str, Any]]] = {}
        self.calls: list[str] = []
        self.fail_next: list[str] = []
        self.offline = False
        self._next_id = 1

    # -- test helpers -------------------------------------------------------

    def foods(self, day: str) -> list[tuple[str, int, int]]:
        """(name, mealId, kcal) of the day's records, sorted."""
        return sorted(
            (f["name"], f["mealId"], f["calories"]) for f in self.days.get(day, [])
        )

    def log_ids(self, day: str) -> dict[str, str]:
        return {f["name"]: f["logId"] for f in self.days.get(day, [])}

    def total(self, day: str) -> dict[str, float]:
        foods = self.days.get(day, [])
        return {k: round(sum(f[k] or 0 for f in foods), 2) for k in _NUTRIENTS}

    def _enter(self, name: str) -> None:
        self.calls.append(name)
        if self.offline:
            raise GarminConnectConnectionError("Garmin is unreachable")

    def _write_fault(self) -> str | None:
        fault = self.fail_next.pop(0) if self.fail_next else None
        if fault == "down":
            raise GarminConnectConnectionError("503")
        return fault

    # -- the garminconnect methods ------------------------------------------

    def quick_add_food(
        self,
        cdate: str,
        meal_id: int | str,
        calories: int,
        name: str | None = None,
        carbs: float | None = None,
        protein: float | None = None,
        fat: float | None = None,
        meal_time: str | None = None,
    ) -> dict[str, Any]:
        self._enter("quick_add_food")
        if calories == 0 and not any((carbs, protein, fat)):
            raise ValueError("a quick add needs calories or at least one macro")
        if name is not None and len(name) > 100:
            raise ValueError("name must be a string of at most 100 characters")
        fault = self._write_fault()
        record = {
            "logId": f"{self._next_id:032x}",
            "logTimestamp": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
            "name": name,
            "mealId": int(meal_id),
            "mealTime": meal_time,
            "calories": calories,
            "protein": protein,
            "fat": fat,
            "carbs": carbs,
        }
        self._next_id += 1
        # Newest first: the real order is not the order of writing.
        self.days.setdefault(cdate, []).insert(0, record)
        if fault == "lost":
            raise GarminConnectConnectionError("read timed out")
        return self._food_log(cdate)

    def delete_food_logs(self, cdate: str, log_ids: str | list[str]) -> None:
        self._enter("delete_food_logs")
        ids = [log_ids] if isinstance(log_ids, str) else list(log_ids)
        present = {f["logId"] for f in self.days.get(cdate, [])}
        if missing := [i for i in ids if i not in present]:
            raise ValueError(f"no logged food with id(s) {missing} on {cdate}")
        fault = self._write_fault()
        self.days[cdate] = [f for f in self.days[cdate] if f["logId"] not in ids]
        if fault == "lost":
            raise GarminConnectConnectionError("read timed out")

    def get_nutrition_daily_food_log(self, cdate: str, **_: Any) -> dict[str, Any]:
        self._enter("get_nutrition_daily_food_log")
        return self._food_log(cdate)

    def get_calorie_summary(
        self, start: str, end: str, current_date: str | None = None
    ) -> dict[str, Any]:
        self._enter("get_calorie_summary")
        assert start == end, "the fake answers one day at a time"
        day: dict[str, Any] = {
            "mealDate": start,
            "nutritionGoals": {"calories": 2100, "adjustedCalories": 2100},
        }
        if self.days.get(start):
            day["nutritionContent"] = {**self.total(start), "otherCalories": 0}
        return {
            "startDate": start,
            "endDate": end,
            "caloriesBurned": None,
            "mealNutritionContents": [
                {"meal": {"mealId": i, "mealName": n}, "nutritionContent": {}}
                for n, i in MEAL_IDS.items()
            ],
            "dailyNutritionContents": [day],
            "averageNutritionContents": {},
        }

    def _food_log(self, cdate: str) -> dict[str, Any]:
        foods = self.days.get(cdate, [])
        details = []
        for order, (name, meal_id) in enumerate(MEAL_IDS.items()):
            meal: dict[str, Any] = {
                "mealId": meal_id,
                "mealName": name,
                "defaultMealName": name,
                "displayOrder": order,
                "enabled": True,
            }
            if name in _TIMES:
                meal["startTime"], meal["endTime"] = _TIMES[name]
            mine = [f for f in foods if f["mealId"] == meal_id]
            detail: dict[str, Any] = {
                "meal": meal,
                "loggedFoods": [self._logged_food(f) for f in mine],
            }
            if mine:
                detail["mealNutritionContent"] = _rounded(mine)
            details.append(detail)
        log: dict[str, Any] = {
            "mealDate": cdate,
            "dailyNutritionGoals": {"calories": 2100, "adjustedCalories": 2100},
            "mealDetails": details,
            "loggedFoodsWithServingSizes": [],
        }
        if foods:
            log["dailyNutritionContent"] = _rounded(foods)
        return log

    @staticmethod
    def _logged_food(food: dict[str, Any]) -> dict[str, Any]:
        content = {k: food[k] for k in _NUTRIENTS if food[k] is not None}
        return {
            "logId": food["logId"],
            "logTimestamp": food["logTimestamp"],
            "logSource": "GCW",
            "logCategory": "QUICK_ADD",
            "foodMetaData": {"foodName": food["name"], "customFoodType": "FOOD"},
            "nutritionContent": {**content, "unitHasServing": False},
            "mealId": food["mealId"],
            "mealTime": food["mealTime"],
            "type": "FOOD",
        }


def _rounded(foods: list[dict[str, Any]]) -> dict[str, float]:
    return {k: round(sum(f[k] or 0 for f in foods)) for k in _NUTRIENTS}
