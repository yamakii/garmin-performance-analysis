"""Remote (claude.ai) tool scope: an explicit, reviewed allowlist (#1673).

The remote MCP server serves only ``REMOTE_DEFS``. These tests pin that set so
widening it is a visible, reviewed change. Access already limits the connector
to the owner, and ``query_db`` reads the whole DB, so the scope only keeps out
what acts on the home machine or deletes on the Garmin account (#1689): writing
files (``export``), renaming / deleting Garmin workouts and the server tools.
Every remote DB write keeps history (append-only rows, profile / block
snapshots, deactivated rule rows) or only sets prescription fields; a run_note
goes through the same schema / grounding gate as the analyze-activity merge
(#1687). Garmin calendar writes touch [MCP] workouts only.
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
# symptoms, food-log confirmation), the append-only weekly review, weekly
# narration and prescription batches (a re-save supersedes, history is kept), the gated,
# append-only run_note insert, the plan and profile saves (each appends a
# snapshot / version), coaching rules (deactivation keeps the row) and the
# prescription status / structure update (DB only, no Garmin write), and the
# athlete's own food log (soft delete and replacement rows keep history, #1810).
_ALLOWED_REMOTE_WRITES = {
    "insert_section_analysis_dict",
    "save_training_blocks",
    "save_athlete_profile",
    "append_focus_notes",
    "save_coaching_rule",
    "deactivate_coaching_rule",
    "update_prescription_status",
    "save_activity_context",
    "save_symptom",
    "save_intake_confirmation",
    "save_weekly_review",
    "save_weekly_narration",
    "save_weekly_prescriptions",
    "log_meal",
    "update_food_item",
    "delete_food_item",
}
_DENIED_PREFIXES = ("cleanup_", "bulk_")
# Remote writes to the Garmin calendar: a saved week (dry run by default) and
# one day's workout, both limited to [MCP] workouts.
_ALLOWED_GARMIN_CALENDAR_WRITES = {
    "schedule_weekly_prescriptions",
    "schedule_custom_workout",
}
# Remote writes to the Garmin nutrition log: a copy of the own food log, limited
# to records it created itself (#1825).
_ALLOWED_GARMIN_NUTRITION_WRITES = {"sync_food_log_to_garmin"}
_DENIED_NAMES = {
    # Renames a Garmin workout in place (cleanup is denied by prefix).
    "rename_workout",
    # Local files / dev operations.
    "export",
    "reload_server",
}
_WRITE_PREFIXES = (
    "save_",
    "insert_",
    "update_",
    "append_",
    "deactivate_",
    "log_",
    "delete_",
)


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

    def test_remote_garmin_nutrition_writes_limited(self) -> None:
        writes = {n for n in REMOTE_DEFS_BY_NAME if n.startswith("sync_")}
        assert writes == _ALLOWED_GARMIN_NUTRITION_WRITES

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
