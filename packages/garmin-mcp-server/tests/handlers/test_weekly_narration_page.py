"""A weekly narration made of blocks the coach arranges (#1889).

The coach sends which run, which words, which day and a remark; every number and
quote comes from the records. So a save that names something the records do not
hold is refused, and the refusal says which block to change.
"""

from __future__ import annotations

from datetime import date
from pathlib import Path
from typing import Any

import pytest

from garmin_mcp.database.connection import get_connection, get_write_connection
from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.database.readers.trends_narration import TrendNarrationReader
from garmin_mcp.tools import weekly_narration as tools
from garmin_mcp.worker import handle

WEEK = "2026-12-21"
EARLIER_LONG = 101  # 11/29, 30 km, 12 °C
JOG = 201  # 12/23, 10 km
LONG = 202  # 12/27, 30 km, 4 °C
AFTER_THE_WEEK = 301  # 12/28
WORDS_ID = 1
WORDS = "最後しんどかったです。歩かずに走りきれて自信になりました。"
GUESS_ID = 2  # what an earlier conversation read between the lines
GUESS = "疲れていた様子"
NEXT_DAY = "2027-01-01"

TEXT_FORM = {
    "narrative": "よく走れた週でした。",
    "key_learnings": ["ロングの後半も落ちませんでした。"],
    "recommendations": ["次の週も同じ流れで進めます。"],
}
BLOCKS: dict[str, dict[str, Any]] = {
    "mornings": {"type": "mornings", "comment": "崩れたのは一日だけでした。"},
    "run_compare": {
        "type": "run_compare",
        "activity_id": LONG,
        "other_activity_id": EARLIER_LONG,
        "comment": "涼しかったので、暑さのせいではありません。",
    },
    "quote": {
        "type": "quote",
        "context_id": WORDS_ID,
        "text": "歩かずに走りきれて自信になりました",
    },
    "week_distance": {"type": "week_distance", "comment": "積み上げに戻しました。"},
    "next_session": {
        "type": "next_session",
        "date": NEXT_DAY,
        "comment": "体が重ければ下げてかまいません。",
    },
    "text": {
        "type": "text",
        "title": "シューズのこと",
        "text": "そろそろ替えどきです。",
    },
}


def _page(*blocks: dict[str, Any], **changes: Any) -> dict[str, Any]:
    return {
        "headline": "30kmを走りきった週",
        "lead": "下げる日を自分で選べました。",
        "blocks": list(blocks or BLOCKS.values()),
        **changes,
    }


@pytest.fixture
def db(initialized_db_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Two 30 km runs a month apart, the athlete's words, and next week's plan."""
    monkeypatch.setattr(tools, "_today", lambda: date(2026, 12, 28))
    runs = [
        (100, "2026-11-24", 20.0, 360.0, 150, 10.0, 3.0),
        (EARLIER_LONG, "2026-11-29", 30.07, 404.2, 142, 12.0, 5.0),
        (JOG, "2026-12-23", 10.0, 410.0, 144, 5.0, 1.0),
        (LONG, "2026-12-27", 30.01, 417.9, 142, 4.0, 3.0),
        (AFTER_THE_WEEK, "2026-12-28", 5.0, 460.0, 135, 3.0, 3.0),
    ]
    with get_write_connection(str(initialized_db_path)) as conn:
        conn.executemany(
            "INSERT INTO activities (activity_id, activity_date, start_time_local, "
            "total_distance_km, avg_pace_seconds_per_km, avg_heart_rate, "
            "temp_celsius, wind_speed_kmh) "
            "VALUES (?, ?, CAST(? AS TIMESTAMP) + INTERVAL 10 HOUR, ?, ?, ?, ?, ?)",
            [(run[0], run[1], *run[1:]) for run in runs],
        )
        conn.execute(
            "INSERT INTO activity_context "
            "(context_id, activity_id, kind, note, source, load_kg) VALUES "
            "(?, ?, 'other', ?, 'athlete_stated', NULL), "
            "(?, ?, 'other', ?, 'inferred', NULL), "
            "(3, ?, 'load', NULL, 'athlete_stated', 5.0)",
            [WORDS_ID, LONG, WORDS, GUESS_ID, LONG, GUESS, EARLIER_LONG],
        )
        conn.execute(
            "INSERT INTO weekly_prescriptions (prescription_id, batch_id, "
            "week_start_date, date, session_type, title) "
            "VALUES (1, 1, '2026-12-28', ?, 'long', 'ロング18km')",
            [NEXT_DAY],
        )
    return initialized_db_path


def _call(db: Path, tool: str, args: dict[str, Any] | None = None) -> dict[str, Any]:
    reader = GarminDBReader(db_path=str(db))
    resp: dict[str, Any] = handle(
        {"op": "call", "tool": tool, "args": args or {}}, reader
    )
    return resp


def _save(db: Path, **args: Any) -> dict[str, Any]:
    return _call(db, "save_weekly_narration", {"period_start": WEEK, **args})


def _inputs(db: Path) -> dict[str, Any]:
    """What the writer of the week of ``WEEK`` is handed."""
    data = _call(db, "get_weekly_narration_inputs")["data"]
    while data["period"]["period_start"] != WEEK:  # earlier weeks are due first
        start = data["period"]["period_start"]
        _call(db, "save_weekly_narration", {"period_start": start, **TEXT_FORM})
        data = _call(db, "get_weekly_narration_inputs")["data"]
    result: dict[str, Any] = data
    return result


def _count(db: Path) -> int:
    with get_connection(str(db)) as conn:
        row = conn.execute("SELECT count(*) FROM trend_analyses").fetchone()
    assert row is not None
    return int(row[0])


def _saved(db: Path) -> dict[str, Any]:
    row = TrendNarrationReader(str(db)).get_trend_analysis("week", WEEK)
    assert row is not None
    data: dict[str, Any] = row["analysis_data"]
    return data


@pytest.mark.integration
def test_text_only_save_still_works(db: Path) -> None:
    """The three arguments of today are stored as they are today."""
    assert _save(db, **TEXT_FORM)["data"]["saved"] is True

    data = _saved(db)
    assert data.keys() == {*TEXT_FORM, "headline_metrics", "fusion_flags"}
    assert {key: data[key] for key in TEXT_FORM} == TEXT_FORM


@pytest.mark.integration
def test_page_is_saved_as_sent(db: Path) -> None:
    """All six blocks come back in the order the coach chose."""
    page = _page(*reversed(BLOCKS.values()))

    assert _save(db, page=page)["data"]["saved"] is True

    data = _saved(db)
    assert data["page"] == page
    assert "headline_metrics" in data
    assert "narrative" not in data


@pytest.mark.integration
@pytest.mark.parametrize(
    "args", [{}, {**TEXT_FORM, "page": _page()}], ids=["neither", "both"]
)
def test_save_needs_text_or_page_not_both(db: Path, args: dict[str, Any]) -> None:
    resp = _save(db, **args)

    assert "narrative" in str(resp)
    assert "page" in str(resp)
    assert _count(db) == 0


@pytest.mark.integration
@pytest.mark.parametrize(
    ("block", "change", "said"),
    [
        ("run_compare", {"other_activity_id": 999}, "999"),
        ("run_compare", {"activity_id": EARLIER_LONG}, str(EARLIER_LONG)),
        ("run_compare", {"other_activity_id": LONG}, str(LONG)),
        ("next_session", {"date": "2026-12-30"}, "2026-12-30"),
        ("next_session", {"date": WEEK}, WEEK),
        ("quote", {"text": "楽勝でした"}, "楽勝でした"),
        ("quote", {"context_id": 77}, "77"),
        ("quote", {"context_id": GUESS_ID, "text": GUESS}, str(GUESS_ID)),
        ("text", {"type": "video"}, "video"),
        ("week_distance", {"km": 61.0}, "km"),
        ("mornings", {"comment": " "}, "comment"),
    ],
    ids=[
        "unknown-run",
        "run-of-another-week",
        "run-with-itself",
        "day-without-a-session",
        "day-in-the-week",
        "words-not-said",
        "unknown-words",
        "words-inferred-not-said",
        "unknown-block",
        "number-sent-along",
        "empty-comment",
    ],
)
def test_page_refuses_what_the_records_do_not_hold(
    db: Path, block: str, change: dict[str, Any], said: str
) -> None:
    """The answer names the block by its place, and what is wrong with it."""
    page = _page(BLOCKS["mornings"], {**BLOCKS[block], **change})

    resp = _save(db, page=page)

    assert resp["data"]["saved"] is False
    assert "page.blocks[1]" in resp["data"]["error"]
    assert said in resp["data"]["error"]
    assert _count(db) == 0


@pytest.mark.integration
def test_page_prose_passes_the_same_gate(db: Path) -> None:
    """The lead is refused for the reason a narrative would be."""
    lead = "負荷は undertraining の範囲です。"
    as_text = _save(db, **{**TEXT_FORM, "narrative": lead})["data"]["error"]
    as_page = _save(db, page=_page(lead=lead))["data"]["error"]

    assert "undertraining" in as_page
    assert as_page == as_text.replace("narrative", "page.lead")
    assert _count(db) == 0


@pytest.mark.integration
def test_inputs_carry_the_conditions_of_both_runs(db: Path) -> None:
    """A colder run cannot be explained by heat when both temperatures are given."""
    materials = _inputs(db)["page_materials"]

    week_runs = {run["activity_id"]: run for run in materials["runs"]}
    assert list(week_runs) == [JOG, LONG]
    assert week_runs[LONG]["similar_activity_ids"] == [EARLIER_LONG]
    earlier = {run["activity_id"]: run for run in materials["earlier_runs"]}
    conditions = ("temp_c", "wind_mps", "week_km_before")
    assert [week_runs[LONG][key] for key in conditions] == [4.0, 0.8, 10.0]
    assert [earlier[EARLIER_LONG][key] for key in conditions] == [12.0, 1.4, 20.0]

    # A pack explains a pace as well as the weather does.
    assert earlier[EARLIER_LONG]["load_kg"] == 5.0
    assert week_runs[LONG]["load_kg"] is None

    assert materials["athlete_words"] == [
        {
            "context_id": WORDS_ID,
            "activity_id": LONG,
            "activity_date": "2026-12-27",
            "text": WORDS,
        }
    ]
    assert [(s["date"], s["title"]) for s in materials["next_week"]] == [
        (NEXT_DAY, "ロング18km")
    ]


@pytest.mark.integration
def test_a_guess_is_not_handed_over_as_the_athletes_words(db: Path) -> None:
    """What was read from the conversation comes apart from what was said."""
    context = _inputs(db)["context"]

    def runs(note: str) -> list[dict[str, Any]]:
        return [
            {
                "activity_id": LONG,
                "activity_date": "2026-12-27",
                "facts": [{"kind": "other", "note": note}],
            }
        ]

    assert context["athlete_stated"]["runs"] == runs(WORDS)
    assert context["inferred_not_said"] == runs(GUESS)


@pytest.mark.integration
def test_no_guess_leaves_the_athletes_words_as_they_were(db: Path) -> None:
    with get_write_connection(str(db)) as conn:
        conn.execute("DELETE FROM activity_context WHERE source = 'inferred'")

    context = _inputs(db)["context"]

    assert [f["note"] for f in context["athlete_stated"]["runs"][0]["facts"]] == [WORDS]
    assert context["inferred_not_said"] == []


@pytest.mark.integration
@pytest.mark.parametrize("guessed_last", [True, False])
def test_a_guess_does_not_hide_what_was_said(db: Path, guessed_last: bool) -> None:
    """One load per run is kept, but a guess cannot take the place of a word."""
    said, guessed = ("athlete_stated", 5.0), ("inferred", 3.0)
    rows = [said, guessed] if guessed_last else [guessed, said]
    with get_write_connection(str(db)) as conn:
        for hour, (source, load_kg) in enumerate(rows):
            conn.execute(
                "INSERT INTO activity_context "
                "(context_id, activity_id, kind, source, load_kg, created_at) "
                "VALUES (?, ?, 'load', ?, ?, CAST(? AS TIMESTAMP))",
                [10 + hour, JOG, source, load_kg, f"2026-12-23 2{hour}:00:00"],
            )

    context = _inputs(db)["context"]

    def loads(runs: list[dict[str, Any]]) -> list[float]:
        return [f["load_kg"] for r in runs for f in r["facts"] if f["kind"] == "load"]

    assert 5.0 in loads(context["athlete_stated"]["runs"])
    assert 3.0 not in loads(context["athlete_stated"]["runs"])
    # A guess the athlete has since answered is no longer worth passing on.
    assert loads(context["inferred_not_said"]) == ([3.0] if guessed_last else [])
