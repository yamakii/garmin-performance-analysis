#!/usr/bin/env bash
set -euo pipefail

# Resolve the repo root regardless of the cwd we were spawned with, so the
# server launches correctly under headless / subdirectory contexts (where the
# spawn cwd is not guaranteed to be the repo root). Claude Code injects
# CLAUDE_PROJECT_DIR into a project-scoped MCP server's env; fall back to the
# script's own location when it is absent (e.g. manual invocation).
ROOT="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
cd "$ROOT"

# Garmin credentials. The desktop app spawns this server outside an
# interactive shell, so GARMIN_EMAIL / GARMIN_PASSWORD exported in ~/.zshrc
# never arrive. Read them from the same optional file the remote MCP unit
# loads (EnvironmentFile=-…/garmin.env), so home and cloud share one secret.
# A value already in the environment wins over the file.
CREDS_FILE="${GARMIN_CREDENTIALS_FILE:-$HOME/.config/garmin-remote/garmin.env}"
if [[ -r "$CREDS_FILE" ]]; then
  _pre_email="${GARMIN_EMAIL-}"
  _pre_password="${GARMIN_PASSWORD-}"
  set -a
  # shellcheck disable=SC1090
  . "$CREDS_FILE"
  set +a
  [[ -n "$_pre_email" ]] && export GARMIN_EMAIL="$_pre_email"
  [[ -n "$_pre_password" ]] && export GARMIN_PASSWORD="$_pre_password"
  unset _pre_email _pre_password
fi

# Stable shim: always launch the bundled server package via a single exec.
# Worktree development no longer relies on an override-dir mechanism — code
# under development is validated in subprocess (`uv run --directory <worktree>`)
# rather than swapped into the live launcher. reload_server restarts the worker
# in place; it never reads an override file.
exec uv run --directory packages/garmin-mcp-server garmin-mcp-server
