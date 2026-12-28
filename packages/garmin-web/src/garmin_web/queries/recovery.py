"""Read-only recovery / body-composition query wrappers (Issue #502).

Thin delegators over ``GarminDBReader`` (#499/#500/#501): the recovery-trend,
recovery-status and body-composition decomposition logic all live in the reader,
so the Web layer never re-implements RHR/HRV/body-composition computation.
"""

from datetime import date, timedelta
from typing import Any, cast

import duckdb
from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.utils.week import week_start

from garmin_web.queries.settings import get_week_start_day


def get_recovery_trend(
    conn: duckdb.DuckDBPyConnection, weeks: int = 8
) -> dict[str, Any]:
    """RHR / HRV recovery trend over the trailing ``weeks`` (delegates to #499)."""
    return cast(
        "dict[str, Any]",
        GarminDBReader.from_connection(conn).get_recovery_trend(weeks),
    )


def get_weight_goal(conn: duckdb.DuckDBPyConnection) -> dict[str, Any] | None:
    """The target weight set in Garmin, or None when there is none (#1908)."""
    return cast(
        "dict[str, Any] | None",
        GarminDBReader.from_connection(conn).get_weight_goal(),
    )


# What a morning is read by, as columns of ``daily_wellness``.
_DAILY_WELLNESS_FIELDS = (
    "resting_hr",
    "hrv_overnight_ms",
    "sleep_seconds",
    "sleep_score",
    "training_readiness",
    "body_battery_high",
)


def get_daily_wellness(
    conn: duckdb.DuckDBPyConnection, weeks: int = 8
) -> list[dict[str, Any]]:
    """Every day of the last ``weeks`` full weeks plus the week in progress.

    The window ends on the latest recorded day and starts on the athlete's own
    week-start day, so it lines up with the weekly distance. A day without a record is a row of
    nulls: the reader of a chart has to see the gap (#1895).
    """
    latest: date | None = conn.execute(
        "SELECT CAST(MAX(date) AS DATE) FROM daily_wellness"
    ).fetchall()[0][0]
    if latest is None:
        return []
    this_week = week_start(latest, get_week_start_day(conn))
    start = this_week - timedelta(days=7 * weeks)
    rows = conn.execute(
        f"SELECT CAST(date AS DATE), {', '.join(_DAILY_WELLNESS_FIELDS)} "
        "FROM daily_wellness WHERE date BETWEEN ? AND ?",
        [start, latest],
    ).fetchall()
    recorded = {row[0]: row[1:] for row in rows}
    blank = (None,) * len(_DAILY_WELLNESS_FIELDS)
    days = [start + timedelta(days=i) for i in range((latest - start).days + 1)]
    return [
        {
            "date": day.isoformat(),
            **dict(
                zip(_DAILY_WELLNESS_FIELDS, recorded.get(day, blank), strict=True)
            ),
        }
        for day in days
    ]


def get_recovery_status(
    conn: duckdb.DuckDBPyConnection, date: str | None = None
) -> dict[str, Any]:
    """Morning go/no-go recovery status for ``date`` (delegates to #500)."""
    return cast(
        "dict[str, Any]",
        GarminDBReader.from_connection(conn).get_recovery_status(date),
    )


def get_body_composition_trend(
    conn: duckdb.DuckDBPyConnection, weeks: int = 12
) -> dict[str, Any]:
    """Body-composition trend over the trailing ``weeks`` (delegates to #501)."""
    return cast(
        "dict[str, Any]",
        GarminDBReader.from_connection(conn).get_body_composition_trend(weeks),
    )


def get_energy_balance(
    conn: duckdb.DuckDBPyConnection,
    end_date: str | None = None,
    window_days: int = 7,
) -> dict[str, Any]:
    """Logged energy balance over the window ending ``end_date`` (delegates #1434).

    Day statuses, the usable-day mean, the ``weight_mode`` verdict and the weight
    calibration are all computed by the reader; ``end_date=None`` is the reader's
    default (yesterday, the last closed day).
    """
    return cast(
        "dict[str, Any]",
        GarminDBReader.from_connection(conn).get_energy_balance(
            end_date=end_date, window_days=window_days
        ),
    )


def get_weight_economy_coupling(
    conn: duckdb.DuckDBPyConnection, weeks: int = 52
) -> dict[str, Any]:
    """Weight-economy coupling over the trailing ``weeks`` (delegates to #554)."""
    return cast(
        "dict[str, Any]",
        GarminDBReader.from_connection(conn).get_weight_economy_coupling(weeks=weeks),
    )


def get_wellness_baseline_deviation(
    conn: duckdb.DuckDBPyConnection, date: str | None = None, window_days: int = 30
) -> dict[str, Any]:
    """Personal-baseline deviation for HRV / readiness / RHR (delegates to #555)."""
    return cast(
        "dict[str, Any]",
        GarminDBReader.from_connection(conn).get_wellness_baseline_deviation(
            date, window_days
        ),
    )


def get_recent_form_anomaly_flags(
    conn: duckdb.DuckDBPyConnection, weeks: int = 2, max_activities: int = 12
) -> dict[str, Any]:
    """Roll up recent runs whose form flagged material anomalies (delegates #809).

    The material-event aggregation and the personal-baseline flag rule live in
    ``GarminDBReader.get_recent_form_anomaly_flags`` -- the single source shared
    with the injury-risk signal -- so the Web layer never re-implements the
    detector scan. See the reader for the response schema and flag semantics.
    """
    return cast(
        "dict[str, Any]",
        GarminDBReader.from_connection(conn).get_recent_form_anomaly_flags(
            weeks, max_activities
        ),
    )
