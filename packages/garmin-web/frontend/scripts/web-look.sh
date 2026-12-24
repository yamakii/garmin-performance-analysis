#!/usr/bin/env bash
# Open every page of the built Web app against three made-up databases
# (docs/maintenance-routines.md, "Web look"). Build the frontend first.
# usage: web-look.sh <empty-output-dir>
set -euo pipefail

out="${1:?usage: web-look.sh <empty-output-dir>}"
web="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
[ -f "$web/frontend/dist/index.html" ] || { echo "build the frontend first" >&2; exit 1; }
export NODE_PATH="${NODE_PATH:-$(npm root -g)}"
server=""
stop() { if [ -n "$server" ]; then kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true; server=""; fi; }
trap stop EXIT

for kind in full sparse empty; do
  uv run --directory "$web" python tests/scenario_db.py --kind "$kind" \
    --output "$out/$kind/database/garmin_performance.duckdb" >"$out/$kind.tsv" 2>"$out/$kind.build.log"
  port="$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')"
  # The environment's own command, not `uv run`: stopping `uv` could leave the server behind.
  bin="$(uv run --directory "$web" python -c 'import sys; print(sys.prefix)')/bin/garmin-web"
  GARMIN_DATA_DIR="$out/$kind" "$bin" --port "$port" >"$out/$kind.server.log" 2>&1 &
  server=$!
  for _ in $(seq 60); do
    kill -0 "$server" 2>/dev/null || { echo "$kind: the server stopped, see $out/$kind.server.log" >&2; exit 1; }
    curl -sf -o /dev/null "http://127.0.0.1:$port/" && break
    sleep 0.5
  done
  echo "== $kind"
  node "$web/frontend/scripts/sweep.mjs" "http://127.0.0.1:$port" "$out/$kind-shots" "$out/$kind.tsv"
  stop
done
