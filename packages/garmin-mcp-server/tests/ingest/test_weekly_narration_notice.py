"""When the Web app says that last week's narration is missing (issue #1880)."""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

import duckdb
import pytest

from garmin_mcp.database.inserters.trend_analyses import insert_trend_analysis
from garmin_mcp.ingest.weekly_narration import narration_notice

# The week of 12/21 ends on Sunday 12/27; Wednesday is 12/30.
NOON = datetime(2026, 12, 30, 12, 0)
NOTICE = {"period_start": "2026-12-21", "period_end": "2026-12-27"}


def _narrate(db: Path, start: str) -> None:
    insert_trend_analysis(
        {
            "granularity": "week",
            "period_start": start,
            "period_end": start,
            "analysis_data": {"narrative": "既存の解説です。"},
        },
        db_path=str(db),
    )


def _sync(db: Path, started_at: str, wellness: dict[str, object]) -> None:
    conn = duckdb.connect(str(db))
    conn.execute(
        "INSERT INTO sync_runs (run_id, started_at, domains, results, status) "
        "VALUES (nextval('seq_sync_runs_id'), ?, 'running,wellness', ?, 'success')",
        [started_at, json.dumps({"running": {"n": 1}, "wellness": wellness})],
    )
    conn.close()


@pytest.mark.integration
def test_notice_from_wednesday_noon_until_made(initialized_db_path: Path) -> None:
    db = initialized_db_path
    _narrate(db, "2026-12-14")
    _sync(db, "2026-12-28 09:00:00", {"n": 1})

    assert narration_notice(str(db), datetime(2026, 12, 30, 11, 59)) is None
    assert narration_notice(str(db), NOON) == {**NOTICE, "reason": None}
    _narrate(db, "2026-12-21")
    assert narration_notice(str(db), NOON) is None


@pytest.mark.integration
def test_notice_says_the_data_never_came_in(initialized_db_path: Path) -> None:
    """A sync before the week ended, or one that failed, is not enough."""
    db = initialized_db_path
    _narrate(db, "2026-12-14")
    _sync(db, "2026-12-27 09:00:00", {"n": 1})
    _sync(db, "2026-12-29 09:00:00", {"error": "HTTPError"})

    assert narration_notice(str(db), NOON) == {**NOTICE, "reason": "sync"}


@pytest.mark.integration
def test_no_notice_where_narrations_are_not_used(initialized_db_path: Path) -> None:
    assert narration_notice(str(initialized_db_path), NOON) is None
