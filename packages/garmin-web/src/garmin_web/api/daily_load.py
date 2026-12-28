"""Day-by-day training load API router (read-only, Issue #1897).

``/api/training-load`` gives one value per week; the home figure puts the load
on the same day axis as the morning readings. The ratio itself stays in
``GarminDBReader.get_acwr``.
"""

import datetime as _dt
from typing import Annotated, Any

from fastapi import APIRouter, Query, Request
from garmin_mcp.database.connection import get_connection

from garmin_web.queries.daily_load import get_daily_load

router = APIRouter(prefix="/api")


@router.get("/training-load/daily")
def get_daily_load_endpoint(
    request: Request,
    end_date: _dt.date | None = None,
    days: Annotated[int, Query(ge=1, le=60)] = 9,
) -> list[dict[str, Any]]:
    """Return the ACWR each of the last ``days`` days was left with."""
    with get_connection(getattr(request.app.state, "db_path", None)) as conn:
        return get_daily_load(conn, end_date or _dt.date.today(), days)
