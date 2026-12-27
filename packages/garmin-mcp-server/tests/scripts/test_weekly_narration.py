"""Tests for the unattended weekly narration (issue #1880)."""

from __future__ import annotations

import json
import re
import shutil
from collections.abc import Callable
from datetime import datetime
from pathlib import Path
from typing import Any
from unittest.mock import Mock, patch

import duckdb
import pytest

from garmin_mcp.database.inserters.trend_analyses import insert_trend_analysis
from garmin_mcp.database.readers.trends_narration import TrendNarrationReader
from garmin_mcp.ingest.weekly_narration import (
    load_attempts,
    narration_notice,
    next_period,
)
from garmin_mcp.scripts import weekly_narration
from garmin_mcp.utils.paths import get_project_root

SUNDAY = datetime(2026, 12, 27, 9, 30)
MONDAY = datetime(2026, 12, 28, 9, 30)
LAST_WEEK = {
    "granularity": "week",
    "period_start": "2026-12-21",
    "period_end": "2026-12-27",
}
OK_SYNC = {"running": {"activities_ingested": 1}, "wellness": {"days_ingested": 1}}


def _narrate(db: Path, *starts: str) -> None:
    for start in starts:
        insert_trend_analysis(
            {
                "granularity": "week",
                "period_start": start,
                "period_end": start,
                "analysis_data": {"narrative": "既存の解説です。"},
            },
            db_path=str(db),
        )


def _sync(db: Path, started_at: str, results: dict[str, Any] | None = None) -> None:
    conn = duckdb.connect(str(db))
    conn.execute(
        "INSERT INTO sync_runs (run_id, started_at, domains, results, status) "
        "VALUES (nextval('seq_sync_runs_id'), ?, 'running,wellness', ?, 'success')",
        [started_at, json.dumps(results or OK_SYNC)],
    )
    conn.close()


@pytest.fixture
def db(initialized_db_path: Path) -> Path:
    """Every week in the lookback window is narrated except 12/21."""
    _narrate(
        initialized_db_path, "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"
    )
    return initialized_db_path


@pytest.fixture
def writer(tmp_path: Path) -> Any:
    """A stand-in for Claude: writes ``narrative`` as the draft of the period."""

    def command(period: dict[str, Any]) -> dict[str, str]:
        draft_dir = tmp_path / "draft"
        draft_dir.mkdir(exist_ok=True)
        return {"temp_dir": str(draft_dir), "prompt": json.dumps(period)}

    def make(narrative: str) -> Mock:
        def write(cmd: dict[str, str]) -> dict[str, Any]:
            draft = {
                **json.loads(cmd["prompt"]),
                "analysis_data": {"narrative": narrative},
            }
            (Path(cmd["temp_dir"]) / "trend.json").write_text(
                json.dumps(draft, ensure_ascii=False), encoding="utf-8"
            )
            return {"total_cost_usd": 0.6, "duration_ms": 58_000}

        return Mock(side_effect=write)

    with patch.object(weekly_narration, "narration_command", command):
        yield make


def _saved(db: Path, start: str) -> dict[str, Any] | None:
    return TrendNarrationReader(str(db)).get_trend_analysis("week", start)


@pytest.mark.integration
def test_sunday_leaves_the_week_open(db: Path, writer: Callable[[str], Mock]) -> None:
    """On Sunday morning the week still has Sunday's run to come."""
    _sync(db, "2026-12-27 09:00:00")
    claude = writer("よく走れた週でした。")

    outcome = weekly_narration.run(str(db), SUNDAY, claude)

    assert outcome == {"status": "nothing_to_do"}
    claude.assert_not_called()


@pytest.mark.integration
def test_monday_after_sync_makes_last_week(
    db: Path, writer: Callable[[str], Mock]
) -> None:
    _sync(db, "2026-12-28 09:00:00")

    outcome = weekly_narration.run(str(db), MONDAY, writer("よく走れた週でした。"))

    assert outcome == {
        "status": "saved",
        **LAST_WEEK,
        "cost_usd": 0.6,
        "duration_s": 58,
        "denied": 0,
    }
    row = _saved(db, "2026-12-21")
    assert row is not None
    assert row["analysis_data"]["narrative"] == "よく走れた週でした。"
    assert load_attempts(str(db)) == {}


@pytest.mark.integration
@pytest.mark.parametrize(
    ("started_at", "results"),
    [
        ("2026-12-27 09:00:00", OK_SYNC),
        ("2026-12-28 09:00:00", {**OK_SYNC, "wellness": {"error": "HTTPError"}}),
        ("2026-12-28 09:00:00", {"error": "ConnectionError"}),
    ],
)
def test_waits_for_the_sync_without_using_an_attempt(
    db: Path,
    writer: Callable[[str], Mock],
    started_at: str,
    results: dict[str, Any],
) -> None:
    _sync(db, started_at, results)
    claude = writer("よく走れた週でした。")

    outcome = weekly_narration.run(str(db), MONDAY, claude)

    assert outcome == {"status": "waiting_for_sync", **LAST_WEEK}
    claude.assert_not_called()
    assert load_attempts(str(db)) == {}


@pytest.mark.integration
def test_stops_after_three_failures_and_moves_on(
    initialized_db_path: Path, writer: Callable[[str], Mock]
) -> None:
    """12/14 keeps failing; after three tries 12/21 is made instead."""
    db = initialized_db_path
    _narrate(db, "2026-11-30", "2026-12-07")
    _sync(db, "2026-12-28 09:00:00")
    broken = Mock(side_effect=weekly_narration.NarrationError("sign_in", "/login"))

    for attempt in (1, 2, 3):
        outcome = weekly_narration.run(str(db), MONDAY, broken)
        assert outcome["status"] == "failed"
        assert outcome["period_start"] == "2026-12-14"
        assert outcome["attempts"] == attempt
        assert outcome["reason"] == "sign_in"

    outcome = weekly_narration.run(str(db), MONDAY, writer("よく走れた週でした。"))
    assert (outcome["status"], outcome["period_start"]) == ("saved", "2026-12-21")
    assert next_period(str(db), MONDAY) is None
    assert broken.call_count == 3


@pytest.mark.integration
def test_made_week_is_not_made_again(db: Path, writer: Callable[[str], Mock]) -> None:
    _sync(db, "2026-12-28 09:00:00")
    claude = writer("よく走れた週でした。")
    weekly_narration.run(str(db), MONDAY, claude)

    outcome = weekly_narration.run(str(db), MONDAY, claude)

    assert outcome == {"status": "nothing_to_do"}
    claude.assert_called_once()


@pytest.mark.integration
def test_refused_prose_is_not_saved(db: Path, writer: Callable[[str], Mock]) -> None:
    _sync(db, "2026-12-28 09:00:00")

    outcome = weekly_narration.run(
        str(db), MONDAY, writer("負荷は undertraining の範囲です。")
    )

    assert (outcome["status"], outcome["reason"]) == ("failed", "prose")
    assert _saved(db, "2026-12-21") is None


@pytest.mark.integration
def test_draft_left_by_an_earlier_run_is_not_saved(
    db: Path, writer: Callable[[str], Mock], tmp_path: Path
) -> None:
    """Claude ends without a draft: the file from before must not stand in."""
    _sync(db, "2026-12-28 09:00:00")
    old = tmp_path / "draft" / "trend.json"
    old.parent.mkdir()
    old.write_text(
        json.dumps({**LAST_WEEK, "analysis_data": {"narrative": "古い下書き。"}}),
        encoding="utf-8",
    )

    outcome = weekly_narration.run(str(db), MONDAY, Mock(return_value={}))

    assert (outcome["status"], outcome["reason"]) == ("failed", "other")
    assert _saved(db, "2026-12-21") is None


@pytest.mark.unit
def test_claude_runs_on_the_plan_sign_in(monkeypatch: pytest.MonkeyPatch) -> None:
    """No API key reaches Claude; a long-lived sign-in token does."""
    monkeypatch.setenv("ANTHROPIC_API_KEY", "key")
    monkeypatch.setenv("CLAUDE_CODE_ENTRYPOINT", "cli")
    monkeypatch.setenv("CLAUDE_CODE_OAUTH_TOKEN", "token")
    monkeypatch.setenv("GARMIN_DATA_DIR", "/data")
    said = {"is_error": False, "total_cost_usd": 0.6}
    done = Mock(returncode=0, stdout=json.dumps(said), stderr="")

    with patch.object(weekly_narration.subprocess, "run", return_value=done) as started:
        result = weekly_narration.run_claude(
            {
                "prompt": "解説を書く",
                "model": "opus",
                "effort": "medium",
                "temp_dir": "/tmp/trend_week_2026-12-21",
            }
        )

    assert result == said
    env = started.call_args.kwargs["env"]
    assert "ANTHROPIC_API_KEY" not in env
    assert "CLAUDE_CODE_ENTRYPOINT" not in env
    assert env["CLAUDE_CODE_OAUTH_TOKEN"] == "token"
    assert env["GARMIN_DATA_DIR"] == "/data"


@pytest.mark.unit
def test_claude_never_waits_for_a_permission() -> None:
    """Unlisted actions are refused, not asked about, and the list is narrow."""
    done = Mock(returncode=0, stdout="{}", stderr="")
    temp_dir = "/tmp/trend_week_2026-12-21"
    with patch.object(weekly_narration.subprocess, "run", return_value=done) as started:
        weekly_narration.run_claude(
            {"prompt": "", "model": "opus", "effort": "medium", "temp_dir": temp_dir}
        )

    argv = started.call_args.args[0]
    assert argv[argv.index("--permission-mode") + 1] == "dontAsk"
    assert started.call_args.kwargs["timeout"] == 15 * 60
    rules = argv[argv.index("--allowedTools") + 1 : argv.index("--add-dir")]
    assert not {"Bash", "Write", "Edit"} & set(rules)
    assert f"Edit(/{temp_dir}/**)" in rules


@pytest.mark.integration
def test_refused_action_is_reported(db: Path, writer: Callable[[str], Mock]) -> None:
    """No draft because an action was refused: the reason says so."""
    _sync(db, "2026-12-28 09:00:00")
    refused = {"permission_denials": [{"tool_name": "Bash"}]}

    outcome = weekly_narration.run(str(db), MONDAY, Mock(return_value=refused))

    assert (outcome["status"], outcome["reason"]) == ("failed", "permission")


@pytest.mark.unit
@pytest.mark.parametrize(
    ("said", "reason"),
    [
        ("Not logged in · Please run /login", "sign_in"),
        ("OAuth token has expired", "sign_in"),
        ("You've hit your session limit · resets 3pm", "usage_limit"),
        ("Claude usage limit reached", "usage_limit"),
        ("API Error: 529 overloaded", "other"),
    ],
)
def test_failure_reasons(said: str, reason: str) -> None:
    """An error result carries its reason even when the exit code is 0."""
    done = Mock(
        returncode=0, stdout=json.dumps({"is_error": True, "result": said}), stderr=""
    )
    with (
        patch.object(weekly_narration.subprocess, "run", return_value=done),
        pytest.raises(weekly_narration.NarrationError) as failed,
    ):
        weekly_narration.run_claude(
            {"prompt": "", "model": "", "effort": "", "temp_dir": "/tmp/x"}
        )
    assert failed.value.reason == reason


@pytest.mark.integration
@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_prompt_comes_from_the_workflow() -> None:
    """Prompt, model and effort are the workflow's, for the asked week."""
    command = weekly_narration.narration_command(LAST_WEEK)

    source = (
        get_project_root() / ".claude" / "workflows" / "trend-narration.js"
    ).read_text(encoding="utf-8")
    assert re.search(
        rf"model: '{command['model']}',\s*effort: '{command['effort']}'", source
    )
    assert command["temp_dir"] == "/tmp/trend_week_2026-12-21"
    assert "2026-12-21 〜 2026-12-27" in command["prompt"]
    assert f"{command['temp_dir']}/trend.json" in command["prompt"]


@pytest.mark.integration
def test_notice_from_wednesday_noon_until_made(db: Path) -> None:
    _sync(db, "2026-12-30 09:00:00")
    noon = datetime(2026, 12, 30, 12, 0)

    assert narration_notice(str(db), datetime(2026, 12, 30, 11, 59)) is None
    assert narration_notice(str(db), noon) == {
        "period_start": "2026-12-21",
        "period_end": "2026-12-27",
        "reason": None,
    }
    _narrate(db, "2026-12-21")
    assert narration_notice(str(db), noon) is None


@pytest.mark.integration
def test_notice_names_the_reason(db: Path) -> None:
    """No sync since the week ended, then a failed attempt."""
    noon = datetime(2026, 12, 30, 12, 0)
    notice = narration_notice(str(db), noon)
    assert notice is not None
    assert notice["reason"] == "sync"

    _sync(db, "2026-12-30 09:00:00")
    with patch.object(
        weekly_narration,
        "make_narration",
        side_effect=weekly_narration.NarrationError("usage_limit", "limit"),
    ):
        weekly_narration.run(str(db), noon)
    notice = narration_notice(str(db), noon)
    assert notice is not None
    assert notice["reason"] == "usage_limit"


@pytest.mark.integration
def test_no_notice_where_narrations_are_not_used(initialized_db_path: Path) -> None:
    noon = datetime(2026, 12, 30, 12, 0)
    assert narration_notice(str(initialized_db_path), noon) is None
