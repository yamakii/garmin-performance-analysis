"""The coach plugin follows the skills it is built from (#1755).

`scripts/build-plugins.py` builds `plugins/<name>/` and
`.claude-plugin/marketplace.json` from `.claude/skills/` and
`plugins/manifest.json`. claude.ai chat and Claude Duet sync the built copy
from main, so a skill added, removed or edited without a rebuild would silently
not reach them. These tests make that a failure.
"""

from __future__ import annotations

import importlib.util
import json
import re
import sys
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

# tests/docs/<this> -> packages/garmin-mcp-server -> packages -> repo root
_REPO_ROOT = Path(__file__).resolve().parents[4]


def _load_builder() -> ModuleType:
    path = _REPO_ROOT / "scripts" / "build-plugins.py"
    spec = importlib.util.spec_from_file_location("build_plugins", path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules["build_plugins"] = mod
    spec.loader.exec_module(mod)
    return mod


build_plugins = _load_builder()


def _manifest() -> dict[str, Any]:
    manifest: dict[str, Any] = build_plugins.load_manifest(_REPO_ROOT)
    return manifest


def _write(root: Path, rel: str, text: str) -> None:
    p = root / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text, encoding="utf-8")


def _mini_repo(tmp_path: Path, skill_text: str) -> Path:
    _write(tmp_path, ".claude/skills/coach/SKILL.md", skill_text)
    _write(
        tmp_path,
        ".claude/rules/analysis/analysis-standards.md",
        "# AS\nsee `.claude/rules/x.md`\n",
    )
    _write(tmp_path, ".claude/rules/x.md", "# X\n")
    manifest = {
        "marketplace": {"name": "m", "description": "d", "owner": {"name": "o"}},
        "plugins": [{"name": "p", "description": "pd", "skills": ["coach"]}],
        "not_distributed": [],
    }
    _write(tmp_path, "plugins/manifest.json", json.dumps(manifest))
    return tmp_path


@pytest.mark.unit
def test_every_skill_is_classified() -> None:
    """Each .claude/skills/ dir is in exactly one plugin or in not_distributed."""
    m = _manifest()
    listed = [s for p in m["plugins"] for s in p["skills"]] + m["not_distributed"]
    on_disk = sorted(
        d.name for d in (_REPO_ROOT / ".claude/skills").iterdir() if d.is_dir()
    )
    assert (
        sorted(listed) == on_disk
    ), "add the skill to a plugin's skills or to not_distributed in plugins/manifest.json"


@pytest.mark.unit
def test_coach_plugin_is_up_to_date() -> None:
    assert (
        build_plugins.stale_files(_REPO_ROOT) == []
    ), "run `uv run python scripts/build-plugins.py` and commit the result"


@pytest.mark.unit
def test_plugin_has_no_repo_paths() -> None:
    """No built file points into .claude/, which chat and Duet do not have."""
    hits = [
        str(f.relative_to(_REPO_ROOT))
        for p in _manifest()["plugins"]
        for f in (_REPO_ROOT / "plugins" / p["name"]).rglob("*.md")
        if re.search(r"\.claude/", f.read_text("utf-8"))
    ]
    assert hits == []


@pytest.mark.unit
def test_marketplace_json_valid() -> None:
    market = json.loads(
        (_REPO_ROOT / ".claude-plugin/marketplace.json").read_text("utf-8")
    )
    assert market["name"] and market["owner"]["name"]
    names = [e["name"] for e in market["plugins"]]
    assert "garmin-coach" in names
    for entry in market["plugins"]:
        assert entry["source"] == f"./plugins/{entry['name']}"
        manifest = (
            _REPO_ROOT / "plugins" / entry["name"] / ".claude-plugin" / "plugin.json"
        )
        plugin = json.loads(manifest.read_text("utf-8"))
        assert plugin["name"] == entry["name"]
        assert "version" not in plugin and "version" not in entry


@pytest.mark.unit
def test_build_bundles_and_rewrites_references(tmp_path: Path) -> None:
    """A rules link becomes references/<name>, transitively, and nothing under .claude/ is left."""
    root = _mini_repo(
        tmp_path, "姿勢は `.claude/rules/analysis/analysis-standards.md` §3\n"
    )
    build_plugins.build(root, root)
    skill = root / "plugins/p/skills/coach"
    assert (skill / "SKILL.md").read_text(
        "utf-8"
    ) == "姿勢は `references/analysis-standards.md` §3\n"
    assert (skill / "references/analysis-standards.md").read_text(
        "utf-8"
    ) == "# AS\nsee `references/x.md`\n"
    assert (skill / "references/x.md").is_file()
    assert build_plugins.stale_files(root) == []


@pytest.mark.unit
def test_build_refuses_unbundled_claude_path(tmp_path: Path) -> None:
    root = _mini_repo(tmp_path, "run `.claude/workflows/x.js`\n")
    with pytest.raises(build_plugins.BuildError, match=r"\.claude/workflows/x\.js"):
        build_plugins.build(root, root)


@pytest.mark.unit
def test_stale_files_reports_hand_edit(tmp_path: Path) -> None:
    root = _mini_repo(tmp_path, "hello\n")
    build_plugins.build(root, root)
    _write(root, "plugins/p/skills/coach/SKILL.md", "edited\n")
    assert build_plugins.stale_files(root) == ["plugins/p/skills/coach/SKILL.md"]
