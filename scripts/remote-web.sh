#!/usr/bin/env bash
# Control the remote garmin-web (the site from a phone via Cloudflare Access).
#
#   scripts/remote-web.sh up       start the remote web user unit
#   scripts/remote-web.sh down     KILL SWITCH: stop it; the public hostname then fails (502)
#   scripts/remote-web.sh restart  after merging web code (rebuild the frontend first)
#   scripts/remote-web.sh status   unit, tunnel service, and a local auth probe
#
# The local garmin-web (127.0.0.1:8765) is a separate process and is never touched.
# The tunnel (cloudflared) is a system service shared with the remote MCP;
# stopping it needs sudo and cuts both, so this script only prints that command.
# Setup: docs/remote-web.md and deploy/remote/*.example.
set -euo pipefail

UNIT="garmin-web-remote"
TUNNEL_UNIT="cloudflared"
ENV_FILE="${GARMIN_WEB_REMOTE_ENV_FILE:-$HOME/.config/garmin-remote/web.env}"

port() {
  local p=""
  if [[ -r "$ENV_FILE" ]]; then
    p=$(grep -E '^GARMIN_WEB_REMOTE_PORT=' "$ENV_FILE" | tail -n 1 | cut -d= -f2 || true)
  fi
  echo "${p:-8767}"
}

probe() {
  # No Access JWT -> a healthy server answers 401; 000 = nothing listening.
  curl -s -o /dev/null -m 5 -w '%{http_code}' "http://127.0.0.1:$(port)/" || true
}

status() {
  echo "remote web unit : $(systemctl --user is-active "$UNIT" 2>/dev/null || true)"
  echo "tunnel service  : $(systemctl is-active "$TUNNEL_UNIT" 2>/dev/null || true)"
  local code
  code=$(probe)
  case "$code" in
    401) echo "local probe     : 401 (listening, rejects requests without Access JWT)" ;;
    000) echo "local probe     : not listening" ;;
    *) echo "local probe     : $code (UNEXPECTED: expected 401)"; return 1 ;;
  esac
}

case "${1:-status}" in
  up)
    systemctl --user start "$UNIT"
    status
    if ! systemctl is-active -q "$TUNNEL_UNIT"; then
      echo "tunnel is down; start it with: sudo systemctl start $TUNNEL_UNIT"
    fi
    ;;
  down)
    systemctl --user stop "$UNIT"
    status || true
    echo "remote web is cut. The tunnel also serves the remote MCP;"
    echo "to stop both: sudo systemctl stop $TUNNEL_UNIT"
    ;;
  restart)
    systemctl --user restart "$UNIT"
    status
    ;;
  status)
    status
    ;;
  *)
    echo "usage: $0 {up|down|restart|status}" >&2
    exit 2
    ;;
esac
