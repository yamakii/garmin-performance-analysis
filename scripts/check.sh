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
# CHECK_SH_TIMEOUT (seconds, default 540) bounds each step.
# CHECK_SH_FILES (newline-separated) replaces change detection, for tests.
# CHECK_SH_STUB_DIR runs <dir>/<first word of step>.sh instead of each check, for tests.
#
# On failure the output ends with a summary: one line naming the failed steps,
# then each failed step's error lines and last lines.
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
  if [ -n "${CHECK_SH_STUB_DIR:-}" ]; then
    # Tests: run a stub per step instead of the real check.
    bash "$CHECK_SH_STUB_DIR/${1%% *}.sh"
    return
  fi
  case "$1" in
    "ci-check --unit-only") bash "$ROOT/scripts/ci-check.sh" --unit-only ;;
    "check-claude-scripts") (cd "$ROOT" && bash scripts/check-claude-scripts.sh) ;;
    "docs-guard") uv run --directory "$ROOT/packages/garmin-mcp-server" pytest tests/docs -n 0 -q ;;
  esac
}

# Lines that usually name the cause: linters' rule codes and locations, pytest
# FAILED/Error lines, and our own scripts' FAIL lines.
ERROR_PATTERN='(FAIL|FAILED|ERROR|Error|error:|^[A-Z]{1,3}[0-9]{3,4} |--> |would reformat|Traceback)'

export -f run_step
export ROOT
logs="$(mktemp -d)"
trap 'rm -rf "$logs"' EXIT
failed_steps=()
i=0
for s in "${steps[@]}"; do
  i=$((i + 1))
  echo "== check.sh: $s"
  timeout "${CHECK_SH_TIMEOUT:-540}" bash -c 'run_step "$1"' _ "$s" 2>&1 | tee "$logs/$i.log"
  rc=${PIPESTATUS[0]}
  if [ "$rc" -eq 124 ]; then
    echo "check.sh: '$s' timed out after ${CHECK_SH_TIMEOUT:-540}s (move slow checks to CI)" | tee -a "$logs/$i.log" >&2
    failed_steps+=("$i|$s|timed out")
  elif [ "$rc" -ne 0 ]; then
    echo "check.sh: '$s' failed (exit $rc)" >&2
    failed_steps+=("$i|$s|exit $rc")
  fi
done

if [ ${#failed_steps[@]} -eq 0 ]; then
  echo "check.sh: all checks passed"
  exit 0
fi

# Failure summary last, so a reader of only the tail (the Stop hook) sees which
# step failed and why, even when a later step printed a long success log.
echo "== check.sh: failure summary"
names=""
for entry in "${failed_steps[@]}"; do IFS='|' read -r _ name _ <<<"$entry"; names="$names${names:+, }$name"; done
echo "check.sh: FAILED: $names"
for entry in "${failed_steps[@]}"; do
  IFS='|' read -r n name why <<<"$entry"
  echo "-- FAILED step: $name ($why)"
  errs="$(grep -E "$ERROR_PATTERN" "$logs/$n.log" | head -n 25)"
  if [ -n "$errs" ]; then
    echo "   error lines:"
    printf '%s\n' "$errs"
  fi
  echo "   last lines:"
  tail -n 15 "$logs/$n.log"
done
exit 1
