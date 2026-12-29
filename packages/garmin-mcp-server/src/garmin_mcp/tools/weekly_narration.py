"""Weekly narration tool definitions (#1880).

A Claude Duet schedule writes the weekly narration with these two tools through
the remote server, with nobody watching. So the server decides which week is due,
adds the computed values that sit beside the prose, and refuses what must not be
stored; the skill only writes.
"""

from __future__ import annotations

import logging
from datetime import date, timedelta
from typing import Any

from pydantic import BaseModel, Field

from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.database.readers.narration_page import (
    NarrationPage,
    page_materials,
    page_problems,
    parse_page,
)
from garmin_mcp.tools.registry import ToolDef

logger = logging.getLogger(__name__)

_MAX_RECOMMENDATIONS = 2
_AGENT_NAME = "weekly-narration"
# The curve holds one point per run day over the whole history, which is most of
# the bundle's size; the narration only places the week on its recent part.
_CURVE_DAYS = 90
_CURVE_SERIES = ("objective_curve", "garmin_vo2max")

_TEXT_FIELDS = ("narrative", "key_learnings", "recommendations")
_PAGE_SHAPE = (
    "The narration as blocks: {headline, lead, blocks: [...]}, shown in the order "
    "given. Each block is one of {type: 'mornings', comment} (resting HR and "
    "overnight HRV of the seven mornings), {type: 'run_compare', activity_id, "
    "other_activity_id, comment} (a run of this week beside another run), {type: "
    "'quote', context_id, text} (text copied unchanged from athlete_words), {type: "
    "'week_distance', comment} (this week and the eight before it), {type: "
    "'next_session', date, comment} (a planned day after this week), {type: "
    "'text', title, text} (anything else). The site draws the figures, tables and "
    "run dates from the records, so send no numbers for them"
)


class GetWeeklyNarrationInputsParams(BaseModel):
    """Arguments for ``get_weekly_narration_inputs`` (none)."""


class SaveWeeklyNarrationParams(BaseModel):
    """Arguments for ``save_weekly_narration``."""

    period_start: str = Field(
        description="period.period_start from get_weekly_narration_inputs (YYYY-MM-DD)"
    )
    page: dict[str, Any] | None = Field(default=None, description=_PAGE_SHAPE)
    narrative: str | None = Field(
        default=None,
        description=(
            "The narration as text only, in Japanese. Send this with "
            "key_learnings and recommendations, or send page"
        ),
    )
    key_learnings: list[str] | None = Field(
        default=None, description="With narrative: what the week showed, one per item"
    )
    recommendations: list[str] | None = Field(
        default=None, description="With narrative: next actions, at most 2"
    )


def _today() -> date:
    return date.today()


def _week_context(
    reader: GarminDBReader, period_start: str, period_end: str
) -> dict[str, Any]:
    from garmin_mcp.scripts.prefetch_trend_context import prefetch_trend_context

    context = prefetch_trend_context(
        period_start, period_end, db_path=str(reader.db_path)
    )
    if "error" in context:
        raise ValueError(context["error"])
    return context


def _trim_curve(context: dict[str, Any]) -> None:
    curve = context.get("fitness_curve")
    if not curve:
        return
    since = str(
        date.fromisoformat(context["period_end"]) - timedelta(days=_CURVE_DAYS - 1)
    )
    for series in _CURVE_SERIES:
        curve[series] = [p for p in curve.get(series) or [] if p["date"] >= since]


def _get_weekly_narration_inputs(
    reader: GarminDBReader, p: GetWeeklyNarrationInputsParams
) -> Any:
    from garmin_mcp.ingest.catch_up import find_pending_trend_period

    # The finder counts a week as finished on its last day, when that day's run
    # may still be to come; asking as of yesterday waits for the day to end.
    due = find_pending_trend_period(
        str(reader.db_path), _today() - timedelta(days=1), "week"
    )
    if due is None:
        return {"period": None}
    period = {key: str(due[key]) for key in ("period_start", "period_end")}
    context = _week_context(reader, **period)
    _trim_curve(context)
    return {
        "period": period,
        "context": context,
        "page_materials": page_materials(
            str(reader.db_path),
            date.fromisoformat(period["period_start"]),
            date.fromisoformat(period["period_end"]),
        ),
    }


def _text_problems(p: SaveWeeklyNarrationParams) -> list[str]:
    if p.narrative is None or p.key_learnings is None or p.recommendations is None:
        return [
            "send page, or narrative with key_learnings and recommendations; "
            "one of the two is needed"
        ]
    problems = []
    if not p.narrative.strip():
        problems.append("narrative is empty")
    if len(p.recommendations) > _MAX_RECOMMENDATIONS:
        problems.append(
            f"recommendations has {len(p.recommendations)} items; "
            f"keep at most {_MAX_RECOMMENDATIONS}"
        )
    return problems


def _problems(
    reader: GarminDBReader, p: SaveWeeklyNarrationParams, page: NarrationPage | None
) -> list[str]:
    from garmin_mcp.database.connection import get_connection
    from garmin_mcp.utils.week import get_week_start_day, week_bounds

    problems = [] if page else _text_problems(p)
    try:
        given = date.fromisoformat(p.period_start)
    except ValueError:
        return [*problems, f"period_start {p.period_start!r} is not YYYY-MM-DD"]
    with get_connection(str(reader.db_path)) as conn:
        start, end = week_bounds(given, get_week_start_day(conn))
    if given != start:
        problems.append(
            f"period_start {given} is not a week start; that week is {start}"
        )
    elif end >= _today():
        problems.append(f"the week of {start} is not over; it ends on {end}")
    elif page:
        problems += page_problems(str(reader.db_path), page, start, end)
    return problems


def _prose(reader: GarminDBReader, p: SaveWeeklyNarrationParams) -> dict[str, Any]:
    """What the coach wrote, as it is stored; raises naming all there is to change."""
    text = {
        key: value for key in _TEXT_FIELDS if (value := getattr(p, key)) is not None
    }
    page = None
    if p.page is not None:
        if text:
            raise ValueError(
                f"send either page or narrative, not both: got page and {', '.join(text)}"
            )
        page, problems = parse_page(p.page)
        if problems:
            raise ValueError("; ".join(problems))
    problems = _problems(reader, p, page)
    if problems:
        raise ValueError("; ".join(problems))
    return {"page": page.model_dump(mode="json")} if page else text


def _save_weekly_narration(reader: GarminDBReader, p: SaveWeeklyNarrationParams) -> Any:
    from garmin_mcp.database.inserters.trend_analyses import insert_trend_analysis

    try:
        prose = _prose(reader, p)
        period_end = str(date.fromisoformat(p.period_start) + timedelta(days=6))
        context = _week_context(reader, p.period_start, period_end)
        insert_trend_analysis(
            {
                "granularity": "week",
                "period_start": p.period_start,
                "period_end": period_end,
                "analysis_data": {
                    **prose,
                    "headline_metrics": context["headline_metrics"],
                    "fusion_flags": context["fusion_flags"],
                },
                "agent_name": _AGENT_NAME,
            },
            db_path=str(reader.db_path),
        )
    except Exception as e:  # noqa: BLE001
        logger.error(f"Save weekly narration failed: {e}")
        return {"saved": False, "error": str(e)}
    return {"saved": True, "period_start": p.period_start, "period_end": period_end}


WEEKLY_NARRATION_TOOLS: list[ToolDef] = [
    ToolDef(
        name="get_weekly_narration_inputs",
        remote=True,
        description=(
            "Get the oldest finished week of the last 4 that has no weekly "
            "narration, with everything needed to write it. Returns {period: "
            "{period_start, period_end}, context, page_materials}, or {period: null} "
            "when none is missing. A week counts as finished from the day after its last day. "
            "context holds load_trend, metric_trends (median vs the previous "
            "week), fitness_curve (last 90 days), recovery_trend, "
            "durability_trend, acwr, heat_adjusted_trend, athlete_stated (what "
            "the athlete said about the runs, and symptoms), inferred_not_said "
            "(guesses about the runs that the athlete did not say), headline_metrics and "
            "fusion_flags, all computed. page_materials holds what the blocks of a "
            "page can point at: runs of the week and earlier_runs of about the same "
            "distance (date, distance, pace, heart rate, temperature, wind, the "
            "distance already run that week, load carried, lap paces), athlete_words with their "
            "context_id, and next_week's planned sessions. Call again after save_weekly_narration "
            "for the next missing week. Run catch_up_ingest first."
        ),
        params=GetWeeklyNarrationInputsParams,
        handler=_get_weekly_narration_inputs,
        cli_group="analysis",
        cli_name="weekly-narration-inputs",
    ),
    ToolDef(
        name="save_weekly_narration",
        remote=True,
        description=(
            "Save the weekly narration the Web app shows, either as a page of blocks "
            "or as text (narrative, key_learnings, recommendations). Send only the "
            "prose and what it points at; "
            "headline_metrics and fusion_flags are computed and stored beside it. "
            "Saving a week again adds a new version. Returns {saved: true, "
            "period_start, period_end}, or {saved: false, error} naming what to "
            "change: both forms or neither, an empty text, more than 2 "
            "recommendations, a block naming a run, a day or words the records do "
            "not hold, internal words or emoji in the prose, a period_start that is not a week "
            "start, or a week that is not over."
        ),
        params=SaveWeeklyNarrationParams,
        handler=_save_weekly_narration,
        cli_group="analysis",
        cli_name="save-weekly-narration",
    ),
]
