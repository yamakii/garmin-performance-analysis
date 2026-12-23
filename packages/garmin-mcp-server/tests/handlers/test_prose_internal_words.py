"""Prose the athlete reads carries no internal words, through the save tools.

A table or field name (``training_blocks``), a report key (``fusion_flags``), a
bare status value (``undertraining``) or the word CONTEXT means nothing to the
athlete. Every tool that stores prose the web app shows refuses it, names where
it is, and writes nothing, so the coach rewrites it before it is read.
"""

import json
from pathlib import Path
from typing import Any

import pytest

from garmin_mcp.database.connection import get_connection
from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.scripts.save_trend_narration import (
    check_trend_narration,
    save_trend_narration,
)
from garmin_mcp.worker import handle

_REVIEW = {
    "week_start_date": "2026-09-21",
    "week_end_date": "2026-09-27",
    "review_date": "2026-09-21",
}
_BLOCK = {
    "phase": "build",
    "title": "ビルド",
    "start_date": "2026-09-01",
    "end_date": "2026-09-30",
}
_SESSION = {
    "date": "2026-09-24",
    "session_type": "long",
    "purpose": "long_easy",
    "title": "ロング",
    "target_km": 20,
    "hr_high": 150,
}


def _save(db_path: Path, tool: str, args: dict[str, Any]) -> dict[str, Any]:
    reader = GarminDBReader(db_path=str(db_path))
    resp: dict[str, Any] = handle({"op": "call", "tool": tool, "args": args}, reader)
    return resp


def _count(db_path: Path, table: str) -> int:
    with get_connection(str(db_path)) as conn:
        row = conn.execute(f"SELECT count(*) FROM {table}").fetchone()
    assert row is not None
    return int(row[0])


@pytest.mark.integration
@pytest.mark.parametrize(
    ("tool", "args", "table", "path", "word"),
    [
        (
            "save_weekly_review",
            {
                "review": {
                    **_REVIEW,
                    "review_data": {"overall": "cutback_due なので減らす週です"},
                }
            },
            "weekly_reviews",
            "overall",
            "cutback_due",
        ),
        (
            "save_athlete_profile",
            {
                "profile": {
                    "retrospectives": [
                        {
                            "season_label": "秋",
                            "narrative": "training_blocks の block 12 の期間です",
                        }
                    ]
                }
            },
            "athlete_profile_versions",
            "retrospectives[0].narrative",
            "training_blocks",
        ),
        (
            "append_focus_notes",
            {"text": "週の違いは training_blocks に書く"},
            "athlete_profile_versions",
            "text",
            "training_blocks",
        ),
        (
            "save_training_blocks",
            {"blocks": [{**_BLOCK, "notes": "週の型は focus_notes を見る"}]},
            "training_block_versions",
            "[0].notes",
            "focus_notes",
        ),
        (
            "save_weekly_prescriptions",
            {
                "week_start_date": "2026-09-21",
                "prescriptions": [
                    {**_SESSION, "rationale": "負荷は undertraining の範囲です"}
                ],
            },
            "weekly_prescriptions",
            "[0].rationale",
            "undertraining",
        ),
    ],
)
def test_save_tool_refuses_internal_words(
    initialized_db_path: Path,
    tool: str,
    args: dict[str, Any],
    table: str,
    path: str,
    word: str,
) -> None:
    before = _count(initialized_db_path, table)

    resp = _save(initialized_db_path, tool, args)

    assert "error" in str(resp)
    assert f"{path} ({word}" in str(resp)
    assert _count(initialized_db_path, table) == before


@pytest.mark.integration
def test_save_tools_accept_plain_prose_beside_data_values(
    initialized_db_path: Path,
) -> None:
    """Only sentences are read: a data value keeps its English key, and the
    abbreviations and product names the athlete uses stay allowed."""
    block = {
        **_BLOCK,
        "quality_types": ["threshold_cruise"],
        "cutback_rule": {"trigger": "long_run_build_weeks>=3（30km超の段のみ）"},
        "notes": "MP は 5:40/km。HRV と ACWR、VO2max、Novablast 6 の話",
    }

    saved = _save(initialized_db_path, "save_training_blocks", {"blocks": [block]})
    planned = _save(
        initialized_db_path,
        "save_weekly_prescriptions",
        {
            "week_start_date": "2026-09-21",
            "prescriptions": [{**_SESSION, "rationale": "Zone 2 で脚を作る"}],
        },
    )

    assert saved["ok"] and saved["data"]["count"] == 1
    assert planned["ok"] and planned["data"]["count"] == 1


@pytest.mark.unit
def test_validate_section_json_names_internal_words_in_a_run_note(
    initialized_db_path: Path,
) -> None:
    """The run-note analyst rewrites until this passes, so it reports them."""
    note = {
        "story": "hr_drift が小さく、落ち着いた走りです。",
        "good_points": [
            {"text": "後半も余裕がありました。", "evidence": "signals.hr_drift"}
        ],
        "growth_points": [],
        "next_challenge": "次も同じリズムを最後まで保ちましょう。",
        "next_challenge_evidence": "signals.hr_drift",
        "timeline": [{"moment_id": "m1", "text": "同じリズムで刻めています。"}],
        "notes": [],
    }
    args = {"section_type": "run_note", "analysis_data": note}

    data = _save(initialized_db_path, "validate_section_json", args)["data"]
    assert data["valid"] is False
    assert "story" in str(data["errors"]) and "hr_drift" in str(data["errors"])

    note["story"] = "心拍の上がり方が小さく、落ち着いた走りです。"
    data = _save(initialized_db_path, "validate_section_json", args)["data"]
    assert data["valid"] is True, data["errors"]


@pytest.mark.unit
def test_trend_narration_check_lists_every_internal_word() -> None:
    """The weekly narrator runs this on its draft and rewrites what it lists.

    ``headline_metrics`` / ``fusion_flags`` are copied data, not prose."""
    draft = {
        "narrative": "CONTEXT の注記どおり、fusion_flags はすべて false です。",
        "key_learnings": ["負荷は軽めで、回復も順調です。"],
        "headline_metrics": {"acwr_status": "undertraining"},
        "fusion_flags": {"high_load_low_recovery": False},
    }

    problems = " ".join(check_trend_narration(draft))

    assert "narrative" in problems
    for word in ("CONTEXT", "fusion_flags", "false"):
        assert word in problems
    assert "headline_metrics" not in problems
    assert "key_learnings" not in problems


@pytest.mark.integration
def test_save_refuses_a_trend_narration_that_skipped_the_check(
    initialized_db_path: Path, tmp_path: Path
) -> None:
    trend = {
        "granularity": "week",
        "period_start": "2026-09-21",
        "period_end": "2026-09-27",
        "analysis_data": {"narrative": "負荷は undertraining の範囲です。"},
    }
    (tmp_path / "trend.json").write_text(json.dumps(trend), encoding="utf-8")

    with pytest.raises(ValueError, match=r"narrative \(undertraining\)"):
        save_trend_narration(str(tmp_path), db_path=str(initialized_db_path))

    assert _count(initialized_db_path, "trend_analyses") == 0


@pytest.mark.integration
def test_insert_refuses_a_run_note_that_skipped_the_validation(
    initialized_db_path: Path,
) -> None:
    note = {
        "story": "hr_drift が小さく、落ち着いた走りです。",
        "good_points": [
            {"text": "後半も余裕がありました。", "evidence": "signals.hr_drift"}
        ],
        "growth_points": [],
        "next_challenge": "次も同じリズムを最後まで保ちましょう。",
        "next_challenge_evidence": "signals.hr_drift",
        "timeline": [{"moment_id": "m1", "text": "同じリズムで刻めています。"}],
        "notes": [],
    }

    data = _save(
        initialized_db_path,
        "insert_section_analysis_dict",
        {
            "activity_id": 990001847,
            "activity_date": "2026-09-27",
            "section_type": "run_note",
            "analysis_data": note,
        },
    )["data"]

    assert data["success"] is False
    assert "story (hr_drift)" in str(data["errors"])
    assert _count(initialized_db_path, "section_analyses") == 0


@pytest.mark.integration
def test_weekly_review_keeps_workout_names_copied_from_garmin(
    initialized_db_path: Path,
) -> None:
    review_data = {
        "overall": "予定どおり進める週です",
        "garmin_next_week": [{"date": "2026-09-23", "title": "Z2_30min ジョグ"}],
        "garmin_conflicts": [
            {"date": "2026-09-23", "garmin_title": "Z2_30min ジョグ", "reason": "x"}
        ],
    }

    resp = _save(
        initialized_db_path,
        "save_weekly_review",
        {"review": {**_REVIEW, "review_data": review_data}},
    )

    assert resp["ok"], resp
    assert _count(initialized_db_path, "weekly_reviews") == 1
