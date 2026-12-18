"""Acceptance tests: the system as a user reaches it, on the verification DB.

Unit tests can all pass while the feature is broken; these drive the tool
boundary (the worker's ``handle`` — the same request path the MCP server and
the remote MCP use) against a DB built from fixture JSON by the production
ingest path. They are deliberately few and slow-moving, and ``.claude/settings.json``
denies Claude edits under this directory: a change here is the owner's to make,
so the bar cannot be lowered by the code it checks (#1722).

The verification DB itself comes from the session-scoped template in
``tests/conftest.py`` (generated once, copied per test).
"""

from pathlib import Path
from typing import Any

import pytest

from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.worker import handle


@pytest.fixture
def call_tool(verification_db_path: Path):
    """Call one tool through the worker's request handler on a fresh DB copy."""
    reader = GarminDBReader(db_path=str(verification_db_path))

    def _call(tool: str, args: dict[str, Any]) -> Any:
        resp = handle({"op": "call", "tool": tool, "args": args}, reader)
        assert resp["ok"], resp.get("error")
        return resp["data"]

    return _call
