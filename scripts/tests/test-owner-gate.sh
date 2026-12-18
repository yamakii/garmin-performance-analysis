#!/usr/bin/env bash
# Self-test for scripts/owner-gate.sh (#1705). Hermetic: issue-event fixtures in a temp dir.
# Usage: bash scripts/tests/test-owner-gate.sh   (run from repo root)
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
GATE="$ROOT/scripts/owner-gate.sh"
failures=0
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

ev() { # ev EVENT LABEL ACTOR TIME → one issue event
  printf '{"event":"%s","label":{"name":"%s"},"actor":{"login":"%s"},"created_at":"%s"}' "$1" "$2" "$3" "$4"
}

check() { # check NAME EXPECTED_EXIT JSON
  local name="$1" expected="$2" json="$3" got
  printf '%s' "$json" >"$tmp/$name.json"
  bash "$GATE" "$tmp/$name.json" yamakii >/dev/null 2>&1
  got=$?
  if [ "$got" = "$expected" ]; then echo "  ok: $name"
  else echo "  FAIL: $name expected $expected, got $got" >&2; failures=$((failures + 1)); fi
}

L=owner-approved
check test_owner_label_passes 0 "[$(ev labeled $L yamakii 2026-12-18T10:00:00Z)]"
check test_label_by_other_actor_fails 1 "[$(ev labeled $L claude-bot 2026-12-18T10:00:00Z)]"
check test_unlabeled_after_labeled_fails 1 "[$(ev labeled $L yamakii 2026-12-18T10:00:00Z),$(ev unlabeled $L github-actions 2026-12-18T10:05:00Z)]"
check test_relabel_after_removal_passes 0 "[$(ev labeled $L yamakii 2026-12-18T10:00:00Z),$(ev unlabeled $L github-actions 2026-12-18T10:05:00Z),$(ev labeled $L yamakii 2026-12-18T10:09:00Z)]"
check test_unsorted_events_use_latest 1 "[$(ev unlabeled $L github-actions 2026-12-18T10:05:00Z),$(ev labeled $L yamakii 2026-12-18T10:00:00Z)]"
check test_other_labels_ignored 1 "[$(ev labeled bug yamakii 2026-12-18T10:00:00Z)]"
check test_no_events_fails 1 "[]"
check test_malformed_json_fails 1 "not json"

bash "$GATE" >/dev/null 2>&1
if [ $? -eq 2 ]; then echo "  ok: test_missing_args_is_usage_error"
else echo "  FAIL: test_missing_args_is_usage_error" >&2; failures=$((failures + 1)); fi

if [ "$failures" -ne 0 ]; then echo "test-owner-gate: $failures failure(s)" >&2; exit 1; fi
echo "All owner-gate tests passed"
