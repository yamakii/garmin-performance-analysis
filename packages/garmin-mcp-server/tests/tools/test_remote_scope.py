"""Remote (claude.ai) tool scope: an explicit, reviewed allowlist (#1673).

The remote MCP server serves only ``REMOTE_DEFS``. These tests pin that set so
widening it is a visible, reviewed change. Remote use covers coaching
conversations and a weekly review away from home: reads, Garmin ingest (additive,
credentials stay on the home machine), the append-only review / prescription
writes and registering a saved week onto the Garmin calendar through
``schedule_weekly_prescriptions``, which plans without writing unless
``dry_run=False`` is passed after the athlete confirms. A run_note is registered
through ``insert_section_analysis_dict``, which runs the same schema / grounding
gate as the analyze-activity merge (#1687). Ad-hoc Garmin workout writes, writing
files and reloading the server stay local-only.
"""

from __future__ import annotations

import json
from pathlib import Path

import duckdb
import pytest
from pydantic import BaseModel

from garmin_mcp.database.connection import (
    get_connection,
    get_sandboxed_read_connection,
    get_write_connection,
)
from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.tools import ALL_DEFS, REMOTE_DEFS, REMOTE_DEFS_BY_NAME
from garmin_mcp.tools.registry import ToolDef
from garmin_mcp.tools.workout_scheduling import ScheduleWeeklyPrescriptionsParams

_SNAPSHOT = Path(__file__).resolve().parents[1] / "snapshots" / "remote_tools.json"

# Only these writes are allowed remotely: the athlete's own notes (run context,
# symptoms, food-log confirmation), the append-only weekly review and
# prescription batches (a re-save supersedes, history is kept) and the gated,
# append-only run_note insert.
_ALLOWED_REMOTE_WRITES = {
    "insert_section_analysis_dict",
    "save_activity_context",
    "save_symptom",
    "save_intake_confirmation",
    "save_weekly_review",
    "save_weekly_prescriptions",
}
_DENIED_PREFIXES = ("cleanup_", "bulk_")
# The one remote write to the Garmin calendar: a saved week, dry run by default.
_ALLOWED_GARMIN_CALENDAR_WRITES = {"schedule_weekly_prescriptions"}
_DENIED_NAMES = {
    # Ad-hoc Garmin workout writes outside the weekly batch.
    "schedule_custom_workout",
    "rename_workout",
    "update_prescription_status",
    # Local files / dev operations.
    "export",
    "reload_server",
}
_WRITE_PREFIXES = ("save_", "insert_", "update_", "append_", "deactivate_")


class _NoParams(BaseModel):
    pass


@pytest.mark.unit
class TestRemoteDefs:
    def test_remote_defs_match_snapshot(self) -> None:
        expected = json.loads(_SNAPSHOT.read_text())
        assert sorted(d.name for d in REMOTE_DEFS) == expected

    def test_tooldef_remote_defaults_false(self) -> None:
        tool = ToolDef(
            name="x",
            description="x",
            params=_NoParams,
            handler=lambda reader, p: None,
            cli_group="g",
            cli_name="x",
        )
        assert tool.remote is False

    def test_remote_defs_exclude_denylisted(self) -> None:
        names = set(REMOTE_DEFS_BY_NAME)
        assert not {n for n in names if n.startswith(_DENIED_PREFIXES)}
        assert not names & _DENIED_NAMES

    def test_remote_writes_limited_to_allowlist(self) -> None:
        writes = {n for n in REMOTE_DEFS_BY_NAME if n.startswith(_WRITE_PREFIXES)}
        assert writes == _ALLOWED_REMOTE_WRITES

    def test_remote_garmin_calendar_writes_limited(self) -> None:
        writes = {n for n in REMOTE_DEFS_BY_NAME if n.startswith("schedule_")}
        assert writes == _ALLOWED_GARMIN_CALENDAR_WRITES

    def test_remote_schedule_week_defaults_to_dry_run(self) -> None:
        # None is read as True by the handler; the behaviour (no Garmin write
        # without dry_run=False) is covered by
        # tests/tools/workout_scheduling/test_schedule_week.py.
        p = ScheduleWeeklyPrescriptionsParams(week_start_date="2026-09-07")
        assert p.dry_run is None

    def test_remote_defs_are_subset_of_all_defs(self) -> None:
        assert {d.name for d in REMOTE_DEFS} <= {d.name for d in ALL_DEFS}


@pytest.mark.integration
class TestQueryDbReadOnlyForRemote:
    """``query_db`` is remote, so a write must fail at the DB layer."""

    def _count(self, db_path: Path) -> int:
        with get_connection(str(db_path)) as conn:
            row = conn.execute("SELECT COUNT(*) FROM activities").fetchone()
        assert row is not None
        return int(row[0])

    def _seed(self, db_path: Path) -> None:
        with get_write_connection(str(db_path)) as conn:
            conn.execute(
                "INSERT INTO activities (activity_id, activity_date) "
                "VALUES (916730001, DATE '2026-12-01')"
            )

    def test_query_db_remote_requires_readonly(self, initialized_db_path: Path) -> None:
        assert "query_db" in REMOTE_DEFS_BY_NAME
        self._seed(initialized_db_path)
        before = self._count(initialized_db_path)
        with (
            get_sandboxed_read_connection(str(initialized_db_path)) as conn,
            pytest.raises(duckdb.Error),
        ):
            conn.execute("DELETE FROM activities")
        assert self._count(initialized_db_path) == before == 1

    def test_query_db_delete_returns_error(self, initialized_db_path: Path) -> None:
        self._seed(initialized_db_path)
        reader = GarminDBReader(db_path=str(initialized_db_path))
        result = reader.run_inline_query("DELETE FROM activities")
        assert "error" in result
        assert self._count(initialized_db_path) == 1
