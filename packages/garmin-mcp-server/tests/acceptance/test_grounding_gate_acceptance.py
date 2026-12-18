"""The run_note grounding gate, through insert_section_analysis_dict (#1722).

Every claim in a run_note must cite a key that resolves against the run's own
deterministic report; one that does not is refused and nothing is written.
"""

import copy
import json
from pathlib import Path

import pytest

from garmin_mcp.database.connection import get_connection
from tests.generate_verification_db import FIXTURE_ACTIVITY_DATE, FIXTURE_ACTIVITY_ID

# Grounded against the fixture run's report: an unplanned easy run with three
# neutral scenes (m1 warmup, m2 steady, m3 cooldown). A scene is told once:
# m2 is the good point, so the timeline narrates only m1 and m3.
_GROUNDED_RUN_NOTE: dict = {
    "story": "落ち着いたイージーランで、本編の5kmを同じリズムで刻めています。",
    "good_points": [
        {
            "text": "本編のペースが最後までぶれずに続いています。",
            "evidence": "moments.m2",
        }
    ],
    "growth_points": [],
    "next_challenge": "次のイージーも、本編の入りを今日と同じ落ち着いたリズムで始めましょう。",
    "next_challenge_evidence": "moments.m2",
    "timeline": [
        {"moment_id": "m1", "text": "最初の1kmで無理なく体を温めています。"},
        {
            "moment_id": "m3",
            "text": "最後の1kmでしっかりペースを落として終えています。",
        },
    ],
    "notes": [],
    "question": None,
}


def _run_note_rows(db_path: Path) -> int:
    with get_connection(str(db_path)) as conn:
        row = conn.execute(
            "SELECT COUNT(*) FROM section_analyses "
            "WHERE activity_id = ? AND section_type = 'run_note'",
            [FIXTURE_ACTIVITY_ID],
        ).fetchone()
    assert row is not None
    return int(row[0])


def _latest_run_note(db_path: Path) -> dict:
    with get_connection(str(db_path)) as conn:
        row = conn.execute(
            "SELECT analysis_data FROM section_analyses "
            "WHERE activity_id = ? AND section_type = 'run_note' "
            "ORDER BY analysis_id DESC LIMIT 1",
            [FIXTURE_ACTIVITY_ID],
        ).fetchone()
    assert row is not None
    stored: dict = json.loads(row[0])
    return stored


def _insert(call_tool, analysis_data: dict) -> dict:
    result: dict = call_tool(
        "insert_section_analysis_dict",
        {
            "activity_id": FIXTURE_ACTIVITY_ID,
            "activity_date": FIXTURE_ACTIVITY_DATE,
            "section_type": "run_note",
            "analysis_data": analysis_data,
        },
    )
    return result


@pytest.mark.integration
@pytest.mark.parametrize(
    "evidence",
    [
        "nope.key",  # not a report source at all: refused by the schema
        "moments.m9",  # well-formed, but the report has no such scene: the grounding gate
    ],
)
def test_ungrounded_run_note_rejected(
    call_tool, verification_db_path: Path, evidence: str
) -> None:
    note = copy.deepcopy(_GROUNDED_RUN_NOTE)
    note["good_points"][0]["evidence"] = evidence
    before = _run_note_rows(verification_db_path)

    result = _insert(call_tool, note)

    assert result["success"] is False
    assert result["errors"], "a refused note must say why"
    assert all("evidence" in e for e in result["errors"]), result["errors"]
    assert _run_note_rows(verification_db_path) == before


@pytest.mark.integration
def test_grounded_run_note_inserted(call_tool, verification_db_path: Path) -> None:
    before = _run_note_rows(verification_db_path)

    result = _insert(call_tool, copy.deepcopy(_GROUNDED_RUN_NOTE))

    assert result == {
        "success": True,
        "activity_id": FIXTURE_ACTIVITY_ID,
        "section_type": "run_note",
        "errors": [],
    }
    assert _run_note_rows(verification_db_path) == before + 1
    # Read back: what the page will show is the note as written (the gate adds
    # only the report's scenes beside it).
    stored = _latest_run_note(verification_db_path)
    for key, value in _GROUNDED_RUN_NOTE.items():
        assert stored[key] == value, key
