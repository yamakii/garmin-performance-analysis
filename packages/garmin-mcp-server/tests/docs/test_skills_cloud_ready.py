"""Coaching skills stay usable in a Claude Code on the web cloud session (#1676).

In a cloud session garmin-db is the remote connector, which serves only
REMOTE_DEFS. A coaching skill that calls a tool outside that scope must say
what to do there, on a line that names the tool and the cloud session, so the
session does not stall on a missing tool.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from garmin_mcp.tools import ALL_DEFS, REMOTE_DEFS_BY_NAME

# tests/docs/<this> -> packages/garmin-mcp-server -> packages -> repo root
_REPO_ROOT = Path(__file__).resolve().parents[4]
# Every skill a plugin carries (#1755): claude.ai chat and Claude Duet reach
# garmin-db through the same remote connector.
CLOUD_SKILLS = tuple(
    s
    for p in json.loads((_REPO_ROOT / "plugins/manifest.json").read_text("utf-8"))[
        "plugins"
    ]
    for s in p["skills"]
)
CLOUD_MARK = "クラウドセッション"


def _called_tools(text: str) -> set[str]:
    """ToolDef names the text calls: ``name(`` or ``mcp__garmin-db__name``."""
    found = set()
    for d in ALL_DEFS:
        n = re.escape(d.name)
        if re.search(rf"(mcp__garmin-db__{n}\b|\b{n}\()", text):
            found.add(d.name)
    return found


@pytest.mark.unit
@pytest.mark.parametrize("skill", CLOUD_SKILLS)
def test_skills_non_remote_tools_have_cloud_note(skill: str) -> None:
    text = (_REPO_ROOT / ".claude/skills" / skill / "SKILL.md").read_text("utf-8")
    lines = text.splitlines()
    missing = [
        name
        for name in sorted(_called_tools(text) - REMOTE_DEFS_BY_NAME.keys())
        if not any(name in line and CLOUD_MARK in line for line in lines)
    ]
    assert missing == [], (
        f"{skill}: tools outside the remote scope with no cloud-session note "
        f"(a line naming the tool and '{CLOUD_MARK}'): {missing}"
    )


@pytest.mark.unit
def test_called_tools_detects_prefixed_and_bare_calls() -> None:
    text = "ToolSearch(select:mcp__garmin-db__export) then get_acwr(date=x)"
    assert {"export", "get_acwr"} <= _called_tools(text)
    assert "get_run_report" not in _called_tools("see get_run_report docs")
