#!/bin/bash
# Stop hook (#1721): before Claude finishes, run scripts/check.sh.
#
# exit 0 = Claude may stop. exit 2 = Claude must keep working and reads stderr.
# After MAX_TRIES failures in a row in one session, the hook lets Claude stop and
# says so in systemMessage, so a broken or unreachable check cannot loop forever.
#
# The checks themselves live in scripts/check.sh; this hook only decides whether
# Claude may stop. Cloud sessions (CLAUDE_CODE_REMOTE=true) skip it: CI holds the
# gate there, and project threads do not load settings.json anyway.
set -uo pipefail

MAX_TRIES=3
TAIL_LINES=80
TAIL_CHARS=8000

[ "${CLAUDE_CODE_REMOTE:-}" = "true" ] && exit 0

input="$(cat)"

# session_id keeps parallel sessions' counters apart; cwd finds the worktree the
# session is working in (check.sh measures the diff of its own checkout).
read_field() {
  FIELD="$1" python3 -c '
import json, os, sys
try:
    v = json.load(sys.stdin).get(os.environ["FIELD"]) or ""
except Exception:
    v = ""
print(v)
' <<<"$input" 2>/dev/null
}

session_id="$(read_field session_id | tr -d '\n' | tr -c 'A-Za-z0-9_-' '_' | cut -c1-80)"
[ -n "$session_id" ] || session_id="unknown"
cwd="$(read_field cwd)"

root=""
if [ -n "$cwd" ] && [ -d "$cwd" ]; then
  root="$(git -C "$cwd" rev-parse --show-toplevel 2>/dev/null || true)"
fi
if [ -z "$root" ] || [ ! -f "$root/scripts/check.sh" ]; then
  root="${CLAUDE_PROJECT_DIR:-$(pwd)}"
fi
check="$root/scripts/check.sh"

tries_file="${TMPDIR:-/tmp}/claude-check-tries-$session_id"

if [ ! -f "$check" ]; then
  # Nothing to run here (not this repo's checkout); do not block.
  exit 0
fi

out="$(cd "$root" && bash "$check" 2>&1)"
rc=$?

if [ "$rc" -eq 0 ]; then
  rm -f "$tries_file"
  exit 0
fi

tries=0
[ -f "$tries_file" ] && tries="$(cat "$tries_file" 2>/dev/null || echo 0)"
case "$tries" in ''|*[!0-9]*) tries=0 ;; esac
tries=$((tries + 1))

if [ "$tries" -gt "$MAX_TRIES" ]; then
  rm -f "$tries_file"
  MSG="scripts/check.sh が ${MAX_TRIES} 回続けて失敗したため、終了を許可しました。未解決のチェック失敗が残っています。" \
    python3 -c 'import json, os; print(json.dumps({"systemMessage": os.environ["MSG"]}, ensure_ascii=False))'
  exit 0
fi

echo "$tries" >"$tries_file"

{
  echo "scripts/check.sh が失敗しました（${tries}/${MAX_TRIES} 回目）。直してから終えてください。"
  echo "チェック自体が間違っている、または到達できない場合は、回避せずに何が阻んでいるかを書いてください。"
  echo "--- check.sh の失敗要約（無ければ出力の末尾） ---"
  # check.sh ends a failed run with a summary of the failed steps and their error
  # lines; pass that section (from its marker) rather than the raw tail, which can
  # be another step's success log.
  if grep -q '^== check.sh: failure summary' <<<"$out"; then
    printf '%s\n' "$out" | sed -n '/^== check.sh: failure summary/,$p' | head -n "$TAIL_LINES" | head -c "$TAIL_CHARS"
  else
    printf '%s\n' "$out" | tail -n "$TAIL_LINES" | tail -c "$TAIL_CHARS"
  fi
} >&2
exit 2
