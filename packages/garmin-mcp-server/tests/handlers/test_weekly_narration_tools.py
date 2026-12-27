"""The two tools a Claude Duet schedule writes the weekly narration with (#1880).

``get_weekly_narration_inputs`` decides which week is due and hands over its
material; ``save_weekly_narration`` takes only the prose. Nobody watches the run,
so what must not go wrong is decided here and not left to the skill's text.
"""

from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path
from typing import Any

import pytest

from garmin_mcp.database.connection import get_connection
from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.database.inserters.trend_analyses import insert_trend_analysis
from garmin_mcp.database.readers.trends_narration import TrendNarrationReader
from garmin_mcp.tools import weekly_narration as tools
from garmin_mcp.worker import handle

SUNDAY = date(2026, 12, 27)
MONDAY = date(2026, 12, 28)
PROSE = {
    "narrative": "よく走れた週でした。",
    "key_learnings": ["ロングの後半も落ちませんでした。"],
    "recommendations": ["次の週も同じ流れで進めます。"],
}


def _call(db: Path, tool: str, args: dict[str, Any] | None = None) -> dict[str, Any]:
    reader = GarminDBReader(db_path=str(db))
    resp: dict[str, Any] = handle(
        {"op": "call", "tool": tool, "args": args or {}}, reader
    )
    return resp


def _narrate(db: Path, *starts: str) -> None:
    for start in starts:
        insert_trend_analysis(
            {
                "granularity": "week",
                "period_start": start,
                "period_end": str(date.fromisoformat(start) + timedelta(days=6)),
                "analysis_data": {"narrative": "既存の解説です。"},
            },
            db_path=str(db),
        )


def _count(db: Path) -> int:
    with get_connection(str(db)) as conn:
        row = conn.execute("SELECT count(*) FROM trend_analyses").fetchone()
    assert row is not None
    return int(row[0])


@pytest.fixture
def on(monkeypatch: pytest.MonkeyPatch) -> Any:
    """Set the day the tools take as today."""

    def set_today(day: date) -> None:
        monkeypatch.setattr(tools, "_today", lambda: day)

    return set_today


@pytest.mark.integration
def test_inputs_leave_the_running_week_out_on_its_last_day(
    initialized_db_path: Path, on: Any
) -> None:
    """On Sunday the week still has Sunday's run to come; on Monday it is due."""
    db = initialized_db_path
    _narrate(db, "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14")

    on(SUNDAY)
    assert _call(db, "get_weekly_narration_inputs")["data"] == {"period": None}

    on(MONDAY)
    due = _call(db, "get_weekly_narration_inputs")["data"]
    assert due["period"] == {"period_start": "2026-12-21", "period_end": "2026-12-27"}
    assert due["context"]["period_start"] == "2026-12-21"
    assert "headline_metrics" in due["context"]


@pytest.mark.integration
def test_missed_weeks_are_made_in_one_go(initialized_db_path: Path, on: Any) -> None:
    """The PC was off for two Mondays: read, save, read … catches up, then ends."""
    db = initialized_db_path
    _narrate(db, "2026-11-30", "2026-12-07")
    on(MONDAY)

    made = []
    while (due := _call(db, "get_weekly_narration_inputs")["data"])["period"]:
        start = due["period"]["period_start"]
        saved = _call(db, "save_weekly_narration", {"period_start": start, **PROSE})
        assert saved["data"]["saved"] is True
        made.append(start)

    assert made == ["2026-12-14", "2026-12-21"]


@pytest.mark.integration
def test_save_adds_the_computed_values_itself(
    initialized_db_path: Path, on: Any
) -> None:
    """The writer sends prose only; the numbers beside it are never retyped."""
    db = initialized_db_path
    _narrate(db, "2026-11-30", "2026-12-07", "2026-12-14")
    on(MONDAY)
    context = _call(db, "get_weekly_narration_inputs")["data"]["context"]

    _call(db, "save_weekly_narration", {"period_start": "2026-12-21", **PROSE})

    row = TrendNarrationReader(str(db)).get_trend_analysis("week", "2026-12-21")
    assert row is not None
    assert row["period_end"] == "2026-12-27"
    data = row["analysis_data"]
    assert {key: data[key] for key in PROSE} == PROSE
    assert data["headline_metrics"] == context["headline_metrics"]
    assert data["fusion_flags"] == context["fusion_flags"]


@pytest.mark.integration
@pytest.mark.parametrize(
    ("args", "said"),
    [
        ({"narrative": "負荷は undertraining の範囲です。"}, "undertraining"),
        ({"narrative": " "}, "narrative"),
        ({"recommendations": ["一つ。", "二つ。", "三つ。"]}, "recommendations"),
        ({"period_start": "2026-12-22"}, "2026-12-21"),
        ({"period_start": "2026-12-28"}, "2027-01-03"),
    ],
    ids=["internal-word", "empty", "three-recommendations", "not-a-week", "not-over"],
)
def test_save_refuses_and_says_why(
    initialized_db_path: Path, on: Any, args: dict[str, Any], said: str
) -> None:
    """Nothing is stored, and the answer names what to change."""
    db = initialized_db_path
    on(MONDAY)

    resp = _call(
        db, "save_weekly_narration", {"period_start": "2026-12-21", **PROSE, **args}
    )

    assert said in str(resp)
    assert _count(db) == 0
