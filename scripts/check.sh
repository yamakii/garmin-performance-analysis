#!/bin/bash
# Fast pre-finish check (#1720): the single entry point for "is this done?".
#
# Run by the Stop hook (.claude/hooks/on-stop.sh, #1721) when Claude tries to
# finish, and by hand. It runs only the existing checks that cover what changed,
# so it fits the hook's 10-minute limit; the slow integration suite stays in CI.
#
#   packages/**                    → scripts/ci-check.sh --unit-only
#   .claude/** scripts/** docker/** → scripts/check-claude-scripts.sh
#   docs/** .claude/** *.md         → doc-guard tests (pytest tests/docs), unless ci-check runs it
#   nothing changed                 → nothing to check
#
# Changed files = origin/main...HEAD plus staged, unstaged and untracked files
# (the same union as ci-check.sh, for the same reasons).
#
# Usage: scripts/check.sh [--plan-only] [--base <ref>]
#   --plan-only  print the steps that would run, one per line, and exit 0
# exit 0 = pass, 1 = a check failed or timed out, 2 = bad usage
#
# CHECK_SH_TIMEOUT (seconds, default 540) bounds the whole run.
# CHECK_SH_FILES (newline-separated) replaces change detection, for tests.
set -uo pipefail

PLAN_ONLY=0
BASE_REF=""
while [ $# -gt 0 ]; do
  case "$1" in
    --plan-only) PLAN_ONLY=1 ;;
    --base)
      [ $# -ge 2 ] || { echo "--base needs a ref" >&2; exit 2; }
      BASE_REF="$2"; shift ;;
    *)
      echo "unknown argument: $1" >&2
      echo "usage: check.sh [--plan-only] [--base <ref>]" >&2
      exit 2 ;;
  esac
  shift
done

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ -z "$BASE_REF" ]; then
  for ref in origin/main main; do
    if git -C "$ROOT" rev-parse --verify --quiet "$ref" >/dev/null 2>&1; then
      BASE_REF="$ref"; break
    fi
  done
fi

if [ -n "${CHECK_SH_FILES+x}" ]; then
  CHANGED="$CHECK_SH_FILES"
else
  CHANGED="$({
    [ -n "$BASE_REF" ] && git -C "$ROOT" diff --name-only "$BASE_REF...HEAD"
    git -C "$ROOT" diff --name-only HEAD
    git -C "$ROOT" ls-files --others --exclude-standard
  } 2>/dev/null | sort -u)"
fi

steps=()
if grep -q '^packages/' <<<"$CHANGED"; then
  steps+=("ci-check --unit-only")
fi
if grep -Eq '^(\.claude|scripts|docker)/' <<<"$CHANGED"; then
  steps+=("check-claude-scripts")
fi
# ci-check.sh already runs the doc guard, so docs alone get their own step only
# when no package code changed.
if [ ${#steps[@]} -eq 0 ] || ! grep -q '^packages/' <<<"$CHANGED"; then
  if grep -Eq '(^docs/|^\.claude/|\.md$)' <<<"$CHANGED"; then
    steps+=("docs-guard")
  fi
fi

if [ "$PLAN_ONLY" -eq 1 ]; then
  for s in "${steps[@]+"${steps[@]}"}"; do echo "$s"; done
  exit 0
fi

if [ ${#steps[@]} -eq 0 ]; then
  echo "check.sh: nothing changed against ${BASE_REF:-HEAD}; nothing to check"
  exit 0
fi

run_step() {
  case "$1" in
    "ci-check --unit-only") bash "$ROOT/scripts/ci-check.sh" --unit-only ;;
    "check-claude-scripts") (cd "$ROOT" && bash scripts/check-claude-scripts.sh) ;;
    "docs-guard") uv run --directory "$ROOT/packages/garmin-mcp-server" pytest tests/docs -n 0 -q ;;
  esac
}

export -f run_step
export ROOT
failed=0
for s in "${steps[@]}"; do
  echo "== check.sh: $s"
  timeout "${CHECK_SH_TIMEOUT:-540}" bash -c 'run_step "$1"' _ "$s"
  rc=$?
  if [ "$rc" -eq 124 ]; then
    echo "check.sh: '$s' timed out after ${CHECK_SH_TIMEOUT:-540}s (move slow checks to CI)" >&2
    failed=1
  elif [ "$rc" -ne 0 ]; then
    echo "check.sh: '$s' failed (exit $rc)" >&2
    failed=1
  fi
done

[ "$failed" -eq 0 ] && echo "check.sh: all checks passed"
exit "$failed"
