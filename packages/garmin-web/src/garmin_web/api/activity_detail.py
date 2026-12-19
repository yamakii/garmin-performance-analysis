"""Activity detail API router (detail, time-series, track, sections)."""

from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request
from garmin_mcp.database.connection import get_connection

from garmin_web.queries.detail import get_activity_detail
from garmin_web.queries.run_report import get_run_report, get_similar_run
from garmin_web.queries.sections import get_sections, list_section_versions
from garmin_web.queries.split_anomalies import get_split_form_anomalies
from garmin_web.queries.time_series import get_time_series
from garmin_web.queries.track import get_track

router = APIRouter(prefix="/api")


@router.get("/activities/{activity_id}")
def get_detail(request: Request, activity_id: int) -> dict:
    """Return aggregated detail for one activity, or 404 if unknown."""
    db_path = getattr(request.app.state, "db_path", None)
    with get_connection(db_path) as conn:
        detail = get_activity_detail(conn, activity_id)
    if detail is None:
        raise HTTPException(status_code=404, detail="Activity not found")
    return detail


@router.get("/activities/{activity_id}/report")
def get_activity_report(request: Request, activity_id: int) -> dict:
    """Return the deterministic run report for one activity, or 404 if unknown.

    One payload carries the plan verdict, every metric against the athlete's
    own normal range, the run's turning points and the conditions it was run
    in, so the page never has to stitch several endpoints together (#1250).
    """
    db_path = getattr(request.app.state, "db_path", None)
    with get_connection(db_path) as conn:
        report = get_run_report(conn, activity_id)
    if report is None:
        raise HTTPException(status_code=404, detail="Activity not found")
    return report


@router.get("/activities/{activity_id}/similar-run")
def get_activity_similar_run(request: Request, activity_id: int) -> dict:
    """Return the latest earlier run of the same kind and a like distance.

    ``similar_run`` is null when no earlier run qualifies, an unknown activity
    included: nothing to compare with is a normal state of the page.
    """
    db_path = getattr(request.app.state, "db_path", None)
    with get_connection(db_path) as conn:
        return {"similar_run": get_similar_run(conn, activity_id)}


@router.get("/activities/{activity_id}/time-series")
def get_activity_time_series(
    request: Request,
    activity_id: int,
    metrics: Annotated[str, Query(min_length=1)],
    max_points: Annotated[int, Query(ge=2, le=5000)] = 500,
) -> dict:
    """Return downsampled time series for the requested metrics.

    `metrics` is a required comma-separated list of metric column names.
    Unknown metric names are rejected with 422.
    """
    metric_names = [name.strip() for name in metrics.split(",") if name.strip()]
    db_path = getattr(request.app.state, "db_path", None)
    try:
        with get_connection(db_path) as conn:
            return get_time_series(
                conn, activity_id, metric_names, max_points=max_points
            )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/activities/{activity_id}/track")
def get_activity_track(request: Request, activity_id: int) -> dict:
    """Return the GPS track for an activity.

    Activities without GPS data (e.g. indoor runs) return 200 with an
    empty points array.
    """
    db_path = getattr(request.app.state, "db_path", None)
    with get_connection(db_path) as conn:
        return {"points": get_track(conn, activity_id)}


@router.get("/activities/{activity_id}/sections/versions")
def get_activity_section_versions(request: Request, activity_id: int) -> list[dict]:
    """Return saved analysis runs for an activity (newest first).

    Each entry is one analysis run (``run_id``); a full-activity analysis of 5
    sections is a single version. Returns an empty list (status 200) when the
    activity has no section analyses. The more specific ``/versions`` path is
    declared before the bare ``/sections`` route so it is matched first.
    """
    db_path = getattr(request.app.state, "db_path", None)
    with get_connection(db_path) as conn:
        return list_section_versions(conn, activity_id)


@router.get("/activities/{activity_id}/sections")
def get_activity_sections(
    request: Request,
    activity_id: int,
    run_id: Annotated[int | None, Query()] = None,
) -> dict:
    """Return section analyses keyed by section_type.

    Returns the latest version of each section by default; ``run_id`` pins the
    view to that analysis run (each section's latest version at or before that
    run).
    """
    db_path = getattr(request.app.state, "db_path", None)
    with get_connection(db_path) as conn:
        return get_sections(conn, activity_id, run_id=run_id)


@router.get("/activities/{activity_id}/split-anomalies")
def get_activity_split_anomalies(request: Request, activity_id: int) -> dict:
    """Return per-split form-anomaly counts for an activity (empty when no raw details).

    Each listed split carries its anomaly / material / high-severity counts, the
    maximum z-score and the short metric names (``gct`` / ``vo`` / ``vr``) that
    moved; splits with no anomaly are omitted. An unknown activity, a missing
    raw ``activity_details.json`` and an activity without split rows all return
    200 with an empty list rather than an error.
    """
    db_path = getattr(request.app.state, "db_path", None)
    with get_connection(db_path) as conn:
        return get_split_form_anomalies(conn, activity_id)
