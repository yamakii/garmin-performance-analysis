"""Food-log tools: the athlete's own record of what was eaten (issue #1810).

The food log is the source of truth for intake (Epic #1809). A chat estimates
kcal and PFC, the athlete says OK, and ``log_meal`` stores the items; the other
tools read, correct and remove them. Every write keeps history (soft delete,
replacement rows), so all four are served remotely.
"""

from __future__ import annotations

import logging
from typing import Any, Literal

from pydantic import BaseModel, Field

from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.tools.registry import ToolDef

logger = logging.getLogger(__name__)

_MEAL = Literal["breakfast", "lunch", "dinner", "snack"]
_BASIS = Literal["my_food", "label", "estimate"]


class FoodItem(BaseModel):
    """One food in a meal."""

    name: str = Field(description="Food name in the athlete's words, e.g. 'トースト'")
    amount_text: str | None = Field(
        default=None, description="Amount as said, e.g. '6枚切り1枚', '2個'"
    )
    kcal: int = Field(ge=0, le=5000, description="Energy in kcal (0-5000)")
    protein_g: float | None = Field(default=None, ge=0, description="Protein (g)")
    fat_g: float | None = Field(default=None, ge=0, description="Fat (g)")
    carbs_g: float | None = Field(default=None, ge=0, description="Carbohydrate (g)")
    basis: _BASIS = Field(
        description=(
            "Where the numbers come from: estimate (estimated in the chat), "
            "label (nutrition label), my_food (a registered food)"
        )
    )


class LogMealParams(BaseModel):
    """Arguments for ``log_meal``."""

    date: str = Field(description="Day eaten (YYYY-MM-DD); not in the future")
    meal: _MEAL = Field(description="breakfast / lunch / dinner / snack")
    items: list[FoodItem] = Field(min_length=1, description="Foods in the meal")
    eaten_at: str | None = Field(
        default=None, description="Optional local time eaten (YYYY-MM-DDTHH:MM)"
    )


class GetFoodLogParams(BaseModel):
    """Arguments for ``get_food_log``."""

    start_date: str = Field(description="First day (YYYY-MM-DD)")
    end_date: str | None = Field(
        default=None, description="Last day (YYYY-MM-DD); defaults to start_date"
    )


class UpdateFoodItemParams(BaseModel):
    """Arguments for ``update_food_item``."""

    item_id: int = Field(description="item_id of a live food-log item")
    name: str | None = Field(default=None, description="New food name")
    amount_text: str | None = Field(default=None, description="New amount text")
    kcal: int | None = Field(default=None, ge=0, le=5000, description="New kcal")
    protein_g: float | None = Field(default=None, ge=0, description="New protein (g)")
    fat_g: float | None = Field(default=None, ge=0, description="New fat (g)")
    carbs_g: float | None = Field(default=None, ge=0, description="New carbs (g)")
    meal: _MEAL | None = Field(default=None, description="Move to another meal")
    basis: _BASIS | None = Field(default=None, description="New basis")


class DeleteFoodItemParams(BaseModel):
    """Arguments for ``delete_food_item``."""

    item_id: int = Field(description="item_id of a live food-log item")


def _log_meal(reader: GarminDBReader, p: LogMealParams) -> Any:
    from garmin_mcp.database import food_log

    try:
        return food_log.log_meal(
            date=p.date,
            meal=p.meal,
            items=[i.model_dump() for i in p.items],
            eaten_at=p.eaten_at,
            db_path=str(reader.db_path),
        )
    except Exception as e:  # noqa: BLE001
        logger.error(f"log_meal failed: {e}")
        return {"error": str(e)}


def _get_food_log(reader: GarminDBReader, p: GetFoodLogParams) -> Any:
    from garmin_mcp.database import food_log

    try:
        return food_log.get_food_log(
            start_date=p.start_date, end_date=p.end_date, db_path=str(reader.db_path)
        )
    except Exception as e:  # noqa: BLE001
        logger.error(f"get_food_log failed: {e}")
        return {"error": str(e)}


def _update_food_item(reader: GarminDBReader, p: UpdateFoodItemParams) -> Any:
    from garmin_mcp.database import food_log

    changes = p.model_dump(exclude={"item_id"}, exclude_none=True)
    try:
        return food_log.update_food_item(
            item_id=p.item_id, changes=changes, db_path=str(reader.db_path)
        )
    except Exception as e:  # noqa: BLE001
        logger.error(f"update_food_item failed: {e}")
        return {"error": str(e)}


def _delete_food_item(reader: GarminDBReader, p: DeleteFoodItemParams) -> Any:
    from garmin_mcp.database import food_log

    try:
        return food_log.delete_food_item(item_id=p.item_id, db_path=str(reader.db_path))
    except Exception as e:  # noqa: BLE001
        logger.error(f"delete_food_item failed: {e}")
        return {"error": str(e)}


NUTRITION_TOOLS: list[ToolDef] = [
    ToolDef(
        name="log_meal",
        remote=True,
        description=(
            "Save one meal to the athlete's own food log (the source of truth "
            "for intake). Call only after the athlete has seen the estimate "
            "and said OK. items: one entry per food with kcal and optional "
            "PFC grams and basis (estimate / label / my_food). Returns "
            "{saved, date, meal, items:[{item_id, ...}], day_total:{date, "
            "kcal, protein_g, fat_g, carbs_g, item_count}}."
        ),
        params=LogMealParams,
        handler=_log_meal,
        cli_group="nutrition",
        cli_name="log-meal",
    ),
    ToolDef(
        name="get_food_log",
        remote=True,
        description=(
            "Read the athlete's own food log for a day or a date range: per "
            "day, the live items grouped by meal (breakfast / lunch / dinner "
            "/ snack) with item_id, and the day's total kcal and PFC. "
            "Deleted and replaced items are not shown."
        ),
        params=GetFoodLogParams,
        handler=_get_food_log,
        cli_group="nutrition",
        cli_name="food-log",
    ),
    ToolDef(
        name="update_food_item",
        remote=True,
        description=(
            "Correct one food-log item (amount, kcal, PFC, name, meal, "
            "basis). The old row is kept as deleted and a new row replaces "
            "it; fields not given carry over. Call only after the athlete "
            "said OK. Returns {saved, item, replaced_item_id, day_total}."
        ),
        params=UpdateFoodItemParams,
        handler=_update_food_item,
        cli_group="nutrition",
        cli_name="update-food-item",
    ),
    ToolDef(
        name="delete_food_item",
        remote=True,
        description=(
            "Remove one food-log item from the day's total. The row is only "
            "marked deleted (history is kept). Call only after the athlete "
            "said OK. Returns {deleted, item_id, day_total}."
        ),
        params=DeleteFoodItemParams,
        handler=_delete_food_item,
        cli_group="nutrition",
        cli_name="delete-food-item",
    ),
]
