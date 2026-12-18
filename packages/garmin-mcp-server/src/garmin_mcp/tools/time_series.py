"""Time-series domain tool definitions.

Optional fields (``statistics_only``, ``z_threshold``, ...) are modeled as
``... | None = None`` so the derived schema emits no JSON ``default`` key; the
handlers coalesce them to their runtime defaults.
"""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field

from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.tools.registry import ACTIVITY_ID_DESCRIPTION, ToolDef

_METRICS_DESCRIPTION = (
    "time_series_metrics column names, e.g. heart_rate, speed (m/s), cadence "
    "(spm, both feet), power, ground_contact_time, vertical_oscillation, "
    "vertical_ratio, stride_length, elevation, grade_adjusted_speed, "
    "air_temperature (device sensor); default: heart_rate, speed, cadence, "
    "power, vertical_oscillation, ground_contact_time, vertical_ratio. Unknown "
    "names return an error"
)

_FORM_DESCRIPTOR_METRICS = (
    "Garmin descriptor keys directGroundContactTime, directVerticalOscillation, "
    "directVerticalRatio (the default) or the short names GCT / VO / VR, "
    "case-insensitive. Unknown names return an error"
)

# ----------------------------------------------------------------------------
# Params models (drive validation, the CLI signature, and the derived MCP
# schema). Optional fields whose hand schema emitted no ``default`` key are
# modeled as ``... | None = None`` and coalesced to their runtime default in the
# handler, so behavior is unchanged while the schema stays byte-identical.
# ----------------------------------------------------------------------------

# Runtime defaults preserved from the previous Pydantic models.
_DEFAULT_STATISTICS_ONLY = False
_DEFAULT_DETECT_ANOMALIES = False
_DEFAULT_SPLIT_Z_THRESHOLD = 2.0


class SplitTimeSeriesDetailParams(BaseModel):
    """Arguments for ``get_split_time_series_detail``."""

    activity_id: int = Field(description=ACTIVITY_ID_DESCRIPTION)
    split_number: int = Field(
        description="Lap number (1-based), as split_number in get_splits_comprehensive"
    )
    metrics: list[str] | None = Field(default=None, description=_METRICS_DESCRIPTION)
    statistics_only: bool | None = Field(
        default=None,
        description=(
            "If true, return only statistics {mean, std, min, max} per metric, "
            "without time_series. Default: false"
        ),
    )
    detect_anomalies: bool | None = Field(
        default=None,
        description=(
            "If true, add anomalies[] for this lap (z versus the whole-activity "
            "mean/std). Default: false"
        ),
    )
    z_threshold: float | None = Field(
        default=None,
        description="Absolute z above which a sample is an anomaly. Default: 2.0",
    )


class TimeRangeDetailParams(BaseModel):
    """Arguments for ``get_time_range_detail``."""

    activity_id: int = Field(description=ACTIVITY_ID_DESCRIPTION)
    start_time_s: int = Field(
        description="Inclusive start, seconds elapsed since the activity start"
    )
    end_time_s: int = Field(
        description="Exclusive end, seconds elapsed since the activity start"
    )
    metrics: list[str] | None = Field(default=None, description=_METRICS_DESCRIPTION)
    statistics_only: bool | None = Field(
        default=None,
        description=(
            "If true, only return statistics (mean, std, min, max) without time "
            "series data. Default: false"
        ),
    )


# ----------------------------------------------------------------------------
# Handlers
# ----------------------------------------------------------------------------


def _get_split_time_series_detail(
    reader: GarminDBReader, p: SplitTimeSeriesDetailParams
) -> Any:
    from garmin_mcp.rag.queries.time_series_detail import TimeSeriesDetailExtractor

    extractor = TimeSeriesDetailExtractor()
    return extractor.get_split_time_series_detail(
        activity_id=p.activity_id,
        split_number=p.split_number,
        metrics=p.metrics,
        statistics_only=(
            p.statistics_only
            if p.statistics_only is not None
            else _DEFAULT_STATISTICS_ONLY
        ),
        detect_anomalies=(
            p.detect_anomalies
            if p.detect_anomalies is not None
            else _DEFAULT_DETECT_ANOMALIES
        ),
        z_threshold=(
            p.z_threshold if p.z_threshold is not None else _DEFAULT_SPLIT_Z_THRESHOLD
        ),
    )


def _get_time_range_detail(reader: GarminDBReader, p: TimeRangeDetailParams) -> Any:
    from garmin_mcp.rag.queries.time_series_detail import TimeSeriesDetailExtractor

    extractor = TimeSeriesDetailExtractor()
    return extractor.extract_metrics(
        activity_id=p.activity_id,
        start_time=p.start_time_s,
        end_time=p.end_time_s,
        metrics=p.metrics,
        statistics_only=(
            p.statistics_only
            if p.statistics_only is not None
            else _DEFAULT_STATISTICS_ONLY
        ),
    )


TIME_SERIES_TOOLS: list[ToolDef] = [
    ToolDef(
        name="get_split_time_series_detail",
        remote=True,
        description=(
            "Sample-level data for one lap (split_number as in "
            "get_splits_comprehensive; laps are auto 1 km or workout/manual laps) "
            "from time_series_metrics. Returns time_range, metrics, statistics "
            "{mean, std, min, max} and, unless statistics_only, time_series. With "
            "detect_anomalies, anomalies[] {timestamp_s, metric, value, z_score} "
            "lists samples in this lap whose absolute z against the "
            "whole-activity mean and std exceeds z_threshold, in either direction."
        ),
        params=SplitTimeSeriesDetailParams,
        handler=_get_split_time_series_detail,
        cli_group="time-series",
        cli_name="split-detail",
    ),
    ToolDef(
        name="get_time_range_detail",
        remote=True,
        description=(
            "Recorded samples of chosen metrics for one activity between "
            "start_time_s and end_time_s (elapsed seconds, end exclusive), from "
            "time_series_metrics. Returns time_range, metrics, statistics {mean, "
            "std, min, max} per metric and, unless statistics_only, time_series "
            "[{timestamp_s, metric: value}]. Long runs are recorded about every "
            "2 s, so rows are not per second. A metric with no data reads 0.0 in "
            "statistics."
        ),
        params=TimeRangeDetailParams,
        handler=_get_time_range_detail,
        cli_group="time-series",
        cli_name="time-range-detail",
    ),
]


TIME_SERIES_TOOLS_BY_NAME: dict[str, ToolDef] = {d.name: d for d in TIME_SERIES_TOOLS}
