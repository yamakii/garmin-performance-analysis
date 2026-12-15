#!/usr/bin/env bash
# Control the remote (Claude Code on the web) MCP server and report the tunnel.
#
#   scripts/remote-mcp.sh up       start the remote MCP user unit
#   scripts/remote-mcp.sh down     KILL SWITCH: stop it; every remote call then fails (502)
#   scripts/remote-mcp.sh restart  after merging handler / ingest-path code
#   scripts/remote-mcp.sh status   unit, tunnel service, and a local auth probe
#
# The tunnel (cloudflared) is a system service installed with
# `cloudflared service install`; stopping it needs sudo, so this script only
# prints that command. Stopping the MCP unit alone already cuts remote access.
# Setup: docs/remote-mcp.md and deploy/remote/*.example.
set -euo pipefail

UNIT="garmin-mcp-remote"
TUNNEL_UNIT="cloudflared"
ENV_FILE="${GARMIN_REMOTE_ENV_FILE:-$HOME/.config/garmin-remote/env}"

port() {
  local p=""
  if [[ -r "$ENV_FILE" ]]; then
    p=$(grep -E '^GARMIN_REMOTE_PORT=' "$ENV_FILE" | tail -n 1 | cut -d= -f2 || true)
  fi
  echo "${p:-8766}"
}

probe() {
  # No Access JWT -> a healthy server answers 401; 000 = nothing listening.
  curl -s -o /dev/null -m 5 -w '%{http_code}' -X POST "http://127.0.0.1:$(port)/mcp" || true
}

status() {
  echo "remote MCP unit : $(systemctl --user is-active "$UNIT" 2>/dev/null || true)"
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
    echo "remote access is cut. To also stop the tunnel: sudo systemctl stop $TUNNEL_UNIT"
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
