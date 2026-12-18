#!/usr/bin/env bash
# Self-test for the permissions.deny entries in .claude/settings.json (#1710).
# The deny list keeps Claude from reading credentials and from rewriting what
# decides a change passes (hooks, settings, CI, ci-check, owner-gate, acceptance tests), and from
# running git commands that discard work (#1741). Dropping
# an entry is a weaker gate, so this fails when a required one goes missing.
#
# Usage: bash scripts/tests/test-settings-deny.sh [settings.json]   (run from repo root)
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

# check_deny FILE → exit 0 when every required entry is present; prints the missing ones
check_deny() {
  python3 - "$1" <<'PY'
import json, sys
REQUIRED = [
    "Read(/.env)", "Read(**/.env)", "Read(~/.garth/**)",
    "Edit(/.claude/hooks/**)", "Edit(/.claude/settings.json)", "Edit(/.claude/settings.local.json)",
    "Edit(/.github/workflows/**)", "Edit(/.github/CODEOWNERS)",
    "Edit(/scripts/ci-check.sh)", "Edit(/scripts/owner-gate.sh)",
    "Edit(/packages/garmin-mcp-server/tests/acceptance/**)",
    # git commands whose effect cannot be taken back (discarded work)
    "Bash(git * --hard*)", "Bash(git checkout -- *)", "Bash(git checkout .)",
    "Bash(git clean *)", "Bash(git stash *)", "Bash(git restore *)",
]
try:
    deny = json.load(open(sys.argv[1])).get("permissions", {}).get("deny", [])
except Exception as e:
    print(f"cannot read {sys.argv[1]}: {e}")
    sys.exit(1)
missing = [r for r in REQUIRED if r not in deny]
for r in missing:
    print(f"missing deny entry: {r}")
# .env.example documents the variables and must stay readable
if any(r in deny for r in ("Read(**/.env.*)", "Read(/.env.example)", "Read(**/.env.example)")):
    print("deny blocks .env.example")
    missing.append(".env.example")
sys.exit(1 if missing else 0)
PY
}

if [ $# -ge 1 ]; then check_deny "$1"; exit $?; fi

failures=0
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# test_settings_has_required_deny_entries
if check_deny "$ROOT/.claude/settings.json" >/dev/null; then
  echo "  ok: test_settings_has_required_deny_entries"
else
  check_deny "$ROOT/.claude/settings.json" >&2
  echo "  FAIL: test_settings_has_required_deny_entries" >&2; failures=$((failures + 1))
fi

# test_missing_entry_fails
python3 - "$ROOT/.claude/settings.json" "$tmp/drop.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
d["permissions"]["deny"].remove("Edit(/.claude/hooks/**)")
json.dump(d, open(sys.argv[2], "w"))
PY
out="$(check_deny "$tmp/drop.json")"; rc=$?
if [ "$rc" -eq 1 ] && printf '%s' "$out" | grep -q 'Edit(/.claude/hooks/\*\*)'; then
  echo "  ok: test_missing_entry_fails"
else
  echo "  FAIL: test_missing_entry_fails (rc=$rc, out=$out)" >&2; failures=$((failures + 1))
fi

# test_env_example_stays_readable
python3 - "$ROOT/.claude/settings.json" "$tmp/example.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
d["permissions"]["deny"].append("Read(**/.env.*)")
json.dump(d, open(sys.argv[2], "w"))
PY
if ! check_deny "$tmp/example.json" >/dev/null; then
  echo "  ok: test_env_example_stays_readable"
else
  echo "  FAIL: test_env_example_stays_readable" >&2; failures=$((failures + 1))
fi

if [ "$failures" -ne 0 ]; then echo "test-settings-deny: $failures failure(s)" >&2; exit 1; fi
echo "All settings-deny tests passed"
