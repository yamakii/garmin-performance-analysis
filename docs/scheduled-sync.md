# Scheduled Auto-Sync

The scheduled sync entrypoint runs a catch-up ingest across every domain
(running / weight / strength / hiking / wellness / energy) and records the run in the `sync_runs`
table. It replaces the previously manual `catch-up` / `backfill` invocations
with a single command that is safe to trigger unattended from cron or a systemd
timer (issue #712, parent #701).

## What it does

`garmin_mcp.scripts.scheduled_sync:run_sync` delegates to `catch_up_ingest`, which
resolves an independent `[start, end]` window per domain from each domain's
latest stored date (see `ingest/catch_up.py`). It then writes one row to
`sync_runs`:

| Column | Meaning |
|--------|---------|
| `run_id` | Surrogate key (sequence `seq_sync_runs_id`) |
| `started_at` / `finished_at` | Run wall-clock bounds |
| `domains` | CSV of requested domains |
| `results` | `json.dumps` of the `catch_up_ingest` payload (per-domain result or `{"error": ...}`, plus resolved windows) |
| `status` | `success` (all OK) / `partial` (≥1 domain error) / `error` (run itself raised) |

The `energy` domain (daily intake / expenditure, issue #1433) always reaches back
at least 7 days, because a day keeps changing (partial coverage, late food-log
edits) until it settles; each date is re-fetched until its cache is 7 days old.

With `GARMIN_FOOD_LOG_PUSH=1` in the environment, the run then sends food-log items
that Garmin does not have yet (issue #1825). The outcome is stored in `results` as
`food_log_push`; items still unsent make the run `partial`.

> **Athlete input is not re-fetchable.** `intake_confirmations` (the athlete's
> confirmation that a day's intake log is complete) is written by the athlete,
> not ingested from Garmin. Deleting the DB file and regenerating it from raw
> files loses those rows, so back them up (or avoid `--delete-db`) before a full
> rebuild.

## Exit code

`main()` returns `0` on `success` and `1` otherwise (`partial` or `error`), so
cron/systemd can alert on failure.

## Usage

```bash
# All domains (default)
uv run --directory packages/garmin-mcp-server \
  python -m garmin_mcp.scripts.scheduled_sync

# Restrict to specific domains
uv run --directory packages/garmin-mcp-server \
  python -m garmin_mcp.scripts.scheduled_sync --domains wellness,running

# Explicit database path
uv run --directory packages/garmin-mcp-server \
  python -m garmin_mcp.scripts.scheduled_sync --db-path /path/to/garmin_performance.duckdb
```

## cron example

Run every day at 05:30 local time, logging output for later inspection:

```cron
30 5 * * * cd /home/you/garmin-performance-analysis && \
  /usr/bin/env uv run --directory packages/garmin-mcp-server \
  python -m garmin_mcp.scripts.scheduled_sync \
  >> /home/you/garmin-performance-analysis/result/sync.log 2>&1
```

> Ensure the environment provides Garmin credentials the same way the manual
> ingest scripts do (e.g. via `.env` / `direnv`), otherwise the run records a
> `partial`/`error` status.

## systemd timer example

`~/.config/systemd/user/garmin-sync.service`:

```ini
[Unit]
Description=Garmin scheduled auto-sync

[Service]
Type=oneshot
WorkingDirectory=%h/garmin-performance-analysis
ExecStart=/usr/bin/env uv run --directory packages/garmin-mcp-server python -m garmin_mcp.scripts.scheduled_sync
```

`~/.config/systemd/user/garmin-sync.timer`:

```ini
[Unit]
Description=Run Garmin scheduled auto-sync daily

[Timer]
OnCalendar=*-*-* 05:30:00
Persistent=true

[Install]
WantedBy=timers.target
```

Enable with:

```bash
systemctl --user enable --now garmin-sync.timer
```

## Inspecting run history

```sql
SELECT run_id, started_at, status, domains
FROM sync_runs
ORDER BY run_id DESC
LIMIT 10;
```

## Weekly narration

`garmin_mcp.scripts.weekly_narration` writes the weekly coach narration (the text on
the fitness page) without anyone starting it (issue #1880). It runs daily after the
sync, narrates at most one finished week per run, oldest first, and starts Claude only
when a week is missing.

- **When a week is due**: from the day after its last day, once a sync that started
  after the week brought in `running` and `wellness` without an error. Until then the
  run ends without starting Claude and without using an attempt.
- **How it writes**: `claude -p` with the prompt, model and effort of
  `.claude/workflows/trend-narration.js` (`scripts/narration-prompt.mjs` reads them),
  then the same prose check and save. It uses the plan's sign-in, never an API key,
  and stops at 15 minutes or 2 USD (API-equivalent).
- **Permissions**: nobody is there to answer, so nothing is asked. The run may only do
  what the prompt needs (`allowed_tools` in the script); anything else is refused at
  once and written to the journal, and a week without a draft counts as failed. When the
  workflow's prompt starts to need another command, add it to that list.
- **When it fails**: exit code 1, and the week is tried again the next day. After three
  attempts it is given up and the next week goes ahead. Attempts are kept in
  `weekly_narration_state.json` beside the database.
- **How you notice**: Home and the fitness page show a line when last week's narration
  is still missing on the third day after the week, at 12:00 (Wednesday for a
  Monday-start week). It is judged from the saved narrations, so it also appears when
  the timer itself is not running.

```bash
RUN="uv run --directory packages/garmin-mcp-server python -m garmin_mcp.scripts.weekly_narration"
$RUN --dry-run   # which week is due; starts nothing
$RUN --retry     # forget the failed attempts and try now (needs GARMIN_DATA_DIR)
```

Install (the values stay outside git):

```bash
mkdir -p ~/.config/systemd/user
for u in service timer; do
  cp deploy/narration/garmin-narration.$u.example ~/.config/systemd/user/garmin-narration.$u
done
# edit GARMIN_DATA_DIR, PATH and WorkingDirectory in garmin-narration.service, then:
systemctl --user daemon-reload
systemctl --user enable --now garmin-narration.timer
journalctl --user -u garmin-narration.service   # outcome of each run, with its cost
```

If `claude` started by systemd is not signed in, create a long-lived token with
`claude setup-token` and pass it as `CLAUDE_CODE_OAUTH_TOKEN` from an `EnvironmentFile`
(chmod 600, outside git).
