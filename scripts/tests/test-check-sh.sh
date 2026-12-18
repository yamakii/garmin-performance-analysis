#!/usr/bin/env bash
# Self-test for scripts/check.sh step selection (#1720). Uses --plan-only with
# CHECK_SH_FILES, so no check actually runs.
# Usage: bash scripts/tests/test-check-sh.sh   (run from repo root)
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
CHECK="$ROOT/scripts/check.sh"
failures=0

plan() { CHECK_SH_FILES="$1" bash "$CHECK" --plan-only; }

expect() { # expect NAME FILES EXPECTED_OUTPUT
  local got
  got="$(plan "$2")"
  if [ "$got" = "$3" ]; then echo "  ok: $1"
  else echo "  FAIL: $1: expected [$3], got [$got]" >&2; failures=$((failures + 1)); fi
}

expect test_plan_packages_change_runs_unit_ci "packages/garmin-mcp-server/src/x.py" "ci-check --unit-only"
expect test_plan_claude_change_runs_script_checks ".claude/hooks/a.sh" "check-claude-scripts
docs-guard"
expect test_plan_docs_only_runs_doc_guard "docs/x.md" "docs-guard"
expect test_plan_no_diff_runs_nothing "" ""
expect test_plan_mixed_change "packages/a.py
scripts/check.sh
docs/x.md" "ci-check --unit-only
check-claude-scripts"
expect test_plan_claude_md_runs_script_and_doc_checks ".claude/rules/a.md" "check-claude-scripts
docs-guard"

bash "$CHECK" --nope >/dev/null 2>&1
if [ $? -eq 2 ]; then echo "  ok: test_bad_flag_exit_2"
else echo "  FAIL: test_bad_flag_exit_2" >&2; failures=$((failures + 1)); fi

out="$(CHECK_SH_FILES="" bash "$CHECK")"; rc=$?
if [ "$rc" -eq 0 ] && grep -q "nothing to check" <<<"$out"; then echo "  ok: test_no_diff_exit_0"
else echo "  FAIL: test_no_diff_exit_0 (rc=$rc)" >&2; failures=$((failures + 1)); fi

if [ "$failures" -ne 0 ]; then echo "test-check-sh: $failures failure(s)" >&2; exit 1; fi
echo "All check.sh tests passed"
