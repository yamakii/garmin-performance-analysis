"""Worker tool scope: ``GARMIN_MCP_TOOL_SCOPE=remote`` serves only REMOTE_DEFS (#1674)."""

from __future__ import annotations

import asyncio
import shutil
from pathlib import Path
from unittest.mock import MagicMock

import pytest

import garmin_mcp.worker as worker
from garmin_mcp.remote_server import remote_worker
from garmin_mcp.tools import ALL_DEFS, REMOTE_DEFS


@pytest.mark.integration
def test_remote_worker_subprocess_serves_remote_scope_only(
    verification_db_path: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The worker the remote shim spawns lists REMOTE_DEFS and refuses the rest."""
    db_dir = tmp_path / "wdata" / "database"
    db_dir.mkdir(parents=True)
    shutil.copy2(verification_db_path, db_dir / "garmin_performance.duckdb")
    monkeypatch.setenv("GARMIN_DATA_DIR", str(tmp_path / "wdata"))

    async def scenario() -> tuple[dict, dict]:
        client = remote_worker()
        try:
            schema = await client.rpc("schema")
            refused = await client.rpc("call", "export", {})
        finally:
            await client.aclose()
        return schema, refused

    schema, refused = asyncio.run(scenario())
    assert schema["ok"] is True
    assert [t["name"] for t in schema["data"]] == [d.name for d in REMOTE_DEFS]
    assert refused["ok"] is False
    assert "not available in this scope" in refused["error"]


@pytest.mark.unit
class TestWorkerScope:
    def test_remote_schema_equals_remote_defs(self) -> None:
        names = [t["name"] for t in worker.build_schema(worker.REMOTE_SCOPE)]
        assert names == [d.name for d in REMOTE_DEFS]

    def test_default_schema_serves_all_defs(self) -> None:
        names = [t["name"] for t in worker.build_schema()]
        assert names == [d.name for d in ALL_DEFS]

    def test_remote_scope_rejects_non_remote_call(self) -> None:
        reader = MagicMock()
        resp = worker.handle(
            {"id": 1, "op": "call", "tool": "export", "args": {}},
            reader,
            worker.REMOTE_SCOPE,
        )
        assert resp == {
            "id": 1,
            "ok": False,
            "error": "tool not available in this scope: 'export'",
        }
        assert reader.method_calls == []

    def test_remote_scope_dispatches_remote_tool(self) -> None:
        reader = MagicMock()
        reader.get_activity_by_date.return_value = {"activity_id": 1}
        resp = worker.handle(
            {
                "id": 2,
                "op": "call",
                "tool": "get_activity_by_date",
                "args": {"date": "2026-12-01"},
            },
            reader,
            worker.REMOTE_SCOPE,
        )
        assert resp["ok"] is True
