"""Catch-up ingest: fill running/weight/strength/hiking/wellness/energy gaps.

For each requested domain, resolve an independent ``[start, end]`` window and
delegate to that domain's existing ingest primitive:

- ``running``  -> :func:`ingest_running_activities`
- ``weight``   -> :func:`ingest_weight_range`, then :func:`ingest_weight_goal`
- ``strength`` -> :func:`ingest_strength_sessions`
- ``hiking``   -> :func:`ingest_hiking_sessions`
- ``wellness`` -> :func:`ingest_wellness_range`
- ``energy``   -> :func:`ingest_energy_range`

The window is resolved per domain because each table advances at its own pace:

- ``end``           = ``end_date`` or today.
- per-domain start  = ``start_date`` (explicit, shared) or the domain's latest
  stored date (issue #460 readers), or ``end - 30 days`` when that table is
  empty (``_EMPTY_DB_FLOOR_DAYS``). ``energy`` additionally reaches back at
  least ``SETTLE_DAYS`` so still-settling days are re-fetched.

A failure in one domain does not abort the others: the offending domain's entry
carries an ``error`` string while the remaining domains complete normally.

Once the ``running`` domain succeeds, the freshly ingested range is also handed
to :func:`~garmin_mcp.analysis.prescription_reconcile.reconcile_prescriptions`
(issue #980) so prescribed sessions are linked to the runs that happened; the
counts land under ``prescriptions_reconciled`` (``None`` when that step failed).
"""

from __future__ import annotations

import logging
from datetime import date, timedelta
from typing import Any

from garmin_mcp.database.connection import get_connection, get_db_path
from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.database.readers.trends_narration import TrendNarrationReader
from garmin_mcp.utils.week import get_week_start_day, week_bounds

logger = logging.getLogger(__name__)

DEFAULT_DOMAINS: tuple[str, ...] = (
    "running",
    "weight",
    "strength",
    "hiking",
    "wellness",
    "energy",
)
_EMPTY_DB_FLOOR_DAYS = 30

# How many completed weeks ``find_pending_trend_period`` scans by default
# (issue #1025): a week whose narration was missed on its Monday stays
# detectable for a few more weeks instead of being lost forever.
DEFAULT_TREND_LOOKBACK_WEEKS = 4

# Reader method used to find each domain's latest stored date (issue #460).
_LATEST_DATE_METHOD: dict[str, str] = {
    "running": "get_latest_activity_date",
    "weight": "get_latest_weight_date",
    "strength": "get_latest_strength_date",
    "hiking": "get_latest_hiking_date",
    "wellness": "get_latest_wellness_date",
    "energy": "get_latest_energy_date",
}


def find_pending_trend_period(
    db_path: str | None,
    today: date,
    granularity: str = "week",
    user_id: str = "default",
    lookback_weeks: int = DEFAULT_TREND_LOOKBACK_WEEKS,
) -> dict[str, Any] | None:
    """Return the OLDEST completed week within the lookback window lacking a narration.

    Computes completed weeks relative to ``today`` using the athlete's configured
    week-start day (``utils.week``; never a hardcoded ISO week), scans the
    ``lookback_weeks`` most-recently-completed weeks oldest-first and returns the
    first one with no ``trend_analyses`` row keyed by ``(granularity,
    period_start)``. Scanning a window (rather than only the week that just
    ended) means a missed week is still backfilled later (issue #1025).
    ``lookback_weeks=1`` reproduces the previous single-week behaviour.

    When ``today`` is the last day of its week, that week already counts as
    completed (issue #1473), so the Sunday weekly review narrates the week it
    just closed instead of leaving it for the next run. A run logged later that
    same day is then not in the narration. Returns ``None`` when every scanned week is narrated
    (idempotent — a repeat catch-up must not re-fire narration for a period
    already narrated).

    Only ``week`` granularity is detected here; monthly detection is a follow-up
    (the readers' monthly support is partial — see #790).

    Args:
        db_path: Optional DuckDB path (defaults to the configured database).
        today: The reference date (the catch-up run's resolved end date).
        granularity: Currently only ``"week"`` is supported.
        user_id: Athlete profile key.
        lookback_weeks: How many completed weeks to scan (oldest first). Values
            below 1 are clamped to 1.

    Returns:
        ``{"granularity", "period_start", "period_end"}`` for the oldest pending
        period in the window, or ``None`` when all of them are narrated.
    """
    resolved_path = str(get_db_path(db_path))
    with get_connection(resolved_path) as conn:
        start_day = get_week_start_day(conn, user_id)

    current_week_start, current_week_end = week_bounds(today, start_day)
    reader = TrendNarrationReader(resolved_path)

    # On the week's last day the week counts as completed, matching the
    # weekly-review smart default (issue #1473): the Sunday review would
    # otherwise always leave the week it just closed for the following run.
    newest_offset = 0 if today == current_week_end else 1
    lookback = max(1, lookback_weeks)

    # Oldest first, ending on the newest completed week.
    for offset in range(newest_offset + lookback - 1, newest_offset - 1, -1):
        period_start = current_week_start - timedelta(days=7 * offset)
        existing = reader.get_trend_analysis(granularity, str(period_start), user_id)
        if existing is None:
            return {
                "granularity": granularity,
                "period_start": str(period_start),
                "period_end": str(period_start + timedelta(days=6)),
            }

    return None


def _resolve_domain_window(
    domain: str,
    start_date: str | None,
    resolved_end: str,
    reader: GarminDBReader,
) -> tuple[str, str]:
    """Resolve the inclusive ``(start, end)`` window for a single domain.

    Args:
        domain: One of ``"running"``, ``"weight"``, ``"strength"``,
            ``"hiking"``, ``"wellness"``, ``"energy"``.
        start_date: Explicit shared start (``YYYY-MM-DD``), or ``None`` for
            catch-up resolution from the domain's latest stored date.
        resolved_end: The already-resolved window end (``YYYY-MM-DD``).
        reader: Reader used to query the domain's latest stored date.

    Returns:
        ``(start, end)`` as ``YYYY-MM-DD`` strings. When ``start_date`` is
        omitted: the domain's latest stored date, or ``end - 30 days`` when the
        domain's table is empty. For ``energy`` the start is additionally
        capped at ``end - SETTLE_DAYS``.
    """
    if start_date is not None:
        return start_date, resolved_end

    end = date.fromisoformat(resolved_end)
    latest_method = getattr(reader, _LATEST_DATE_METHOD[domain])
    latest = latest_method()

    if domain == "energy":
        # Energy days keep changing (partial coverage, late intake edits) until
        # they settle, and today's partial row is always the latest stored
        # date -- so "from the latest date" would stop re-fetching yesterday.
        # Always reach back at least SETTLE_DAYS.
        from garmin_mcp.ingest.energy_fetcher import SETTLE_DAYS

        base = (
            date.fromisoformat(latest)
            if latest is not None
            else end - timedelta(days=_EMPTY_DB_FLOOR_DAYS)
        )
        start = min(base, end - timedelta(days=SETTLE_DAYS))
        return start.isoformat(), resolved_end

    if latest is not None:
        return latest, resolved_end

    floor = end - timedelta(days=_EMPTY_DB_FLOOR_DAYS)
    return floor.isoformat(), resolved_end


def _run_running(window_start: str, window_end: str, db_path: str) -> dict[str, Any]:
    from garmin_mcp.ingest.running_ingest import ingest_running_activities

    return ingest_running_activities(window_start, window_end, db_path=db_path)


def _run_weight(window_start: str, window_end: str, db_path: str) -> dict[str, Any]:
    from garmin_mcp.ingest.weight_ingest import ingest_weight_range

    result = ingest_weight_range(window_start, window_end, db_path=db_path)
    return {**result, "goal": _read_weight_goal(window_end, db_path)}


def _read_weight_goal(day: str, db_path: str) -> dict[str, Any]:
    """Read the target weight beside the weigh-ins; a failure costs only itself."""
    from garmin_mcp.ingest.weight_goal_ingest import ingest_weight_goal

    try:
        return ingest_weight_goal(day, db_path=db_path)
    except Exception as exc:  # noqa: BLE001 - the weigh-ins are already stored
        # The type only, never the text: this dict reaches sync_runs (#1007).
        logger.exception("catch_up_ingest: reading the weight goal failed")
        return {"error": type(exc).__name__}


def _run_strength(window_start: str, window_end: str, db_path: str) -> dict[str, Any]:
    from garmin_mcp.ingest.strength_ingest import ingest_strength_sessions

    return ingest_strength_sessions(window_start, window_end, db_path=db_path)


def _run_hiking(window_start: str, window_end: str, db_path: str) -> dict[str, Any]:
    from garmin_mcp.ingest.hiking_ingest import ingest_hiking_sessions

    return ingest_hiking_sessions(window_start, window_end, db_path=db_path)


def _run_wellness(window_start: str, window_end: str, db_path: str) -> dict[str, Any]:
    from garmin_mcp.ingest.wellness_ingest import ingest_wellness_range

    return ingest_wellness_range(window_start, window_end, db_path=db_path)


def _run_energy(
    window_start: str, window_end: str, db_path: str | None
) -> dict[str, Any]:
    from garmin_mcp.ingest.energy_ingest import ingest_energy_range

    return ingest_energy_range(window_start, window_end, db_path=db_path)


_DOMAIN_RUNNERS = {
    "running": _run_running,
    "weight": _run_weight,
    "strength": _run_strength,
    "hiking": _run_hiking,
    "wellness": _run_wellness,
    "energy": _run_energy,
}


def catch_up_ingest(
    start_date: str | None = None,
    end_date: str | None = None,
    domains: list[str] | None = None,
    db_path: str | None = None,
) -> dict[str, Any]:
    """Differential catch-up ingest across all DEFAULT_DOMAINS.

    For each requested domain, resolve an independent window and delegate to its
    ingest primitive. The ``end`` is shared (``end_date`` or today); each
    domain's ``start`` is ``start_date`` when given, else that domain's latest
    stored date, else ``end - 30 days``.

    Args:
        start_date: Optional explicit shared window start (``YYYY-MM-DD``). When
            omitted, each domain resolves its own start from its latest date.
        end_date: Optional inclusive window end (``YYYY-MM-DD``). Defaults to
            today when omitted.
        domains: Optional subset of ``["running", "weight", "strength",
            "hiking", "wellness", "energy"]``. Defaults to all six. Domains not
            listed
            are skipped entirely.
        db_path: Optional DuckDB path (defaults to the configured database).

    Returns:
        Dict keyed by each requested domain (its ingest result, or
        ``{"error": "<ExceptionClassName>"}`` when that domain raised -- the
        exception text stays in the service log, see #1007), plus a ``"window"``
        key
        mapping each requested domain to its resolved ``{"start", "end"}``.
        When the ``running`` domain succeeded, ``prescriptions_reconciled``
        carries ``reconcile_prescriptions``' counts over the running window
        (``None`` when reconciliation itself failed).
    """
    resolved_path = str(get_db_path(db_path))
    resolved_end = end_date if end_date is not None else date.today().isoformat()
    requested = list(domains) if domains is not None else list(DEFAULT_DOMAINS)

    reader = GarminDBReader(db_path=resolved_path)

    results: dict[str, Any] = {}
    window: dict[str, dict[str, str]] = {}

    for domain in requested:
        if domain not in _DOMAIN_RUNNERS:
            results[domain] = {"error": f"unknown domain: {domain}"}
            continue

        window_start, window_end = _resolve_domain_window(
            domain, start_date, resolved_end, reader
        )
        window[domain] = {"start": window_start, "end": window_end}

        try:
            results[domain] = _DOMAIN_RUNNERS[domain](
                window_start, window_end, resolved_path
            )
        except Exception as exc:  # noqa: BLE001 - isolate per-domain failures
            # Record the exception TYPE, never its text. This dict travels out as
            # outcome["results"][domain] in scheduled_sync, which prints it to
            # stdout (the systemd journal) and persists it into
            # sync_runs.results — so a third-party message from the Garmin API or
            # login path would be copied verbatim into a log and a database
            # column. #1005 closed the same hole one level up and wrongly scoped
            # this one out; the traceback stays in the service log via
            # logger.exception above (#1007).
            logger.exception("catch_up_ingest: domain %s failed", domain)
            results[domain] = {"error": type(exc).__name__}

    results["window"] = window

    # Fresh runs are now in the DB, so the prescribed sessions covering the same
    # range can be linked to what actually happened (Issue #980): adherence is
    # bookkeeping, not an LLM judgement, and running it here means the weekly
    # review and the daily check-in always read reconciled statuses. Gated on
    # the running domain succeeding (nothing new to match otherwise) and
    # isolated like every other side effect: a failure nulls the key instead of
    # failing the ingest. A range with no open prescriptions is a cheap no-op.
    running_result = results.get("running")
    if isinstance(running_result, dict) and "error" not in running_result:
        try:
            from garmin_mcp.analysis.prescription_reconcile import (
                reconcile_prescriptions,
            )

            results["prescriptions_reconciled"] = reconcile_prescriptions(
                window["running"]["start"],
                window["running"]["end"],
                db_path=resolved_path,
            )
        except Exception:  # noqa: BLE001 - reconciliation must not fail ingest
            logger.exception("catch_up_ingest: prescription reconciliation failed")
            results["prescriptions_reconciled"] = None

    # On a fully-successful run (no requested domain reported an error), detect
    # whether any of the last few completed weeks still lacks a trend narration
    # (oldest first, issue #1025) and surface it as ``trend_pending`` so callers
    # (scheduled_sync's cron, the weekly-review skill) can fire trend-narration
    # for it. Detection is keyed on
    # ``date.fromisoformat(resolved_end)`` and is best-effort: any failure is
    # swallowed so it never fails the ingest.
    all_ok = not any(
        isinstance(value, dict) and "error" in value for value in results.values()
    )
    if all_ok:
        try:
            pending = find_pending_trend_period(
                resolved_path, date.fromisoformat(resolved_end)
            )
            if pending is not None:
                results["trend_pending"] = pending
        except Exception:  # noqa: BLE001 - detection is best-effort
            logger.exception("catch_up_ingest: trend-pending detection failed")

    return results
