# Maintenance Runbook

How dependencies and security stay current in this repository, what runs by
itself, and what still needs a human. Policy summary for Claude sessions lives
in `.claude/rules/dev/maintenance-policy.md`; the interactive pass is the
`/maintenance` skill. The other scheduled upkeep (Web look, docs drift, flaky
tests, dead code) is in [`maintenance-routines.md`](maintenance-routines.md).

## What runs automatically

| Component | File | Schedule | What it does |
|-----------|------|----------|--------------|
| Dependabot | `.github/dependabot.yml` | weekly (uv, npm) / monthly (actions, docker), Monday 09:00 JST | Opens update PRs. Minor + patch updates are grouped into one PR per ecosystem; each major gets its own PR. Security advisories trigger PRs outside the schedule. |
| Dependabot auto-merge | `.github/workflows/dependabot-auto-merge.yml` | on each Dependabot PR | Enables GitHub auto-merge for minor/patch PRs, so they merge once the required `ci-guard` check is green. Majors — and any PR whose update type cannot be determined — only get a comment asking for review. |
| Security audit | `.github/workflows/security-audit.yml` | weekly (Monday 09:00 JST), on lockfile PRs, and on demand (*Run workflow*) | `pip-audit` over the exported `uv.lock` against both the PyPI advisory DB and OSV (OSV carries the GitHub Advisory Database; the PyPI service alone missed 13 filelock GHSAs, #1502), and `npm audit --audit-level=high` over the frontend lockfile. A scheduled failure opens (or comments on) an issue labelled `security-audit`. The repository's Dependabot alerts remain the authoritative list for Python advisories. |
| CodeQL | `.github/workflows/codeql.yml` + `.github/codeql/codeql-config.yml` | every PR / push to main, weekly (Monday 09:15 JST), and on demand | Static analysis for python / javascript-typescript / actions. **Advanced setup**, not default setup — see below. Not the required check, so a CodeQL failure does not block merges on its own. |
| CI | `.github/workflows/ci.yml` | every PR / push to main | Lint, type-check, tests, build. `uv.lock` is in the path filter, so a lockfile-only PR still runs `lint` and `test`. A `docker/**` change additionally runs `docker-build` (builds the sandbox image and smokes uv / Python / Node / Claude Code inside it), so Dependabot base-image bumps are actually exercised. Runs with a read-only `GITHUB_TOKEN`. |

> `astral-sh/setup-uv` publishes no major/minor tags since v8, so it must be
> referenced by full version (as in `ci.yml`), not `@v10`. Dependabot's
> github-actions updates keep full versions, so this only matters when a
> workflow is edited by hand.

### PR slots and `ignore` (#1112)

Two settings in `dependabot.yml` exist for one reason — a major we are
deliberately sitting on must not cost us the automatic updates:

- **`open-pull-requests-limit` (npm: 10)** — the limit counts *version update*
  PRs. Once it is reached Dependabot stops opening new ones, so parked majors
  (eslint 10, TypeScript 7, `@eslint/js` 10 …) can crowd out the weekly
  minor/patch group, and nothing announces that it went missing. Security
  updates are exempt from the limit, so they still arrive. When majors
  accumulate, **raise the limit** instead of silencing a dependency: a blocked
  major sitting in the PR list is the reminder that we owe it a decision.
- **`ignore`** — last resort, because it suppresses *security* updates for the
  ignored versions as well. Use it only for a dated decision on a package that
  cannot carry a vulnerability of its own. The one current entry is
  `@types/node >=25.0.0`: types are compile-time only and must track the
  runtime, which `.nvmrc` pins to Node 24. It comes off in the same PR that
  moves `.nvmrc` to Node 26 at LTS. eslint is deliberately *not* ignored — it
  is EOL upstream on 9.x, so a CVE there must reach us even though only a major
  would fix it.

## One-time repository settings

These cannot be committed; check them once in **Settings**:

1. **General → Pull Requests → Allow auto-merge**: must be on, otherwise the
   auto-merge workflow fails on every Dependabot PR (visibly, in the PR checks).
2. **Code security → Dependabot alerts / security updates**: turn on so GitHub
   raises security PRs immediately instead of waiting for the weekly schedule.
3. Branch protection on `main` must keep `ci-guard` as the required check
   (auto-merge waits for required checks only).
4. **Code security → Code scanning → CodeQL analysis must stay on _Advanced_.**
   Switching it back to default setup silently overrides
   `.github/workflows/codeql.yml`, and GitHub then rejects that workflow's
   results ("analyses from advanced configurations cannot be processed when the
   default setup is enabled"). See below for why advanced setup is required.

## Why CodeQL uses advanced setup

Default setup cannot read a CodeQL config file on a personally-owned repository:
it takes one only through the `github-codeql-config-file` repository property,
and custom properties are defined in *organization* settings. We need a config
file for exactly one thing — a `query-filters` exclusion.

`py/clear-text-logging-sensitive-data` classifies data by **identifier name**,
not by value. In a health-and-fitness codebase that means it fires on ordinary
CLI output indefinitely: `backfill_body_mass` is flagged twice while printing
three integers (`total` / `populated` / `still_null`), and the rest came from
`weight`, `wellness`, `prefetch_*` and `prescription_id`. Every alert it raised
was judged non-actionable — four dismissed as false positive, two as won't fix —
and it produced no true positive. Its threat model (a multi-tenant server whose
logs a third party reads) does not hold for a single-user local tool where the
data subject, the operator and the log reader are the same person.

The query is therefore excluded repo-wide in
`.github/codeql/codeql-config.yml`. **Every other query still runs** —
`py/path-injection` and `py/stack-trace-exposure` found four real defects
(fixed in #997). To re-assess, delete the `query-filters` block; the moment to
do that is if `garmin-web` ever becomes multi-user or hosted.

## Weekly routine (mostly hands-off)

1. Monday morning: Dependabot opens grouped PRs. Minor/patch PRs merge on their
   own when CI passes.
2. If a grouped PR fails CI, the failure is real (a dependency changed
   behaviour). Check the job log, fix in a follow-up commit on the Dependabot
   branch or close the PR and open an issue.
3. A `security-audit` issue means a vulnerability that Dependabot could not
   fix (no fixed release yet, or a transitive dependency pinned by a parent).
   Run `/maintenance` or fix by hand, re-run the workflow with *Run workflow*,
   and close the issue when it is green.

## Handling a major update PR

Dependabot leaves majors open with a comment. To process one:

1. Read the package changelog / migration guide linked in the PR body.
2. If no code change is needed: run `scripts/ci-check.sh` on the branch (or
   trust `ci-guard`) and merge.
3. If code changes are needed: open an issue with the migration plan,
   implement in a worktree via the normal
   Issue → Worktree → PR flow, and close the Dependabot PR.
4. If the major should be deferred: add an upper bound in the relevant
   `pyproject.toml` / `package.json` **with a comment stating why**, so the
   pin is re-evaluated later instead of being forgotten.

Current deliberate upper bounds:

| Package | Bound | Reason | Re-evaluate |
|---------|-------|--------|-------------|
| `mcp` (garmin-mcp-server) | `>=2.1.1,<3` | The servers use the low-level `mcp.server.Server` + `stdio_server` API in `server.py`, `json_server.py`, `markdown_server.py`, whose handler registration changed in 2.x (#953); a 3.x bump needs the same assessment. | When mcp 3.0 ships |

## Runtime versions (human decision)

Python (`requires-python`, `uv python install 3.12` in CI) and Node
(`.nvmrc`, `engines` in `package.json`) are **not** bumped by automation.
Changing them affects every contributor's environment and the Docker sandbox
image, so decide explicitly, then update CI, `docker/Dockerfile`, and docs in
one PR. The `docker-build` CI job validates the image on every `docker/**`
change; there is no Docker inside the sandbox, so CI is the only build check.

## Running the audit locally

```bash
# Python: audit exactly the locked set. -s osv includes GitHub advisories (GHSA);
# the default PyPI service does not. The sandbox cannot reach api.osv.dev, so
# check the Dependabot alerts tab (or `gh api repos/yamakii/garmin-performance-analysis/dependabot/alerts?state=open`) there.
uv export --frozen --no-hashes --all-packages --no-emit-workspace \
  --format requirements-txt -o /tmp/req.txt
uvx pip-audit -r /tmp/req.txt --no-deps --desc off -f columns -s osv

# Python: preview what a full upgrade would change (majors show up here)
uv lock --upgrade --dry-run

# npm (frontend)
npm --prefix packages/garmin-web/frontend audit --audit-level=high
npm --prefix packages/garmin-web/frontend outdated
```

Then apply updates in a worktree and verify with `scripts/ci-check.sh`.
Keep `.pre-commit-config.yaml` revs for `ruff` and `black` equal to the
versions in `uv.lock` so local hooks and CI agree.

### uv environments are per checkout and per package

In the Docker sandbox `/usr/local/bin/uv` is a wrapper (`docker/uv-wrapper.sh`,
logic in `docker/lib/uv-venv.sh`) that sets `UV_PROJECT_ENVIRONMENT` to
`/home/claude/uv-venvs/<checkout-id>-<server|web>` for the checkout a command
targets (`--directory`, `--project`, or the cwd). `scripts/ci-check.sh` sources
the same helper. Worktrees, the main checkout and the two workspace packages
therefore never share a virtualenv: parallel `uv sync` calls cannot evict each
other's extras, and a worktree command cannot re-point the MCP server's
editable install. Do not set a global `UV_PROJECT_ENVIRONMENT` in the image or
in `.envrc`; an explicit value in the environment overrides the wrapper for that
one command only.

## DuckDB backups (#1708)

The DuckDB file is not in git, and the coach reviews stored in it cannot be
regenerated. The `guard-data-deletion.sh` hook only matches command text, so a
snapshot taken by the host is the protection that does not depend on how a
delete is phrased.

```bash
uv run --directory packages/garmin-mcp-server python -m garmin_mcp.scripts.backup_duckdb
# options: --keep N (default 14), --dest DIR, --db PATH
```

Snapshots go to `$GARMIN_BACKUP_DIR` (default `~/garmin-backups`) as
`YYYY-MM-DD/garmin_performance.duckdb`, outside `GARMIN_DATA_DIR` on purpose.
The copy is taken from a read-only attach and checked table by table for equal
row counts; a failed copy leaves nothing behind and exits 1.

The copy holds DuckDB's shared file lock: while it runs no process can open a
write connection (ingest, `save_*` tools), and it cannot start while one is open.
It retries the attach a few times, then exits 1 with `backup failed:`. Schedule
it at an hour when nothing ingests.

Run it daily on the host. With a systemd user timer (Linux), `Persistent=true`
catches up a run missed while the machine was off:

```ini
# ~/.config/systemd/user/garmin-backup.service
[Service]
Type=oneshot
# Only if GARMIN_DATA_DIR is not already set in the repo .env (an Environment= value wins over .env)
# Environment=GARMIN_DATA_DIR=%h/garmin_data/data
WorkingDirectory=/path/to/garmin-performance-analysis
ExecStart=/path/to/uv run --directory packages/garmin-mcp-server python -m garmin_mcp.scripts.backup_duckdb

# ~/.config/systemd/user/garmin-backup.timer
[Timer]
OnCalendar=*-*-* 03:30
Persistent=true
[Install]
WantedBy=timers.target
```

`systemctl --user enable --now garmin-backup.timer`; failures show in
`journalctl --user -u garmin-backup`. With cron, create the log directory first:
a redirect into a directory that does not exist fails before the command runs,
so the backup would never start:

```cron
30 3 * * * mkdir -p ~/garmin-backups && cd /path/to/garmin-performance-analysis && /path/to/uv run --directory packages/garmin-mcp-server python -m garmin_mcp.scripts.backup_duckdb >> ~/garmin-backups/backup.log 2>&1
```

(on macOS a launchd agent with `StartCalendarInterval` works the same way).

Restore: stop the MCP server and the web app, move any
`garmin_performance.duckdb.wal` next to the database aside (an old WAL would be
replayed onto the restored file), copy the snapshot over the database file, and
start them again.

Separately, the server copies the database right before it applies a pending
migration, next to the database as `garmin_performance_backup_YYYYMMDD_HHMMSS.duckdb`.
It includes writes a crashed server left in the `.wal`, and is always one file.
It keeps two of these, the new one included. A copy you name yourself
(`garmin_performance_backup_pre830.duckdb`) is not counted and never deleted.
Restore one the same way, but put the code back to a version without that
migration (or with it fixed) before starting the server, which would otherwise
apply it again.

## Sandbox freeze

The Docker sandbox (`docker/**`, `managed-settings.json`, the hooks that touch
it) is considered finished. It changes only for (1) a reproducible failure
recorded as an Issue with the failing command and its output, (2) a security
advisory against the base image or a bundled tool, or (3) a Dependabot
base-image bump, which the `docker-build` CI job and `sandbox-smoke.sh` gate.
No speculative hardening, spikes or "while we are here" refactors: on
2026-09-07 six sandbox PRs (#1029–#1036) introduced and removed bubblewrap
within a day, and the 32 GB container (#1011) had already removed the SIGKILL
problem. Policy text for Claude sessions: `.claude/rules/dev/maintenance-policy.md`
§ Sandbox freeze.

Exception (1) used so far: #1078 — the same test suite took 150 s and 44 s one
minute apart (DuckDB checkpoint + fsync on the overlay `/tmp`; the high I/O-pressure reading turned out to be ghostty's io_uring, not the disk); `run.sh` now mounts
`/tmp` as tmpfs (8 GiB cap) so per-test DuckDB files never wait on the host disk.
Follow-up #1082: the mount needs an explicit `exec` (docker defaults `--tmpfs` to
`noexec`), or the script self-tests cannot run their PATH shims from `mktemp -d`.

Exception (1), second use: #1346 — the container ran Claude Code 2.1.273 while
2.1.280 was published, and rebuilding did not change that. The build-arg value
stayed the literal `latest`, so docker reused the cached `npm install -g` layer and
the only update path (the rebuild, since `DISABLE_AUTOUPDATER=1`) did nothing.
`run.sh` now resolves `latest` to a concrete version before the build
(`docker/lib/claude-version.sh`, self-tested by `scripts/tests/test-claude-version.sh`).

## Ignoring an advisory

Only when the vulnerable code path is provably unused. Add
`--ignore-vuln <ID>` to the `pip-audit` step in `security-audit.yml` (or an
`npm audit` exclusion) together with a comment giving the reason and a date to
revisit. Never ignore to make the weekly run quiet.
