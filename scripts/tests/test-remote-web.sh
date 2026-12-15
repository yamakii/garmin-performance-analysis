#!/usr/bin/env bash
# Self-test for scripts/remote-web.sh.
#
# Hermetic: `systemctl` and `curl` are PATH shims. The systemctl shim records
# every call and keeps the user unit's state in a file; the curl shim answers
# 401 while that unit is "active" and 000 otherwise, like the real server.
#
# Usage: bash scripts/tests/test-remote-web.sh   (run from repo root)
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
CTL="$SCRIPT_DIR/remote-web.sh"

failures=0
fail() { echo "  FAIL: $*" >&2; failures=$((failures + 1)); }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
BIN="$TMP/bin"
mkdir -p "$BIN"
export SHIM_STATE="$TMP/unit-state" SHIM_LOG="$TMP/calls"
echo inactive >"$SHIM_STATE"
: >"$SHIM_LOG"

cat >"$BIN/systemctl" <<'EOF'
#!/usr/bin/env bash
echo "systemctl $*" >>"$SHIM_LOG"
if [ "$1" = "--user" ]; then
  case "$2" in
    start|restart) echo active >"$SHIM_STATE" ;;
    stop) echo inactive >"$SHIM_STATE" ;;
    is-active) s=$(cat "$SHIM_STATE"); echo "$s"; [ "$s" = active ] ;;
  esac
else
  # system tunnel service: report active
  [ "$1" = "is-active" ] && { [ "$2" = "-q" ] || echo active; }
  exit 0
fi
EOF
cat >"$BIN/curl" <<'EOF'
#!/usr/bin/env bash
if [ "$(cat "$SHIM_STATE")" = active ]; then printf 401; else printf 000; fi
EOF
chmod +x "$BIN/systemctl" "$BIN/curl"
export PATH="$BIN:$PATH"
export GARMIN_WEB_REMOTE_ENV_FILE="$TMP/no-env-file"

out=$(bash "$CTL" up 2>&1) || fail "up exited non-zero: $out"
grep -q "remote web unit : active" <<<"$out" || fail "up: unit not active: $out"
grep -q "local probe     : 401" <<<"$out" || fail "up: probe not 401: $out"

out=$(bash "$CTL" down 2>&1) || fail "down exited non-zero: $out"
grep -q "remote web unit : inactive" <<<"$out" || fail "down: unit still active: $out"
grep -q "not listening" <<<"$out" || fail "down: probe still answering: $out"
grep -q "sudo systemctl stop cloudflared" <<<"$out" || fail "down: no tunnel hint: $out"
grep -q "systemctl --user stop garmin-web-remote" "$SHIM_LOG" || fail "down did not stop the unit"
if grep -qE "^systemctl (start|stop|restart) cloudflared" "$SHIM_LOG"; then
  fail "script must never change the system tunnel service"
fi

bash "$CTL" bogus >/dev/null 2>&1
[ $? -eq 2 ] || fail "unknown subcommand should exit 2"

if [ "$failures" -eq 0 ]; then
  echo "test-remote-web: all cases passed"
  exit 0
fi
exit 1
