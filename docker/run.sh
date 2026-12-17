#!/usr/bin/env bash
#
# Build and launch the Claude Code sandbox container for this project.
#
# Docker is the trust boundary. Inside the container you may run Claude Code with
# dangerouslyDisableSandbox: capabilities are dropped, the writable scope is the
# mounted repo + data/, and init-firewall.sh restricts egress to an allowlist.
#
# Usage:
#   docker/run.sh            # build (if needed) + open an interactive shell, then run `claude`
#   docker/run.sh claude     # build + launch claude directly
#   NO_BUILD=1 docker/run.sh # skip the build step (reuse the existing image)
set -euo pipefail

IMAGE="garmin-claude-sandbox"
CONTAINER="garmin-claude"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

command -v docker >/dev/null 2>&1 || { echo "ERROR: docker not found on PATH" >&2; exit 1; }

# shellcheck source=lib/claude-version.sh
. "$SCRIPT_DIR/lib/claude-version.sh"

ENV_FILE="$REPO_ROOT/.env"
if [ ! -f "$ENV_FILE" ]; then
    echo "INFO: $ENV_FILE not found — relying on host OS env vars for credentials." >&2
    ENV_FILE=""
fi

# ---- build ----
# `latest` is resolved to a concrete version BEFORE the build (docker/lib/claude-version.sh):
# the Dockerfile installs the CLI in one `npm install -g ...@<version>` layer, so as long as
# the build-arg value stayed the literal `latest` docker reused that cached layer and the
# image never picked up a new release (#1346). The resolved value changes exactly when a new
# version is published, so a plain rebuild updates and an up-to-date rebuild still hits the
# cache. Pin instead with `CLAUDE_CODE_VERSION=2.1.193 docker/run.sh` (passed through as-is).
if [ "${NO_BUILD:-0}" != "1" ]; then
    if claude_version="$(claude_version_resolve "${CLAUDE_CODE_VERSION:-latest}")"; then
        echo "▶ Claude Code version: $claude_version"
    else
        echo "WARN: could not reach the npm registry — building with '$claude_version', which" >&2
        echo "      reuses the cached install layer, so Claude Code may stay at the version" >&2
        echo "      already in the image. Retry with network, or pin CLAUDE_CODE_VERSION." >&2
    fi
    echo "▶ Building $IMAGE (context: $SCRIPT_DIR) ..."
    docker build \
        --build-arg "USER_UID=$(id -u)" \
        --build-arg "USER_GID=$(id -g)" \
        --build-arg "CLAUDE_CODE_VERSION=$claude_version" \
        -t "$IMAGE" \
        "$SCRIPT_DIR"
fi

# ---- mounts ----
# The container's ~/.claude is a DEDICATED host directory (NOT the host's own
# ~/.claude), so its sessions/history/auth persist on the host across runs while
# staying isolated from a live host Claude session. A directory bind mount (vs a
# named volume + single-file cred mount) also lets Claude Code's atomic OAuth
# token refresh persist — log in once inside the container and it sticks.
# Override the location with CLAUDE_DOCKER_HOME.
CLAUDE_DOCKER_HOME="${CLAUDE_DOCKER_HOME:-$HOME/.claude-docker}"
mkdir -p "$CLAUDE_DOCKER_HOME"
if [ ! -f "$CLAUDE_DOCKER_HOME/.credentials.json" ]; then
    echo "INFO: first run — log in to Claude once inside the container; it persists" >&2
    echo "      in $CLAUDE_DOCKER_HOME for subsequent runs." >&2
fi
# The uv cache lives in a docker NAMED volume so a re-created container rebuilds
# its venvs from local wheels in seconds instead of re-downloading ~200 MB — a
# cold download overran the 30 s MCP connect timeout (#1452). Only the cache
# persists; the venvs under /home/claude/uv-venvs stay ephemeral so they never
# drift from a rebuilt image. Override the name with UV_CACHE_VOLUME.
UV_CACHE_VOLUME="${UV_CACHE_VOLUME:-garmin-uv-cache}"
mounts=(
    -v "$REPO_ROOT:/workspace"
    -v "$CLAUDE_DOCKER_HOME:/home/claude/.claude"
    -v "$UV_CACHE_VOLUME:/home/claude/.cache/uv"
)

# Load .env (if present) so its GARMIN_* values feed the resolution below.
# Inherited host OS env vars stay set unless .env overrides them.
if [ -n "$ENV_FILE" ]; then
    # shellcheck disable=SC1090
    set -a; . "$ENV_FILE" 2>/dev/null || true; set +a
fi

env_args=()
[ -n "$ENV_FILE" ] && env_args+=( --env-file "$ENV_FILE" )

# Map a host dir to its container path. Inside-repo dirs are already bind-mounted
# at /workspace; outside-repo dirs get mounted at the same absolute path. Result
# in CONTAINER_PATH (no $(...) — mounts+= must mutate the parent shell's array).
CONTAINER_PATH=""
resolve_dir() {
    local abs rel
    abs="$(cd "$1" && pwd)"
    case "$abs/" in
        "$REPO_ROOT"/*)
            rel="${abs#"$REPO_ROOT"}"                  # "" or "/sub/dir"
            CONTAINER_PATH="/workspace${rel}"
            ;;
        *)
            mounts+=( -v "$abs:$abs" )
            CONTAINER_PATH="$abs"
            ;;
    esac
}

# Data/result dirs: mount (if outside the repo) and forward the env var pointing
# at the CONTAINER-side path so the MCP server resolves it to the mounted dir.
if [ -n "${GARMIN_DATA_DIR:-}" ] && [ -d "$GARMIN_DATA_DIR" ]; then
    resolve_dir "$GARMIN_DATA_DIR";   env_args+=( -e "GARMIN_DATA_DIR=$CONTAINER_PATH" )
fi
if [ -n "${GARMIN_RESULT_DIR:-}" ] && [ -d "$GARMIN_RESULT_DIR" ]; then
    resolve_dir "$GARMIN_RESULT_DIR"; env_args+=( -e "GARMIN_RESULT_DIR=$CONTAINER_PATH" )
fi

# Garth token cache: mount it (same abs path) + point GARMINTOKENS at it so the
# container reuses OAuth tokens instead of a fresh credential login each run.
tokendir="${GARMINTOKENS:-$HOME/.garth}"
mkdir -p "$tokendir" 2>/dev/null || true
if [ -d "$tokendir" ]; then
    tok_abs="$(cd "$tokendir" && pwd)"
    mounts+=( -v "$tok_abs:$tok_abs" )
    env_args+=( -e "GARMINTOKENS=$tok_abs" )
fi

# GitHub token: derive from the host gh CLI if not already exported.
if [ -z "${GITHUB_TOKEN:-}" ] && command -v gh >/dev/null 2>&1; then
    GITHUB_TOKEN="$(gh auth token 2>/dev/null || true)"; export GITHUB_TOKEN
fi

# Plain (non-path) credential passthrough. A value-less `-e VAR` pulls VAR from
# this script's env (OS env, possibly augmented by .env) and overrides any
# same-named entry from --env-file. Keep creds in your shell instead of .env.
for v in GARMIN_EMAIL GARMIN_PASSWORD GITHUB_TOKEN; do
    [ -n "${!v:-}" ] && env_args+=( -e "$v" )
done
[ -n "${GITHUB_TOKEN:-}" ] || echo "WARN: GITHUB_TOKEN unset — gh / github MCP won't authenticate." >&2

# ---- run ----
# Resource caps (#1009). Every live Claude session inside costs ~600 MB (the
# claude process + its own garmin-mcp-server shim/worker), and scripts/ci-check.sh
# peaks ~2 GB on top (mypy +0.6 GB, pytest +1.4 GB). With `--memory 4g`, three
# sessions (fleet + spare + /rc) plus one ci-check reached memory.max and Docker
# SIGKILLed whole sessions (daemon.log `SIGKILL (137)`, 2026-09-05/06); pids
# peaked at 421 of 512 in the same windows.
#
# Sized for the host (#1011): Ryzen 7 5700G, 8C/16T, 63 GB RAM, otherwise idle.
# 12 CPUs / 32g / 4096 pids give the owner room to run several sessions, workflows
# and ci-checks in parallel while leaving 4 threads and half the RAM to the host.
# `--memory` is a cap, not a reservation. ci-check.sh waits for cgroup headroom
# and, below 16 GiB, also serializes itself (above that it runs in parallel).
# A new value only applies to the next container launch.
#
# /tmp on tmpfs (#1078). Every test writes a 1.3-7.5 MB DuckDB file whose
# close() checkpoints + fsyncs on the overlay /tmp, and that fsync path stalled:
# the same suite took 150 s and 44 s one minute apart (2026-09-09), with random
# tests stalled 30-40 s; on tmpfs it is 32-36 s run after run. (The high
# /proc/pressure/io reading seen at the time was ghostty's io_uring, not disk
# saturation — owner's investigation 2026-09-09; the fsync latency itself was
# not root-caused, the fix is measured.)
# 8g is a cap, not a reservation; the pages are charged to --memory. Two
# parallel ci-checks peak at ~3.2 GB (pytest keeps only failed tests' temp
# dirs, see pyproject `tmp_path_retention_policy`); everything else in /tmp
# is < 30 MB. /tmp was already discarded with the container (--rm). `exec` is
# explicit because docker's --tmpfs default is noexec, which broke every
# self-test that runs a PATH shim out of `mktemp -d` (#1082).
echo "▶ Launching $CONTAINER ..."
exec docker run --rm -it \
    --name "$CONTAINER" \
    -w /workspace \
    "${mounts[@]}" \
    "${env_args[@]}" \
    --network bridge \
    --cap-drop ALL \
    --cap-add NET_ADMIN \
    --cap-add NET_RAW \
    --cap-add SETUID \
    --cap-add SETGID \
    --security-opt no-new-privileges \
    --pids-limit 4096 \
    --memory 32g \
    --cpus 12 \
    --tmpfs /tmp:rw,exec,size=8g,mode=1777 \
    "$IMAGE" "$@"
