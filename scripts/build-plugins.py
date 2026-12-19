"""Build the plugin marketplace from the repo's own skills (#1755).

`.claude/skills/` and `.claude/rules/` stay the source: local Claude Code reads
them as they are. This script copies the skills listed in `plugins/manifest.json`
into `plugins/<plugin>/skills/`, bundles every `.claude/rules/` or
`.claude/agents/` file a skill points to (and the files those point to) under
the skill's `references/`, rewrites the paths to match, and writes each
plugin's `.claude-plugin/plugin.json` and the root
`.claude-plugin/marketplace.json`.

claude.ai chat and Claude Duet load a plugin skill without a repo clone, so a
path into `.claude/` left in a built file would point at nothing: the build
refuses to finish when one is left.

No `version` is written, so every commit to main is an update for a
marketplace added with "Sync automatically".

Usage (from the repo root):
    uv run python scripts/build-plugins.py           # rebuild in place
    uv run python scripts/build-plugins.py --check   # exit 1 if the build is stale
"""

from __future__ import annotations

import argparse
import filecmp
import json
import re
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = Path("plugins/manifest.json")
MARKETPLACE = Path(".claude-plugin/marketplace.json")
SKILLS_SRC = Path(".claude/skills")

# A path into the instruction files a skill may point to.
_REF = re.compile(r"\.claude/(?:rules|agents)/[A-Za-z0-9_./-]+\.md")
_ANY_CLAUDE_PATH = re.compile(r"\.claude/[A-Za-z0-9_./-]+")


class BuildError(Exception):
    pass


def load_manifest(root: Path) -> dict:
    return json.loads((root / MANIFEST).read_text(encoding="utf-8"))


def _bundle_refs(root: Path, text: str) -> list[str]:
    """Every rules/agents file `text` points to, transitively, in first-seen order."""
    seen: list[str] = []
    queue = list(dict.fromkeys(_REF.findall(text)))
    while queue:
        rel = queue.pop(0)
        if rel in seen:
            continue
        src = root / rel
        if not src.is_file():
            raise BuildError(f"referenced file does not exist: {rel}")
        seen.append(rel)
        queue.extend(
            r for r in _REF.findall(src.read_text(encoding="utf-8")) if r not in seen
        )
    return seen


def _rewrite(text: str, refs: list[str]) -> str:
    for rel in refs:
        text = text.replace(rel, f"references/{Path(rel).name}")
    return text


def _build_skill(root: Path, skill: str, dest: Path) -> None:
    src = root / SKILLS_SRC / skill
    if not (src / "SKILL.md").is_file():
        raise BuildError(f"skill not found: {SKILLS_SRC / skill}/SKILL.md")
    shutil.copytree(src, dest)
    md_files = sorted(dest.rglob("*.md"))
    refs: list[str] = []
    for f in md_files:
        refs += [
            r
            for r in _bundle_refs(root, f.read_text(encoding="utf-8"))
            if r not in refs
        ]
    names = [Path(r).name for r in refs]
    if len(set(names)) != len(names):
        raise BuildError(f"{skill}: two referenced files share a name: {refs}")
    for rel in refs:
        out = dest / "references" / Path(rel).name
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text((root / rel).read_text(encoding="utf-8"), encoding="utf-8")
    for f in sorted(dest.rglob("*.md")):
        text = _rewrite(f.read_text(encoding="utf-8"), refs)
        left = _ANY_CLAUDE_PATH.findall(text)
        if left:
            raise BuildError(
                f"{f.relative_to(dest.parent)}: path into .claude/ that the plugin "
                f"does not carry: {sorted(set(left))}"
            )
        f.write_text(text, encoding="utf-8")


def _dump(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


def build(root: Path, out: Path) -> list[Path]:
    """Write the built plugins and marketplace under `out`; return the paths written."""
    manifest = load_manifest(root)
    written: list[Path] = []
    entries = []
    for plugin in manifest["plugins"]:
        name = plugin["name"]
        pdir = out / "plugins" / name
        if pdir.exists():
            shutil.rmtree(pdir)
        for skill in plugin["skills"]:
            _build_skill(root, skill, pdir / "skills" / skill)
        _dump(
            pdir / ".claude-plugin" / "plugin.json",
            {
                "name": name,
                "description": plugin["description"],
                "author": manifest["marketplace"]["owner"],
            },
        )
        written.append(pdir)
        entries.append(
            {
                "name": name,
                "source": f"./plugins/{name}",
                "description": plugin["description"],
            }
        )
    _dump(
        out / MARKETPLACE,
        {
            "name": manifest["marketplace"]["name"],
            "description": manifest["marketplace"]["description"],
            "owner": manifest["marketplace"]["owner"],
            "plugins": entries,
        },
    )
    written.append(out / MARKETPLACE)
    return written


def _tree(path: Path) -> dict[str, Path]:
    if path.is_file():
        return {"": path}
    return {str(p.relative_to(path)): p for p in sorted(path.rglob("*")) if p.is_file()}


def stale_files(root: Path) -> list[str]:
    """Paths whose committed content differs from a fresh build (empty = up to date)."""
    manifest = load_manifest(root)
    with tempfile.TemporaryDirectory() as tmp:
        fresh = Path(tmp)
        build(root, fresh)
        targets = [Path("plugins") / p["name"] for p in manifest["plugins"]] + [
            MARKETPLACE
        ]
        # A plugin dir that is committed but no longer in the manifest is stale too.
        listed = {p["name"] for p in manifest["plugins"]}
        if (root / "plugins").is_dir():
            targets += [
                d.relative_to(root)
                for d in (root / "plugins").iterdir()
                if d.is_dir() and d.name not in listed
            ]
        diffs: list[str] = []
        for rel in targets:
            have, want = _tree(root / rel), _tree(fresh / rel)
            for key in sorted(set(have) | set(want)):
                shown = str(rel / key) if key else str(rel)
                if (
                    key not in have
                    or key not in want
                    or not filecmp.cmp(have[key], want[key], shallow=False)
                ):
                    diffs.append(shown)
        return diffs


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument(
        "--check", action="store_true", help="fail if the committed build is stale"
    )
    args = ap.parse_args(argv)
    try:
        if args.check:
            diffs = stale_files(ROOT)
            if diffs:
                print(
                    "plugin build is stale; run `uv run python scripts/build-plugins.py`:"
                )
                print("\n".join(f"  {d}" for d in diffs))
                return 1
            print("plugin build is up to date")
            return 0
        for path in build(ROOT, ROOT):
            print(f"wrote {path.relative_to(ROOT)}")
    except BuildError as e:
        print(f"build failed: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
