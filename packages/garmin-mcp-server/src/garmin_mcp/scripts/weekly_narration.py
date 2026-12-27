"""Make the weekly coach narration without anyone starting it (issue #1880).

Run once a day by a systemd timer after the scheduled sync. It narrates at most
one finished week per run, oldest first, and starts Claude only when there is a
week to narrate and the sync after it has brought the data in.

The prompt, the model and the effort are read from the ``trend-narration``
workflow (``scripts/narration-prompt.mjs``); the draft goes through the same
prose check and the same save as there.

A week is given up after three failed attempts; the Web app then shows a line
(``ingest/weekly_narration.narration_notice``).

Usage::

    uv run --directory packages/garmin-mcp-server \
      python -m garmin_mcp.scripts.weekly_narration

    # Show what the next run would do, without starting Claude
    ... python -m garmin_mcp.scripts.weekly_narration --dry-run

    # Forget the failed attempts and try again now
    ... python -m garmin_mcp.scripts.weekly_narration --retry
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import re
import subprocess
from collections.abc import Callable
from datetime import date, datetime
from pathlib import Path
from typing import Any

from garmin_mcp.database.connection import get_db_path
from garmin_mcp.ingest.weekly_narration import (
    load_attempts,
    next_period,
    save_attempts,
    synced_after,
)
from garmin_mcp.scripts.save_trend_narration import (
    check_trend_narration,
    load_trend,
    save_trend_narration,
)
from garmin_mcp.utils.paths import get_project_root

logger = logging.getLogger(__name__)

MAX_BUDGET_USD = "2"
TIMEOUT_SECONDS = 15 * 60

REASON_SIGN_IN = "sign_in"
REASON_USAGE_LIMIT = "usage_limit"
REASON_PROSE = "prose"
REASON_PERMISSION = "permission"
REASON_OTHER = "other"

# `claude -p` reports a failed sign-in or a reached limit as its result text.
_SIGN_IN = re.compile(
    r"/login|not logged in|authentication|oauth token|invalid api key", re.IGNORECASE
)
_USAGE_LIMIT = re.compile(
    r"(usage|session|weekly|opus) limit|limit reached|hit your .*limit", re.IGNORECASE
)


class NarrationError(Exception):
    """One attempt failed; ``reason`` is what the Web app explains it with."""

    def __init__(self, reason: str, detail: str) -> None:
        super().__init__(detail)
        self.reason = reason


def claude_env() -> dict[str, str]:
    """The environment for ``claude``: the plan's sign-in, never an API key.

    An API key would be billed separately and takes precedence over the sign-in.
    """
    dropped = {"ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDECODE"}
    return {
        key: value
        for key, value in os.environ.items()
        if key not in dropped
        and (not key.startswith("CLAUDE_CODE_") or key == "CLAUDE_CODE_OAUTH_TOKEN")
    }


def failure_reason(text: str) -> str:
    """Map what ``claude`` printed about a failed run to a reason."""
    if _USAGE_LIMIT.search(text):
        return REASON_USAGE_LIMIT
    if _SIGN_IN.search(text):
        return REASON_SIGN_IN
    return REASON_OTHER


def narration_command(period: dict[str, Any]) -> dict[str, str]:
    """``{prompt, model, effort, temp_dir}`` as the workflow would use them."""
    script = get_project_root() / "scripts" / "narration-prompt.mjs"
    done = subprocess.run(
        ["node", str(script), period["period_start"], period["period_end"]],
        capture_output=True,
        text=True,
        timeout=60,
        check=True,
    )
    command: dict[str, str] = json.loads(done.stdout)
    return command


def allowed_tools(temp_dir: str) -> list[str]:
    """Permission rules for exactly what the prompt asks for.

    Nobody is there to answer a prompt, so the run uses ``dontAsk``: whatever is
    not listed here is refused at once instead of being asked about.
    """
    script = (
        "uv run --directory packages/garmin-mcp-server " "python -m garmin_mcp.scripts."
    )
    return [
        "Read",
        f"Edit(/{temp_dir}/**)",  # also covers Write; "//" marks an absolute path
        "Bash(mkdir -p *)",
        'Bash(rm -f "$TD/trend.json")',
        f"Bash({script}prefetch_trend_context *)",
        f"Bash({script}save_trend_narration {temp_dir} --check)",
    ]


def run_claude(command: dict[str, str]) -> dict[str, Any]:
    """Run the prompt headless in the repository root; return its result JSON."""
    done = subprocess.run(
        [
            "claude",
            "-p",
            command["prompt"],
            "--model",
            command["model"],
            "--effort",
            command["effort"],
            "--output-format",
            "json",
            "--permission-mode",
            "dontAsk",
            "--tools",
            "Bash,Read,Write,Edit",
            "--allowedTools",
            *allowed_tools(command["temp_dir"]),
            "--add-dir",
            command["temp_dir"],
            "--strict-mcp-config",
            "--max-budget-usd",
            MAX_BUDGET_USD,
            "--no-session-persistence",
        ],
        cwd=get_project_root(),
        env=claude_env(),
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        timeout=TIMEOUT_SECONDS,
    )
    try:
        result = json.loads(done.stdout)
    except ValueError:
        result = None
    if done.returncode == 0 and isinstance(result, dict) and not result.get("is_error"):
        return result
    said = str(result.get("result") if isinstance(result, dict) else done.stdout)
    detail = f"{said}\n{done.stderr}".strip()[:500]
    raise NarrationError(
        failure_reason(detail), f"claude exit {done.returncode}: {detail}"
    )


def make_narration(
    period: dict[str, Any],
    db_path: str,
    claude: Callable[[dict[str, str]], dict[str, Any]],
) -> dict[str, Any]:
    """Write, check and save one week's narration; raise on any failure."""
    command = narration_command(period)
    temp_dir = Path(command["temp_dir"])
    temp_dir.mkdir(parents=True, exist_ok=True)
    # Never save what an earlier run left behind.
    (temp_dir / "trend.json").unlink(missing_ok=True)
    result = claude(command)

    denied = result.get("permission_denials") or []
    if denied:  # worth a look even when the draft came out
        logger.warning("refused without asking: %s", json.dumps(denied)[:2000])
    try:
        data = load_trend(command["temp_dir"])
    except (OSError, ValueError) as exc:
        raise NarrationError(
            REASON_PERMISSION if denied else REASON_OTHER, f"no usable draft: {exc}"
        ) from exc
    if any(data[key] != value for key, value in period.items()):
        raise NarrationError(REASON_OTHER, "the draft is for another period")
    problems = check_trend_narration(data["analysis_data"])
    if problems:
        raise NarrationError(REASON_PROSE, "; ".join(problems))
    if not save_trend_narration(command["temp_dir"], db_path=db_path)["saved"]:
        raise NarrationError(REASON_OTHER, "the save was refused")
    return {
        "cost_usd": result.get("total_cost_usd"),
        "duration_s": round((result.get("duration_ms") or 0) / 1000),
        "denied": len(denied),
    }


def run(
    db_path: str | None = None,
    now: datetime | None = None,
    claude: Callable[[dict[str, str]], dict[str, Any]] = run_claude,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Narrate the next week if there is one and its data is in.

    Returns ``{"status": "nothing_to_do" | "waiting_for_sync" | "due" | "saved"
    | "failed", ...}``.
    """
    now = now or datetime.now()
    path = str(get_db_path(db_path))
    period = next_period(path, now)
    if period is None:
        return {"status": "nothing_to_do"}
    if not synced_after(path, date.fromisoformat(period["period_end"])):
        return {"status": "waiting_for_sync", **period}
    if dry_run:
        return {"status": "due", **period}

    attempts = load_attempts(path)
    start = period["period_start"]
    entry = {
        "attempts": attempts.get(start, {}).get("attempts", 0) + 1,
        "last_attempt": now.isoformat(timespec="seconds"),
        # Stands if the process is killed before it can say more.
        "reason": REASON_OTHER,
    }
    # Counted before the run, so a crash cannot repeat it every day.
    attempts[start] = entry
    save_attempts(attempts, path)
    try:
        usage = make_narration(period, path, claude)
    except Exception as exc:  # noqa: BLE001 - every failure is recorded
        logger.exception("weekly narration failed for %s", start)
        entry["reason"] = getattr(exc, "reason", REASON_OTHER)
        save_attempts(attempts, path)
        return {"status": "failed", **period, **entry}
    del attempts[start]
    save_attempts(attempts, path)
    return {"status": "saved", **period, **usage}


def main() -> int:
    """CLI entrypoint. Returns 1 when an attempt failed, 0 otherwise."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--db-path",
        default=None,
        help="Explicit DuckDB path (default: configured database).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Say which week is due; start nothing.",
    )
    parser.add_argument(
        "--retry",
        action="store_true",
        help="Forget the failed attempts first, so a week given up is tried again.",
    )
    args = parser.parse_args()
    if args.retry and not args.dry_run:
        save_attempts({}, args.db_path)
    outcome = run(db_path=args.db_path, dry_run=args.dry_run)
    print(json.dumps(outcome, ensure_ascii=False))
    return 1 if outcome["status"] == "failed" else 0


if __name__ == "__main__":
    raise SystemExit(main())
