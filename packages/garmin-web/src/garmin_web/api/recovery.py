"""Recovery / body-composition API router (read-only, Issue #502).

Wraps ``GarminDBReader`` (#499/#500/#501) via ``queries.recovery``: all RHR/HRV
recovery and body-composition decomposition logic lives in the reader, so the
Web layer stays a thin pass-through.
"""

from typing import Any

from fastapi import APIRouter, Query, Request
from garmin_mcp.database.connection import get_connection

from garmin_web.queries import recovery as recovery_queries

router = APIRouter(prefix="/api")


def _db_path(request: Request) -> Any:
    return getattr(request.app.state, "db_path", None)


@router.get("/recovery-trend")
def get_recovery_trend_endpoint(request: Request, weeks: int = 8) -> dict[str, Any]:
    """RHR / HRV recovery trend over the trailing ``weeks`` weeks (#499).

    Read-only: delegates entirely to the reader. ``series`` is date-ascending;
    ``rhr`` / ``hrv`` summary fields are null-safe when data is missing.
    """
    with get_connection(_db_path(request)) as conn:
        return recovery_queries.get_recovery_trend(conn, weeks)


@router.get("/daily-wellness")
def get_daily_wellness_endpoint(
    request: Request, weeks: int = Query(default=8, ge=1, le=52)
) -> list[dict[str, Any]]:
    """Resting HR, HRV, sleep and readiness of every day of the last ``weeks``.

    Read-only and without a verdict (#1895). The window starts on the first day
    of a week and ends on the latest recorded day; a day nobody recorded carries
    nulls.
    """
    with get_connection(_db_path(request)) as conn:
        return recovery_queries.get_daily_wellness(conn, weeks)


@router.get("/recovery-status")
def get_recovery_status_endpoint(
    request: Request, date: str | None = None
) -> dict[str, Any]:
    """Morning go/no-go recovery status for ``date`` (#500).

    ``date`` defaults to the latest day in ``daily_wellness``. A device-off day
    returns ``recommendation="unknown"`` with a "go by feel" reason.

    Alongside ``sleep_score`` the payload carries ``sleep_seconds`` -- how long
    the night lasted, as opposed to how good it was -- so the home page can
    state the duration without a second request (#1153).
    """
    with get_connection(_db_path(request)) as conn:
        return recovery_queries.get_recovery_status(conn, date)


@router.get("/body-composition-trend")
def get_body_composition_trend_endpoint(
    request: Request, weeks: int = 12
) -> dict[str, Any]:
    """Body-composition trend over the trailing ``weeks`` weeks (#501).

    Read-only: ``series`` is date-ascending with fat/lean decomposition, and
    ``change`` carries the first-to-last weight delta breakdown.
    """
    with get_connection(_db_path(request)) as conn:
        return recovery_queries.get_body_composition_trend(conn, weeks)


@router.get("/weight-goal")
def get_weight_goal_endpoint(request: Request) -> dict[str, Any] | None:
    """The target weight the athlete set in Garmin; null when there is none (#1908)."""
    with get_connection(_db_path(request)) as conn:
        return recovery_queries.get_weight_goal(conn)


@router.get("/energy-balance")
def get_energy_balance_endpoint(
    request: Request, end_date: str | None = None, window_days: int = 7
) -> dict[str, Any]:
    """Logged energy balance (intake - expenditure) over a window (#1439).

    Read-only: delegates entirely to the reader (#1434). ``end_date`` defaults to
    yesterday. Every day carries its intake / expenditure status; only usable days
    are averaged, excluded days are listed in ``window.excluded`` with a reason,
    and ``target.verdict`` judges the mean against the block's ``weight_mode``.
    """
    with get_connection(_db_path(request)) as conn:
        return recovery_queries.get_energy_balance(conn, end_date, window_days)


@router.get("/form-anomaly-flags")
def get_form_anomaly_flags_endpoint(
    request: Request, weeks: int = 2, max_activities: int = 12
) -> dict[str, Any]:
    """ "今週の注意点": form-anomaly flags across the trailing ``weeks`` runs (#636).

    Rolls up the per-activity ``detect_form_anomalies_summary`` over recent runs.
    ``max_activities`` caps the scan; ``limited`` is True when more candidate
    runs existed than were scanned (``scanned``). Never 500s on missing raw data.
    """
    with get_connection(_db_path(request)) as conn:
        return recovery_queries.get_recent_form_anomaly_flags(
            conn, weeks, max_activities
        )


@router.get("/weight-economy-coupling")
def get_weight_economy_coupling_endpoint(
    request: Request, weeks: int = 52
) -> dict[str, Any]:
    """Weight <-> easy-run economy (EF) coupling over the trailing ``weeks`` (#554).

    Read-only: delegates entirely to the reader. ``series`` overlays each easy
    run's EF on its nearest body-weight measurement; ``model`` carries the
    longitudinal effect size + collinearity (association) caveat, or ``None``
    when too few runs matched. Never 500s on insufficient data.
    """
    with get_connection(_db_path(request)) as conn:
        return recovery_queries.get_weight_economy_coupling(conn, weeks)


@router.get("/wellness-baseline-deviation")
def get_wellness_baseline_deviation_endpoint(
    request: Request, date: str | None = None, window_days: int = 30
) -> dict[str, Any]:
    """Personal-baseline deviation for HRV / readiness / RHR on ``date`` (#555).

    Read-only: delegates entirely to the reader. Builds a rolling personal band
    (mean +/- SD over the trailing ``window_days``) for each metric and judges
    the target day against its own band as a z-score. ``date`` defaults to the
    latest day in ``daily_wellness``; bands with fewer than 7 samples are
    ``flag="insufficient"`` (null-safe, never 500s). ``overall_flag`` is True
    when any metric sits in an unfavorable deviation.
    """
    with get_connection(_db_path(request)) as conn:
        return recovery_queries.get_wellness_baseline_deviation(conn, date, window_days)
