"""Durability (cardiac-decoupling) tool definitions.

Exposes long-run durability as three tools: ``get_activity_durability`` (one
activity's first-half vs second-half decoupling), ``get_durability_trend``
(the decoupling trend across long runs in a date window) and
``get_long_run_progression_gate`` (may the next long run be extended?). All
delegate to ``DurabilityReader``; the gate additionally runs the deterministic
verdict in ``garmin_mcp.analysis.progression_gate`` (#982) over four triggers --
the three in-run fades plus the next-morning recovery cost (#1221).

Both tools also surface second-half *form* decay (#368): per-activity
``gct_fade_pct`` / ``vo_fade_pct`` / ``vr_fade_pct`` (nullable; back-vs-front
half ground-contact time / vertical oscillation / vertical ratio), and a trend
``gct_fade_slope_per_day`` + ``form_direction`` regressed over long runs. Form
fields are independent and nullable: a missing form metric never blocks the
cardiac decoupling computation.
"""

from __future__ import annotations

import logging
from typing import Any

from pydantic import BaseModel, Field

from garmin_mcp.analysis.progression_gate import build_long_run_progression_gate
from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.tools.registry import ToolDef

logger = logging.getLogger(__name__)


class GetActivityDurabilityParams(BaseModel):
    """Arguments for ``get_activity_durability``."""

    activity_id: int = Field(
        description="Activity ID to compute first-half vs second-half decoupling for.",
    )


class GetDurabilityTrendParams(BaseModel):
    """Arguments for ``get_durability_trend``."""

    start_date: str = Field(
        description="Inclusive window start date (YYYY-MM-DD).",
    )
    end_date: str = Field(
        description="Inclusive window end date (YYYY-MM-DD).",
    )
    min_distance_km: float = Field(
        default=10.0,
        description=(
            "Minimum total_distance_km for an activity to qualify as a long run "
            "(default: 10.0). Shorter runs are excluded."
        ),
    )


class GetLongRunProgressionGateParams(BaseModel):
    """Arguments for ``get_long_run_progression_gate``."""

    activity_id: int = Field(
        description=(
            "Long-run activity ID to judge (compared against a comparable "
            "earlier practice long run)."
        ),
    )


def _get_activity_durability(
    reader: GarminDBReader, p: GetActivityDurabilityParams
) -> Any:
    return reader.get_activity_durability(p.activity_id)


def _get_long_run_progression_gate(
    reader: GarminDBReader, p: GetLongRunProgressionGateParams
) -> Any:
    return build_long_run_progression_gate(reader, p.activity_id)


def _get_durability_trend(reader: GarminDBReader, p: GetDurabilityTrendParams) -> Any:
    return reader.get_durability_trend(p.start_date, p.end_date, p.min_distance_km)


DURABILITY_TOOLS: list[ToolDef] = [
    ToolDef(
        name="get_activity_durability",
        remote=True,
        description=(
            "Get one activity's cardiac decoupling: the second-half vs first-half "
            "HR/speed efficiency ratio (split at the time-series timestamp "
            "midpoint). Returns activity_id, activity_date, distance_km, "
            "decoupling_pct ((back HR/speed)/(front HR/speed)-1; >5% suggests "
            "insufficient aerobic durability), pace_fade_pct (back/front pace "
            "ratio), and nullable second-half form fades gct_fade_pct / "
            "vo_fade_pct / vr_fade_pct (back-vs-front ground-contact time / "
            "vertical oscillation / vertical ratio; null on devices lacking the "
            "metric). Returns null when HR or speed data is missing."
        ),
        params=GetActivityDurabilityParams,
        handler=_get_activity_durability,
        cli_group="durability",
        cli_name="activity",
    ),
    ToolDef(
        name="get_durability_trend",
        remote=True,
        description=(
            "Get the longitudinal cardiac-decoupling trend across long runs in a "
            "date window. Only activities with total_distance_km >= "
            "min_distance_km (default 10) are included. Returns an activities "
            "array (per-activity durability, date ascending) and a trend block "
            "with decoupling_slope_per_day (regressed on elapsed days), "
            "data_points, direction (improving when decoupling falls / "
            "worsening / stable / insufficient_data), plus second-half form "
            "decay: gct_fade_slope_per_day (GCT fade regressed over runs with "
            "form data; null when <2 such runs) and form_direction (same "
            "classification applied to GCT fade)."
        ),
        params=GetDurabilityTrendParams,
        handler=_get_durability_trend,
        cli_group="durability",
        cli_name="trend",
    ),
    ToolDef(
        name="get_long_run_progression_gate",
        remote=True,
        description=(
            "Judge whether the next long run may be extended. Compares this "
            "long run's second-half decay against a comparable earlier "
            "practice long run (similar distance, within 8 weeks, similar "
            "temperature, races excluded) and returns verdict "
            "(green/yellow/red/insufficient_data), recommendation "
            "(extend/repeat/shorten), the triggers that fired (gct_fade_ms "
            ">= 10, cadence_fade_spm <= -5 (running samples only, so prescribed "
            "walk/fuel breaks never read as a cadence collapse), "
            "pace_fade_pct >= 8, each with the "
            "reference value and whether it is clearly worse, plus a fourth "
            "trigger 'recovery_cost' from get_long_run_recovery_cost -- what "
            "the run cost over the next two mornings vs the athlete's own "
            "14-day baseline; it fires with reference=null since no earlier "
            "run can exonerate it), reference_activity_id, a recovery_cost "
            "block (cost_flag, criteria_fired, insufficient_data, reason_ja; "
            "null when unavailable), decoupling_contaminated (current run at "
            ">= 30C, where decoupling is thermal drift) and a Japanese "
            "reason_ja, alongside the current and reference durability blocks. "
            "A morning cost that fires ALONE is yellow/repeat (the legs held, "
            "so hold the distance); together with any in-run trigger it is "
            "red/shorten. An unevaluated cost never changes the verdict."
        ),
        params=GetLongRunProgressionGateParams,
        handler=_get_long_run_progression_gate,
        cli_group="durability",
        cli_name="progression-gate",
    ),
]


DURABILITY_TOOLS_BY_NAME: dict[str, ToolDef] = {d.name: d for d in DURABILITY_TOOLS}
