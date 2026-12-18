"""Guards for the dev flow rules (#1746).

- The retired dev machinery (/implement, implement-tier.js, validation-agent,
  the L1-L3 Validation Level, the two long rule files) is not referenced from
  rules, skills or CLAUDE.md.
- Every ``scripts/...`` path that ``dev-flow.md`` names as a step exists, so a
  rename does not leave the flow pointing at nothing (carried over from #1046).
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

_REPO_ROOT = Path(__file__).resolve().parents[4]
_DEV_FLOW = _REPO_ROOT / ".claude" / "rules" / "dev" / "dev-flow.md"

_RETIRED = (
    "implement-tier",
    "validation-agent",
    "Validation Level",
    "implementation-workflow.md",
    "worktree-validation-protocol.md",
    "/implement ",
    "/implement`",
    "— {Level}",
)


def _scanned_files() -> list[Path]:
    files = [_REPO_ROOT / "CLAUDE.md"]
    for sub in ("rules", "skills", "agents"):
        files.extend(sorted((_REPO_ROOT / ".claude" / sub).rglob("*.md")))
    return files


@pytest.mark.unit
def test_no_reference_to_removed_dev_machinery() -> None:
    hits = [
        f"{path.relative_to(_REPO_ROOT)}: {phrase}"
        for path in _scanned_files()
        for phrase in _RETIRED
        if phrase in path.read_text(encoding="utf-8")
    ]
    assert hits == []


@pytest.mark.unit
def test_dev_flow_scripts_exist() -> None:
    text = _DEV_FLOW.read_text(encoding="utf-8")
    named = set(re.findall(r"scripts/[\w./-]+\.(?:sh|py|mjs)", text))
    assert named, "dev-flow.md should name the scripts its steps run"
    missing = sorted(p for p in named if not (_REPO_ROOT / p).exists())
    assert missing == []


@pytest.mark.unit
def test_dev_rules_budget_lists_every_dev_rule() -> None:
    """rule_budget's dev_rules layer covers every file under .claude/rules/dev/ (#1749)."""
    budget = json.loads(
        (_REPO_ROOT / ".claude" / "rule-budget.json").read_text(encoding="utf-8")
    )
    listed = set(budget["layers"]["dev_rules"]["paths"])
    on_disk = {
        str(p.relative_to(_REPO_ROOT))
        for p in (_REPO_ROOT / ".claude" / "rules" / "dev").glob("*.md")
    }
    assert listed == on_disk
