"""Read-only trend queries aggregating across activities."""

import datetime as _dt
import json

import duckdb
from garmin_mcp.database.connection import db_path_from_connection
from garmin_mcp.database.readers.narration_page import page_records
from garmin_mcp.rag.queries.heat_adjustment import REF_TEMP_C, HeatAdjustmentModel

_VALID_GRANULARITIES = ("week", "month")

# Longitudinal trend narration columns (issue #789/#791). analysis_data is a
# JSON string decoded back into a dict; date/timestamp values are stringified.
_NARRATION_COLUMNS = (
    "analysis_id, user_id, granularity, period_start, period_end, "
    "analysis_data, created_at, agent_name, agent_version"
)

# Latest version of the most recent period for a granularity. Multiple versions
# may exist per period (append-only); newest period + newest version wins.
_SELECT_NARRATION_LATEST = f"""
    SELECT {_NARRATION_COLUMNS}
    FROM trend_analyses
    WHERE user_id = ? AND granularity = ?
    ORDER BY period_start DESC, created_at DESC
    LIMIT 1
"""

# All saved versions of a single period, newest first.
_SELECT_NARRATION_VERSIONS = f"""
    SELECT {_NARRATION_COLUMNS}
    FROM trend_analyses
    WHERE user_id = ? AND granularity = ? AND period_start = ?
    ORDER BY created_at DESC
"""


def _narration_row_to_dict(columns: list[str], row: tuple) -> dict:
    """Zip a row into a dict, JSON-decoding analysis_data and stringifying dates."""
    record: dict = {}
    for col, value in zip(columns, row, strict=True):
        if isinstance(value, _dt.date | _dt.datetime):
            record[col] = str(value)
        else:
            record[col] = value
    raw = record.get("analysis_data")
    record["analysis_data"] = json.loads(raw) if raw is not None else None
    return record


def get_trend_narration(
    conn: duckdb.DuckDBPyConnection,
    granularity: str = "week",
    user_id: str = "default",
) -> dict | None:
    """Get the latest-version narration for the most recent period.

    Args:
        conn: Open DuckDB connection (read-only is sufficient).
        granularity: Trend granularity (``"week"`` | ``"month"``).
        user_id: Profile owner identifier (defaults to ``"default"``).

    Returns:
        A narration dict with ``analysis_data`` JSON-decoded and date/timestamp
        values converted to ``str`` (the newest period, its latest version), or
        ``None`` when no narration exists (drives a 404 at the API boundary).
    """
    result = conn.execute(_SELECT_NARRATION_LATEST, [user_id, granularity])
    row = result.fetchone()
    if row is None:
        return None
    columns = [desc[0] for desc in result.description]
    return _narration_row_to_dict(columns, row)


def list_trend_narration_versions(
    conn: duckdb.DuckDBPyConnection,
    granularity: str,
    period_start: str,
    user_id: str = "default",
) -> list[dict]:
    """List all saved narration versions for a single period, newest first.

    Args:
        conn: Open DuckDB connection (read-only is sufficient).
        granularity: Trend granularity (``"week"`` | ``"month"``).
        period_start: Period start (``YYYY-MM-DD``), the saved record key.
        user_id: Profile owner identifier (defaults to ``"default"``).

    Returns:
        A list of narration dicts ordered by ``created_at`` descending (newest
        first). Each ``analysis_data`` is JSON-decoded and date/timestamp values
        are converted to ``str``. A version made of blocks (#1889) also carries
        ``page_records``, the records its blocks point at. Empty when no versions
        exist for the period.
    """
    result = conn.execute(
        _SELECT_NARRATION_VERSIONS, [user_id, granularity, period_start]
    )
    columns = [desc[0] for desc in result.description]
    versions = [_narration_row_to_dict(columns, row) for row in result.fetchall()]
    for version in versions:
        page = (version["analysis_data"] or {}).get("page")
        if page:
            version["page_records"] = page_records(conn, page, version["created_at"])
    return versions


def list_narrated_weeks(
    conn: duckdb.DuckDBPyConnection, user_id: str = "default"
) -> list[dict]:
    """The weeks that have a saved narration, newest first.

    Returns:
        List of dicts with keys period_start (str) and period_end (str), one per
        week however many versions it has.
    """
    result = conn.execute(
        """
        SELECT
            CAST(period_start AS VARCHAR) AS period_start,
            CAST(MAX(period_end) AS VARCHAR) AS period_end
        FROM trend_analyses
        WHERE user_id = ? AND granularity = 'week'
        GROUP BY trend_analyses.period_start
        ORDER BY trend_analyses.period_start DESC
    """,
        [user_id],
    )
    return _rows_to_dicts(result)


def get_mornings(
    conn: duckdb.DuckDBPyConnection, start_date: _dt.date, end_date: _dt.date
) -> list[dict]:
    """Resting HR and overnight HRV per morning, with the HRV band of that day.

    Returns:
        List of dicts sorted by date ascending, each with keys: date (str),
        resting_hr (int), hrv_overnight_ms (float), hrv_baseline_low (float),
        hrv_baseline_high (float). A value that was not recorded is None.
    """
    result = conn.execute(
        """
        SELECT
            CAST(date AS VARCHAR) AS date,
            resting_hr,
            hrv_overnight_ms,
            hrv_baseline_low,
            hrv_baseline_high
        FROM daily_wellness
        WHERE date BETWEEN ? AND ?
        ORDER BY daily_wellness.date
    """,
        [start_date, end_date],
    )
    return _rows_to_dicts(result)


# Calendar month bucket, e.g. "2025-10".
_MONTH_BUCKET = "strftime(activity_date, '%Y-%m')"

# Configurable calendar-week bucket: the date the activity's week starts on,
# e.g. "2025-10-06" (same representation as weekly_reviews.week_start_date).
# isodow() is 1=Mon .. 7=Sun; the ``?`` parameter is week_start_day (0=Mon ..
# 6=Sun, matching Python's date.weekday()). The modulo shifts each date back to
# its week-start date; the offset is cast to INTEGER because DATE - <int> days
# requires an INTEGER (a BIGINT modulo result has no DATE subtraction overload).
_WEEK_BUCKET = (
    "CAST(activity_date - "
    "CAST((isodow(activity_date) - 1 - ? + 7) % 7 AS INTEGER) AS VARCHAR)"
)


# Heart rate every easy run's pace is scaled to, in bpm.
_REFERENCE_HR = 140


def _rows_to_dicts(result: duckdb.DuckDBPyConnection) -> list[dict]:
    """Convert a DuckDB result to a list of dicts keyed by column name."""
    columns = [desc[0] for desc in result.description]
    return [dict(zip(columns, row, strict=True)) for row in result.fetchall()]


def get_volume_trend(
    conn: duckdb.DuckDBPyConnection,
    granularity: str = "week",
    week_start_day: int = 0,
) -> list[dict]:
    """Aggregate running volume per calendar week or calendar month.

    Args:
        conn: Open DuckDB connection (read-only is sufficient).
        granularity: "week" (calendar week keyed by its start date, e.g.
            "2025-10-06") or "month" (e.g. "2025-10").
        week_start_day: Day the week starts on (0=Mon .. 6=Sun, matching
            Python's ``date.weekday()``). Only affects "week" granularity.

    Returns:
        List of dicts sorted by bucket ascending, each with keys:
        bucket (str), distance_km (float), duration_seconds (int),
        run_count (int). For "week" the bucket is the week's start date as
        "YYYY-MM-DD"; for "month" it is "YYYY-MM".

    Raises:
        ValueError: If granularity is not "week" or "month".
    """
    if granularity not in _VALID_GRANULARITIES:
        raise ValueError(
            f"granularity must be one of {_VALID_GRANULARITIES}, got {granularity!r}"
        )
    if granularity == "week":
        bucket_expr = _WEEK_BUCKET
        params: list = [week_start_day]
    else:
        bucket_expr = _MONTH_BUCKET
        params = []
    result = conn.execute(
        f"""
        SELECT
            {bucket_expr} AS bucket,
            COALESCE(SUM(total_distance_km), 0.0) AS distance_km,
            CAST(COALESCE(SUM(total_time_seconds), 0) AS INTEGER)
                AS duration_seconds,
            COUNT(*) AS run_count
        FROM activities
        GROUP BY bucket
        ORDER BY bucket
    """,
        params,
    )
    return _rows_to_dicts(result)


def get_physiology_trend(conn: duckdb.DuckDBPyConnection) -> dict:
    """Time series of VO2max and lactate threshold measurements.

    Returns:
        Dict with keys:
        - "vo2max": list of {"date": str, "value": float}, date ascending.
        - "lactate_threshold": list of
          {"date": str, "heart_rate": int, "speed_mps": float},
          date ascending.
    """
    # NOTE: conn.execute() returns the connection itself, so each result
    # must be fully consumed before the next query is executed.
    vo2max = _rows_to_dicts(conn.execute("""
            SELECT
                CAST(date AS VARCHAR) AS date,
                COALESCE(precise_value, value) AS value
            FROM vo2_max
            WHERE date IS NOT NULL
            ORDER BY date
        """))
    lactate = _rows_to_dicts(conn.execute("""
            SELECT
                CAST(CAST(date_hr AS DATE) AS VARCHAR) AS date,
                heart_rate,
                speed_mps
            FROM lactate_threshold
            WHERE date_hr IS NOT NULL
            ORDER BY date_hr
        """))
    return {"vo2max": vo2max, "lactate_threshold": lactate}


def get_form_trend(conn: duckdb.DuckDBPyConnection) -> list[dict]:
    """Form evaluation scores joined with activity dates.

    Returns:
        List of dicts sorted by date ascending, each with keys:
        date (str), overall_score (float), gct_delta (float, %),
        vo_delta (float, cm), vr_delta (float, %), dynamics_source (str,
        "pod" | "wrist", or None). The two sensors read differently, so their
        deltas are not one series.
    """
    result = conn.execute("""
        SELECT
            CAST(a.activity_date AS VARCHAR) AS date,
            f.overall_score,
            f.gct_delta_pct AS gct_delta,
            f.vo_delta_cm AS vo_delta,
            f.vr_delta_pct AS vr_delta,
            a.dynamics_source
        FROM form_evaluations f
        JOIN activities a USING (activity_id)
        ORDER BY a.activity_date
    """)
    return _rows_to_dicts(result)


def get_heat_adjusted_trend(
    conn: duckdb.DuckDBPyConnection,
    start_date: str,
    end_date: str,
    ref_temp_c: float = REF_TEMP_C,
) -> dict:
    """Climate-neutral HR-at-pace trend with per-run heat_cost.

    Extracts the running activity IDs within ``[start_date, end_date]`` from
    the ``activities`` table, then delegates the regression fit and the
    per-run climate-neutral HR derivation to the single-source
    :class:`~garmin_mcp.rag.queries.heat_adjustment.HeatAdjustmentModel`
    (Issue #549). The model re-reads HR / pace / temperature for those
    activities via ``GarminDBReader`` against the same database file (resolved
    from ``conn`` so the web layer never hard-codes a path).

    Args:
        conn: Open read-only DuckDB connection to the garmin database.
        start_date: Inclusive lower date bound (YYYY-MM-DD).
        end_date: Inclusive upper date bound (YYYY-MM-DD).
        ref_temp_c: Hinge breakpoint in °C below which no heat penalty applies.

    Returns:
        The dict produced by ``HeatAdjustmentModel.compute_trend`` — the same
        shape (status / coefficients / neutral_hr_slope / points) used by the
        MCP tool. When fewer than the model's minimum number of complete rows
        fall in range, ``{"status": "insufficient_data", ...}`` is returned.
    """
    rows = conn.execute(
        """
        SELECT activity_id
        FROM activities
        WHERE activity_date BETWEEN ? AND ?
        ORDER BY activity_date
        """,
        [start_date, end_date],
    ).fetchall()
    activity_ids = [int(row[0]) for row in rows]

    # Resolve the database file backing this connection so the model's reader
    # opens the same file (a second read-only connection is safe). An empty
    # path (e.g. an in-memory connection) falls back to the config default.
    db_path = db_path_from_connection(conn)

    model = HeatAdjustmentModel(db_path=db_path, ref_temp_c=ref_temp_c)
    result: dict = model.compute_trend(activity_ids, start_date, end_date)
    return result


def get_easy_pace_trend(conn: duckdb.DuckDBPyConnection) -> list[dict]:
    """Pace of every easy run, scaled to a heart rate of 140 bpm.

    The efficiency factor (speed per heartbeat) in a unit a runner reads: speed
    is taken as proportional to heart rate, so the pace at 140 bpm is
    ``pace * heart_rate / 140``. Easy runs are the ``aerobic_base`` ones, the
    same selection as the weight-economy model.

    Returns:
        List of dicts sorted by date ascending, each with keys:
        date (str), pace_at_hr140 (float, seconds per km).
    """
    result = conn.execute(
        """
        SELECT
            CAST(a.activity_date AS VARCHAR) AS date,
            ROUND(a.avg_pace_seconds_per_km * a.avg_heart_rate / ?, 1)
                AS pace_at_hr140
        FROM activities a
        JOIN hr_efficiency h USING (activity_id)
        WHERE h.training_type = 'aerobic_base'
          AND a.avg_heart_rate > 0
          AND a.avg_pace_seconds_per_km > 0
        ORDER BY a.activity_date, a.activity_id
    """,
        [_REFERENCE_HR],
    )
    return _rows_to_dicts(result)


def get_intensity_trend(conn: duckdb.DuckDBPyConnection) -> list[dict]:
    """Running time per heart-rate zone, summed per calendar month.

    Seconds rather than the mean of the runs' percentages: a 30-minute interval
    session and a three-hour long run are not the same amount of training.

    Garmin's zones start at the bottom of Zone 1, so time below it (walking, an
    easy start) is in no zone. It is the easiest time there is, and leaving it
    out would make a walked long run look harder than it was: Zone 1 here is
    the run's whole time less Zones 2-5.

    Returns:
        List of dicts sorted by month ascending, each with keys:
        month (str, "YYYY-MM"), zone_seconds (list of 5 floats: Zone 1 and
        below, then Zones 2..5). Runs without zone data are left out.
    """
    rows = conn.execute("""
        WITH run_zones AS (
            SELECT
                activity_id,
                SUM(time_in_zone_seconds) AS zoned,
                SUM(time_in_zone_seconds) FILTER (zone_number = 2) AS z2,
                SUM(time_in_zone_seconds) FILTER (zone_number = 3) AS z3,
                SUM(time_in_zone_seconds) FILTER (zone_number = 4) AS z4,
                SUM(time_in_zone_seconds) FILTER (zone_number = 5) AS z5
            FROM heart_rate_zones
            GROUP BY activity_id
            HAVING zoned > 0
        )
        SELECT
            STRFTIME(a.activity_date, '%Y-%m') AS month,
            SUM(GREATEST(COALESCE(a.total_time_seconds, 0), r.zoned)),
            COALESCE(SUM(r.z2), 0),
            COALESCE(SUM(r.z3), 0),
            COALESCE(SUM(r.z4), 0),
            COALESCE(SUM(r.z5), 0)
        FROM run_zones r
        JOIN activities a USING (activity_id)
        GROUP BY month
        ORDER BY month
    """).fetchall()
    return [
        {
            "month": month,
            "zone_seconds": [
                round(float(seconds), 1) for seconds in (total - sum(upper), *upper)
            ],
        }
        for month, total, *upper in rows
    ]
