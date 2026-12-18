#!/usr/bin/env bash
# Table-driven self-test for the PreToolUse guard hooks (#1048):
#   block-commit-on-main.sh, guard-no-verify.sh, guard-data-deletion.sh, guard-push.sh
# Each hook reads {"tool_input":{"command":...}} on stdin and either exits 0 (pass
# through to the normal permission flow), exits 2 (block), or exits 0 with a
# permissionDecision "ask" JSON on stdout (hand the call to the human, #1704).
# The expected column is 0 / 2 / ask. Hermetic: temp git repos
# stand in for main / feature checkouts; nothing is executed but the hooks.
#
# Usage: bash scripts/tests/test-guard-hooks.sh   (run from repo root)
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
HOOKS="$ROOT/.claude/hooks"
failures=0
fail() { echo "  FAIL: $*" >&2; failures=$((failures + 1)); }

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# Temp repos: one checked out on main, one on a feature branch.
for name in onmain onfeat; do
  git -C "$tmp" init -q -b main "$name"
  git -C "$tmp/$name" -c user.email=t@t -c user.name=t commit -q --allow-empty -m init
done
git -C "$tmp/onfeat" checkout -q -b feat/x

# run_hook HOOK CWD COMMAND → prints "ask" when the hook asks, else its exit code
run_hook() {
  local hook="$1" cwd="$2" cmd="$3" json
  json="$(printf '%s' "$cmd" | python3 -c 'import json,sys; print(json.dumps({"tool_input":{"command":sys.stdin.read()}}))')"
  run_hook_raw "$hook" "$cwd" "$json"
}

# run_hook_raw HOOK CWD STDIN → same, with the raw stdin (for malformed-input cases)
run_hook_raw() {
  local hook="$1" cwd="$2" stdin="$3" out rc
  out="$(cd "$cwd" && printf '%s' "$stdin" | bash "$HOOKS/$hook" 2>/dev/null)"
  rc=$?
  if [ "$rc" -eq 0 ] && printf '%s' "$out" | grep -q '"permissionDecision": "ask"'; then
    echo ask
  else
    echo "$rc"
  fi
}

# Case table: hook | cwd | expected exit | command
# (no double quotes inside commands; keep each case on one line)
cases=(
  # test_block_commit_on_main_blocks_main
  "block-commit-on-main.sh|onmain|2|git commit -m x"
  "block-commit-on-main.sh|onfeat|0|git commit -m x"
  "block-commit-on-main.sh|onmain|0|git status"
  "block-commit-on-main.sh|onfeat|2|git -C $tmp/onmain commit -m x"
  "block-commit-on-main.sh|onmain|0|git -C $tmp/onfeat commit -m x"
  # test_guard_no_verify
  "guard-no-verify.sh|onfeat|ask|git commit --no-verify -m x"
  "guard-no-verify.sh|onfeat|ask|CI_CHECKED=1 git commit --no-verify -m x"
  "guard-no-verify.sh|onfeat|0|git commit -m x"
  "guard-no-verify.sh|onfeat|ask|git -C $tmp/onfeat commit --no-verify -m x"
  # test_guard_data_deletion
  "guard-data-deletion.sh|onfeat|ask|rm -rf data/x"
  "guard-data-deletion.sh|onfeat|ask|rm x.duckdb"
  "guard-data-deletion.sh|onfeat|ask|rm -r result/old"
  "guard-data-deletion.sh|onfeat|ask|uv run python -m garmin_mcp.scripts.regenerate_duckdb --delete-db"
  "guard-data-deletion.sh|onfeat|ask|CONFIRM_DELETE=1 rm -rf data/x"
  "guard-data-deletion.sh|onfeat|0|rm /tmp/x"
  "guard-data-deletion.sh|onfeat|0|ls data/"
  # test_guard_push
  "guard-push.sh|onfeat|ask|git push --force"
  "guard-push.sh|onfeat|ask|git push -f origin feat/x"
  "guard-push.sh|onfeat|0|git push --force-with-lease"
  "guard-push.sh|onfeat|ask|git push origin main"
  "guard-push.sh|onfeat|ask|git push origin HEAD:master"
  "guard-push.sh|onfeat|0|git -C $tmp/onfeat push -u origin feat/x"
  "guard-push.sh|onfeat|ask|ALLOW_PUSH=1 git push --force"
  "guard-push.sh|onfeat|0|git fetch origin main"
  # test_guard_push_global_options (#1304): the canonical -c credential.helper form
  "guard-push.sh|onfeat|ask|git -C $tmp/onfeat -c credential.helper='!f(){ echo x; };f' push -q -u origin main"
  "guard-push.sh|onfeat|ask|git -C $tmp/onfeat -c credential.helper='!f(){ echo x; };f' push --force origin feat/x"
  "guard-push.sh|onfeat|ask|git push origin +feat/x"
  "guard-push.sh|onfeat|0|git -C $tmp/onfeat -c credential.helper='!f(){ echo x; };f' push -q -u origin feat/x"
  # test_guard_push_ignores_quoted_text (#1304): sed / commit text mentioning git push main
  "guard-push.sh|onfeat|0|sed -i 's#git push origin main#x#' f.md"
  "guard-push.sh|onfeat|0|git commit -m 'never git push --force to main'"
  # test_block_commit_global_options (#1304)
  "block-commit-on-main.sh|onfeat|2|git -C $tmp/onmain -c user.name=x commit -m x"
  "block-commit-on-main.sh|onmain|0|echo 'git commit' > notes.txt"
  # test_guard_no_verify_short_flag (#1304)
  "guard-no-verify.sh|onfeat|ask|git commit -n -m x"
  "guard-no-verify.sh|onfeat|ask|git commit -nm x"
  "guard-no-verify.sh|onfeat|0|git commit -m 'add -n option'"
  "guard-no-verify.sh|onfeat|0|git commit -am x"
  # test_guard_bare_python (#1302)
  "guard-bare-python.sh|onfeat|2|python3 x.py"
  "guard-bare-python.sh|onfeat|2|python -c 1"
  "guard-bare-python.sh|onfeat|2|python3.12 x.py"
  "guard-bare-python.sh|onfeat|2|cd /x && python3 y.py"
  "guard-bare-python.sh|onfeat|2|FOO=1 python3 y.py"
  "guard-bare-python.sh|onfeat|2|echo a | python3 -c z"
  "guard-bare-python.sh|onfeat|2|.venv/bin/python x.py"
  "guard-bare-python.sh|onfeat|0|uv run python x.py"
  "guard-bare-python.sh|onfeat|0|uv run --directory /w python -m m"
  "guard-bare-python.sh|onfeat|0|grep python3 f"
  "guard-bare-python.sh|onfeat|0|git commit -m python3-fix"
  "guard-bare-python.sh|onfeat|0|ls pythonic"
  # test_guard_owner_label (#1706): Claude must not approve its own high-risk PR
  "guard-owner-label.sh|onfeat|ask|gh api repos/o/r/issues/1/labels -f 'labels[]=owner-approved'"
  "guard-owner-label.sh|onfeat|ask|gh pr edit 1 --add-label owner-approved"
  "guard-owner-label.sh|onfeat|ask|cd /x && gh api -X DELETE repos/o/r/issues/1/labels/owner-approved"
  "guard-owner-label.sh|onfeat|0|gh api repos/o/r/issues/1/labels -f 'labels[]=bug'"
  "guard-owner-label.sh|onfeat|0|grep -rn owner-approved .github"
  "guard-owner-label.sh|onfeat|0|git commit -m 'gate on owner-approved'"
)

for c in "${cases[@]}"; do
  IFS='|' read -r hook cwd expected cmd <<<"$c"
  got="$(run_hook "$hook" "$tmp/$cwd" "$cmd")"
  if [ "$got" = "$expected" ]; then
    echo "  ok: $hook [$cwd] $expected: $cmd"
  else
    fail "$hook [$cwd] '$cmd': expected $expected, got $got"
  fi
done

# test_malformed_json_fails_closed (#1704): a hook that cannot read its input
# must not wave the call through.
for hook in guard-push.sh guard-data-deletion.sh guard-no-verify.sh guard-owner-label.sh; do
  got="$(run_hook_raw "$hook" "$tmp/onfeat" 'not json')"
  if [ "$got" = "ask" ]; then echo "  ok: test_malformed_json_fails_closed: $hook"
  else fail "test_malformed_json_fails_closed: $hook expected ask, got $got"; fi
done
got="$(run_hook_raw block-commit-on-main.sh "$tmp/onfeat" 'not json')"
if [ "$got" = "2" ]; then echo "  ok: test_malformed_json_fails_closed: block-commit-on-main.sh"
else fail "test_malformed_json_fails_closed: block-commit-on-main.sh expected 2, got $got"; fi

# test_no_self_ack_escape_hatch (#1704): no guard honours an ack the model can type
if grep -nE 'ALLOW_PUSH=1|CONFIRM_DELETE=1|CI_CHECKED=1' "$HOOKS"/guard-*.sh "$HOOKS"/lib-ask.sh; then
  fail "test_no_self_ack_escape_hatch: an ack env var is still honoured"
else
  echo "  ok: test_no_self_ack_escape_hatch"
fi

# test_settings_has_no_readonly_hook — the auto-approve hook is gone (#1048)
if grep -q 'readonly-auto-approve' "$ROOT/.claude/settings.json"; then
  fail "test_settings_has_no_readonly_hook: settings.json still wires readonly-auto-approve"
elif [ -e "$HOOKS/readonly-auto-approve.sh" ]; then
  fail "test_settings_has_no_readonly_hook: hook file still exists"
else
  echo "  ok: test_settings_has_no_readonly_hook"
fi

# test_settings_wires_every_guard_hook — each guard tested above is actually installed
for hook in block-commit-on-main guard-no-verify guard-data-deletion guard-push guard-bare-python guard-owner-label; do
  if grep -q "hooks/$hook.sh" "$ROOT/.claude/settings.json"; then
    echo "  ok: test_settings_wires_every_guard_hook: $hook"
  else
    fail "test_settings_wires_every_guard_hook: $hook not in settings.json"
  fi
done

# test_git_quiet_config_sets_merge_stat (#1307) — SessionStart hook silences merge diffstats
CLAUDE_PROJECT_DIR="$tmp/onfeat" bash "$HOOKS/git-quiet-config.sh"
rc=$?
got="$(git -C "$tmp/onfeat" config --get merge.stat || true)"
if [ "$rc" -eq 0 ] && [ "$got" = "false" ]; then
  echo "  ok: test_git_quiet_config_sets_merge_stat"
else
  fail "test_git_quiet_config_sets_merge_stat: exit $rc, merge.stat='$got'"
fi
mkdir -p "$tmp/norepo"
if CLAUDE_PROJECT_DIR="$tmp/norepo" GIT_CEILING_DIRECTORIES="$tmp" bash "$HOOKS/git-quiet-config.sh"; then
  echo "  ok: test_git_quiet_config_noop_outside_repo"
else
  fail "test_git_quiet_config_noop_outside_repo: non-zero exit"
fi
if grep -q '"SessionStart"' "$ROOT/.claude/settings.json" && grep -q 'hooks/git-quiet-config.sh' "$ROOT/.claude/settings.json"; then
  echo "  ok: test_settings_wires_git_quiet_config"
else
  fail "test_settings_wires_git_quiet_config: SessionStart hook not in settings.json"
fi

# test_settings_wires_stop_hook (#1721) — Stop runs on-stop.sh within the 10-minute limit
if python3 -c '
import json, sys
d = json.load(open(sys.argv[1]))
hs = [h for e in d["hooks"].get("Stop", []) for h in e.get("hooks", [])]
ok = any("hooks/on-stop.sh" in h["command"] and 0 < h.get("timeout", 0) <= 600 for h in hs)
sys.exit(0 if ok else 1)
' "$ROOT/.claude/settings.json"; then
  echo "  ok: test_settings_wires_stop_hook"
else
  fail "test_settings_wires_stop_hook: on-stop.sh not wired under Stop with timeout <= 600"
fi

if [ "$failures" -ne 0 ]; then
  echo "test-guard-hooks: $failures failure(s)" >&2
  exit 1
fi
echo "All guard-hook tests passed"
