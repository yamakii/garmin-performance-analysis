"""The gated section insert shared by the merge script and the MCP tool (#1687).

``insert_gated_section_analysis`` is the one gate a run_note passes before it
reaches the page, whether it comes from the analyze-activity merge at home or
from ``insert_section_analysis_dict`` over the remote MCP. These tests drive it
with a stubbed reader / writer.
"""

import copy
from unittest.mock import MagicMock

import pytest

from garmin_mcp.database.inserters.section_analyses import (
    REPORT_MOMENTS_KEY,
    insert_gated_section_analysis,
)
from tests.scripts.test_merge_section_analyses_run_note import (
    _LEGACY_SUMMARY,
    _REPORT,
    _VALID_RUN_NOTE,
    ACTIVITY_DATE,
    ACTIVITY_ID,
    _run_note,
)


def _stubs(report: dict | None) -> tuple[MagicMock, MagicMock]:
    reader = MagicMock()
    reader.get_run_report.return_value = copy.deepcopy(report)
    writer = MagicMock()
    writer.insert_section_analysis.return_value = True
    writer.next_run_id.return_value = 4242
    return reader, writer


def _insert(section_type: str, data: dict, report: dict | None = _REPORT):
    reader, writer = _stubs(report)
    error = insert_gated_section_analysis(
        activity_id=ACTIVITY_ID,
        activity_date=ACTIVITY_DATE,
        section_type=section_type,
        analysis_data=data,
        reader=reader,
        writer=writer,
    )
    return error, writer


@pytest.mark.unit
class TestInsertGatedSectionAnalysis:
    def test_gated_insert_accepts_grounded_run_note(self) -> None:
        error, writer = _insert("run_note", _run_note())

        assert error is None
        writer.insert_section_analysis.assert_called_once()
        kwargs = writer.insert_section_analysis.call_args.kwargs
        assert kwargs["section_type"] == "run_note"
        assert kwargs["run_id"] == 4242
        assert kwargs["analysis_data"][REPORT_MOMENTS_KEY] == _REPORT["moments"]
        assert kwargs["analysis_data"]["story"] == _VALID_RUN_NOTE["story"]

    def test_gated_insert_uses_the_given_run_id(self) -> None:
        reader, writer = _stubs(_REPORT)
        error = insert_gated_section_analysis(
            activity_id=ACTIVITY_ID,
            activity_date=ACTIVITY_DATE,
            section_type="run_note",
            analysis_data=_run_note(),
            reader=reader,
            writer=writer,
            run_id=7,
        )

        assert error is None
        writer.next_run_id.assert_not_called()
        assert writer.insert_section_analysis.call_args.kwargs["run_id"] == 7

    def test_gated_insert_rejects_ungrounded_run_note(self) -> None:
        note = _run_note(
            growth_points=[
                {"text": "接地が長くなっています。", "evidence": "signals.gct"}
            ]
        )

        error, writer = _insert("run_note", note)

        assert error is not None
        assert error.startswith("run_note: ")
        assert "signals.gct" in error
        writer.insert_section_analysis.assert_not_called()

    def test_gated_insert_rejects_missing_report(self) -> None:
        error, writer = _insert("run_note", _run_note(), report=None)

        assert error is not None
        assert "no run report" in error
        writer.insert_section_analysis.assert_not_called()

    def test_gated_insert_rejects_legacy_section_type(self) -> None:
        error, writer = _insert("summary", copy.deepcopy(_LEGACY_SUMMARY))

        assert error is not None
        assert error.startswith("summary: schema validation failed")
        writer.insert_section_analysis.assert_not_called()

    def test_gated_insert_rejects_emoji(self) -> None:
        note = _run_note(story="✅ " + _VALID_RUN_NOTE["story"])

        error, writer = _insert("run_note", note)

        assert error is not None
        assert error.startswith("run_note: emoji in prose at story")
        writer.insert_section_analysis.assert_not_called()

    def test_gated_insert_reports_a_failed_write(self) -> None:
        reader, writer = _stubs(_REPORT)
        writer.insert_section_analysis.return_value = False

        error = insert_gated_section_analysis(
            activity_id=ACTIVITY_ID,
            activity_date=ACTIVITY_DATE,
            section_type="run_note",
            analysis_data=_run_note(),
            reader=reader,
            writer=writer,
        )

        assert error == "run_note: insert returned False"
