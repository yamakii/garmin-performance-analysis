#!/usr/bin/env bash
# Self-test for the Stop hook .claude/hooks/on-stop.sh (#1721). scripts/check.sh is
# replaced by a stub in a temp project dir, so no real check runs.
# Usage: bash scripts/tests/test-on-stop-hook.sh   (run from repo root)
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
HOOK="$ROOT/.claude/hooks/on-stop.sh"
failures=0
fail() { echo "  FAIL: $*" >&2; failures=$((failures + 1)); }

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
proj="$tmp/proj"
mkdir -p "$proj/scripts"
export TMPDIR="$tmp"

# stub_check RC — check.sh prints a marker, records that it ran, and exits RC
stub_check() {
  cat >"$proj/scripts/check.sh" <<STUB
#!/bin/bash
echo ran >>"$tmp/ran"
echo "STUB-OUTPUT rc=$1"
exit $1
STUB
}

# run_hook SESSION [ENV...] — prints stdout, stderr to $tmp/err, sets rc
run_hook() {
  local sid="$1"; shift
  out="$(printf '{"session_id":"%s","cwd":"%s","stop_hook_active":false}' "$sid" "$tmp/nogit" \
    | env CLAUDE_PROJECT_DIR="$proj" CLAUDE_CODE_REMOTE= "$@" bash "$HOOK" 2>"$tmp/err")"
  rc=$?
}

# test_stop_passes_when_check_passes
stub_check 0
echo 2 >"$tmp/claude-check-tries-s-pass"
run_hook s-pass
if [ "$rc" -eq 0 ] && [ ! -f "$tmp/claude-check-tries-s-pass" ]; then echo "  ok: test_stop_passes_when_check_passes"
else fail "test_stop_passes_when_check_passes: rc=$rc"; fi

# test_stop_blocks_when_check_fails
stub_check 1
run_hook s-fail
if [ "$rc" -eq 2 ] && grep -q "STUB-OUTPUT rc=1" "$tmp/err" && grep -q "1/3" "$tmp/err"; then
  echo "  ok: test_stop_blocks_when_check_fails"
else fail "test_stop_blocks_when_check_fails: rc=$rc err=$(cat "$tmp/err")"; fi

# test_stop_gives_up_after_three
stub_check 1
codes=""
for _ in 1 2 3 4; do run_hook s-giveup; codes="$codes$rc"; done
if [ "$codes" = "2220" ] && grep -q '"systemMessage"' <<<"$out" && [ ! -f "$tmp/claude-check-tries-s-giveup" ]; then
  echo "  ok: test_stop_gives_up_after_three"
else fail "test_stop_gives_up_after_three: codes=$codes out=$out"; fi

# test_stop_skips_in_cloud
stub_check 1
rm -f "$tmp/ran"
run_hook s-cloud CLAUDE_CODE_REMOTE=true
if [ "$rc" -eq 0 ] && [ ! -f "$tmp/ran" ]; then echo "  ok: test_stop_skips_in_cloud"
else fail "test_stop_skips_in_cloud: rc=$rc"; fi

# test_tries_are_per_session
stub_check 1
run_hook s-a; run_hook s-a; run_hook s-b
if [ "$(cat "$tmp/claude-check-tries-s-b")" = "1" ] && [ "$(cat "$tmp/claude-check-tries-s-a")" = "2" ]; then
  echo "  ok: test_tries_are_per_session"
else fail "test_tries_are_per_session"; fi

# test_stop_uses_session_worktree — cwd inside another checkout runs that checkout's check.sh
wt="$tmp/wt"
mkdir -p "$wt/scripts"
git -C "$wt" init -q
printf '#!/bin/bash\necho WORKTREE-CHECK\nexit 1\n' >"$wt/scripts/check.sh"
stub_check 0
out="$(printf '{"session_id":"s-wt","cwd":"%s"}' "$wt" \
  | env CLAUDE_PROJECT_DIR="$proj" CLAUDE_CODE_REMOTE= bash "$HOOK" 2>"$tmp/err")"; rc=$?
if [ "$rc" -eq 2 ] && grep -q "WORKTREE-CHECK" "$tmp/err"; then echo "  ok: test_stop_uses_session_worktree"
else fail "test_stop_uses_session_worktree: rc=$rc"; fi

# test_stop_malformed_input_still_checks — bad JSON falls back to the project dir
stub_check 1
out="$(echo 'not json' | env CLAUDE_PROJECT_DIR="$proj" CLAUDE_CODE_REMOTE= bash "$HOOK" 2>"$tmp/err")"; rc=$?
if [ "$rc" -eq 2 ]; then echo "  ok: test_stop_malformed_input_still_checks"
else fail "test_stop_malformed_input_still_checks: rc=$rc"; fi

# test_stop_passes_failure_summary_not_tail — a long success log after the failure
# must not push the cause out of what Claude reads
cat >"$proj/scripts/check.sh" <<'STUB'
#!/bin/bash
echo "== check.sh: ci-check --unit-only"
echo "x.py:1:8: F401 unused"
echo "== check.sh: check-claude-scripts"
for i in $(seq 1 300); do echo "ok (hook): $i"; done
echo "== check.sh: failure summary"
echo "check.sh: FAILED: ci-check --unit-only"
echo "x.py:1:8: F401 unused"
exit 1
STUB
run_hook s-summary
if [ "$rc" -eq 2 ] && grep -q "FAILED: ci-check --unit-only" "$tmp/err" && grep -q F401 "$tmp/err" \
  && ! grep -q "ok (hook): 300" "$tmp/err"; then
  echo "  ok: test_stop_passes_failure_summary_not_tail"
else fail "test_stop_passes_failure_summary_not_tail: rc=$rc"; fi

if [ "$failures" -ne 0 ]; then echo "test-on-stop-hook: $failures failure(s)" >&2; exit 1; fi
echo "All on-stop hook tests passed"
