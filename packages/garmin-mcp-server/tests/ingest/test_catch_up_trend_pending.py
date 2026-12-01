"""Tests for trend_pending detection inside catch_up_ingest (issue #810).

Detection was moved from ``scripts/scheduled_sync`` into ``catch_up_ingest`` so
that any caller (the scheduled-sync cron and the weekly-review skill, both of
which go through the ``catch_up_ingest`` MCP tool) receives ``trend_pending``
for the last completed week still lacking a narration. Every domain
runner is stubbed (no Garmin / no real ingest); detection runs
against a seeded DuckDB keyed on ``date.fromisoformat(resolved_end)``.
"""

from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

import pytest

from garmin_mcp.database.inserters.trend_analyses import insert_trend_analysis
from garmin_mcp.ingest import catch_up
from garmin_mcp.ingest.catch_up import catch_up_ingest
from tests.support.schema import init_schema

# 2026-06-24 is a Wednesday; with the default Monday week start the current week
# begins 2026-06-22, so the completed weeks scanned by the detector (newest
# first) begin 2026-06-15, 2026-06-08, 2026-06-01 and 2026-05-25. Detection walks
# them oldest-first (issue #1025), so an empty table surfaces 2026-05-25.
_BASE = "2026-06-24"
_COMPLETED_WEEK_STARTS = ("2026-05-25", "2026-06-01", "2026-06-08", "2026-06-15")
_EXPECTED_PENDING_START = _COMPLETED_WEEK_STARTS[0]


def _ok_runner(window_start: str, window_end: str, db_path: str) -> dict:
    return {"ingested": 0}


def _boom_runner(window_start: str, window_end: str, db_path: str) -> dict:
    raise RuntimeError("boom")


def _stub_runners(**overrides: Any) -> Any:
    """Stub every domain runner, so a newly added domain can never run for real.

    Listing the ingest primitives by hand let the ``energy`` domain slip through
    unmocked: it hit the Garmin client for 31 days with a 1 s throttle each,
    ~40 s per test.
    """
    runners = dict.fromkeys(catch_up.DEFAULT_DOMAINS, _ok_runner)
    runners.update(overrides)
    return patch.dict(catch_up._DOMAIN_RUNNERS, runners)


@pytest.mark.integration
def test_catch_up_appends_trend_pending_on_clean_run(temp_db_path: Path) -> None:
    """All domains succeed + empty trend_analyses -> trend_pending is attached."""
    init_schema(temp_db_path)

    with _stub_runners():
        result = catch_up_ingest(end_date=_BASE, db_path=str(temp_db_path))

    assert "trend_pending" in result
    pending = result["trend_pending"]
    assert pending["granularity"] == "week"
    assert pending["period_start"] == _EXPECTED_PENDING_START


@pytest.mark.integration
def test_catch_up_omits_trend_pending_on_domain_error(temp_db_path: Path) -> None:
    """A raising domain runner -> status is not clean, so no trend_pending."""
    init_schema(temp_db_path)

    with _stub_runners(running=_boom_runner):
        result = catch_up_ingest(end_date=_BASE, db_path=str(temp_db_path))

    assert "error" in result["running"]
    assert "trend_pending" not in result


@pytest.mark.integration
def test_catch_up_omits_trend_pending_when_narrated(temp_db_path: Path) -> None:
    """Narration rows for every scanned completed week -> no trend_pending."""
    init_schema(temp_db_path)
    for period_start in _COMPLETED_WEEK_STARTS:
        start = date.fromisoformat(period_start)
        insert_trend_analysis(
            {
                "granularity": "week",
                "period_start": period_start,
                "period_end": str(start + timedelta(days=6)),
                "analysis_data": {"narrative": "既存"},
            },
            db_path=str(temp_db_path),
        )

    with _stub_runners():
        result = catch_up_ingest(end_date=_BASE, db_path=str(temp_db_path))

    assert "trend_pending" not in result


@pytest.mark.unit
def test_detection_failure_does_not_fail_ingest() -> None:
    """A raising detector is swallowed: domain results return, no trend_pending."""

    with (
        _stub_runners(),
        patch.object(
            catch_up,
            "find_pending_trend_period",
            side_effect=RuntimeError("detector boom"),
        ),
    ):
        # start_date is explicit so no reader latest-date query touches disk;
        # the domain runners and detector are mocked -> a true no-I/O unit test.
        result = catch_up_ingest(
            start_date="2026-06-01",
            end_date=_BASE,
            db_path="/tmp/does-not-exist.duckdb",
        )

    for domain in catch_up.DEFAULT_DOMAINS:
        assert result[domain] == {"ingested": 0}
    assert "trend_pending" not in result


# --- lookback window detection (issue #1025) -------------------------------
#
# 2026-09-14 is a Monday, so with the default Monday week start the completed
# weeks (newest first) are 2026-09-07, 2026-08-31, 2026-08-24 and 2026-08-17.
_LOOKBACK_TODAY = date(2026, 9, 14)


def _find_pending(narrated: set[str], **kwargs: Any) -> Any:
    """Run the detector with the DB layer mocked (no I/O).

    ``narrated`` holds the ``period_start`` values that already have a
    ``trend_analyses`` row; every other week reads as missing.
    """
    reader = MagicMock()
    reader.get_trend_analysis.side_effect = lambda granularity, period_start, user_id: (
        {"narrative": "既存"} if period_start in narrated else None
    )

    with (
        patch.object(catch_up, "get_db_path", return_value="/tmp/no-such.duckdb"),
        patch.object(catch_up, "get_connection", MagicMock()),
        patch.object(catch_up, "get_week_start_day", return_value=0),
        patch.object(catch_up, "TrendNarrationReader", return_value=reader),
    ):
        return catch_up.find_pending_trend_period(None, _LOOKBACK_TODAY, **kwargs)


@pytest.mark.unit
def test_find_pending_returns_oldest_missing_within_lookback() -> None:
    """Only 2026-08-31 lacks a narration -> it is returned, not the newest week."""
    result = _find_pending({"2026-09-07", "2026-08-24", "2026-08-17"})

    assert result == {
        "granularity": "week",
        "period_start": "2026-08-31",
        "period_end": "2026-09-06",
    }


@pytest.mark.unit
def test_find_pending_returns_none_when_all_narrated() -> None:
    """Every week in the 4-week window has a row -> nothing pending."""
    result = _find_pending({"2026-09-07", "2026-08-31", "2026-08-24", "2026-08-17"})

    assert result is None


@pytest.mark.unit
def test_find_pending_lookback_one_matches_legacy() -> None:
    """lookback_weeks=1 only inspects the week that just ended (old behaviour)."""
    result = _find_pending({"2026-09-07"}, lookback_weeks=1)

    assert result is None


@pytest.mark.unit
def test_find_pending_default_lookback_is_four_weeks() -> None:
    """The default window reaches back 4 completed weeks (to 2026-08-17)."""
    result = _find_pending({"2026-09-07", "2026-08-31", "2026-08-24"})

    assert result is not None
    assert result["period_start"] == "2026-08-17"
    assert result["period_end"] == "2026-08-23"
