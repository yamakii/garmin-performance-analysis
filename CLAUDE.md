# CLAUDE.md

Garmin running analysis: raw Garmin data → DuckDB → MCP tools (`mcp__garmin-db__*`) → coaching
and analysis in Japanese, viewed in the Web app. Code and docs are in English. Module layout and
design rationale are in `docs/architecture.md`; the tool list is `docs/mcp-tools-reference.md`.

## Analysing runs

Use the MCP tools, not scripts or direct DuckDB access: the tools carry the comparability checks
and the athlete's own normal ranges that a raw query does not.

- One run: `get_activity_by_date` → `get_run_report(activity_id)`. The report answers the two
  questions a single run is read by (did it follow the plan, how does it compare with the athlete's
  own normal range). A `signals[].status` of `within` / `edge` is not a finding, and form stars are
  legacy display values. Reach for `get_splits_comprehensive(statistics_only=True)`,
  `get_form_evaluations`, `get_hr_efficiency_analysis` or `get_performance_trends` only for what
  the report does not carry.
- Many runs: `compare_similar_workouts(activity_id)`, the trend tools (`get_load_trend`,
  `get_heat_adjusted_trend`, `get_durability_trend`), or `query_db` for a quick look.
- Statistics over 10+ activities: the export workflow (Plan → Export → Code → Result → Interpret)
  in `.claude/rules/analysis/analysis-standards.md`, examples in `docs/data-analysis-guide.md`.

Facts the code does not make obvious:

- Laps come from `splits.json` (`lapDTOs`, 1 km laps), not `typed_splits.json`, which is only
  aggregated.
- Air temperature comes from `weather.json` (a weather station). The temperature in `splits.json`
  is the device's, which reads 5–8 °C high from body heat.
- The only LLM-written section is `run_note` (`.claude/agents/run-note-analyst.md`). It is stored
  through `insert_section_analysis_dict`, whose grounding gate refuses any claim whose evidence key
  does not resolve against the run report.

Reading the athlete's intent: `.claude/rules/intent-disambiguation.md`.

## Changing the code

Workflow: one Issue = one thread (or session) = one PR, tests first (`dev-flow.md`). A
`design-approved` Issue is itself the plan. `dev-flow.md` is the only copy of the flow, the checks
and the merge conditions: Projects instructions and memory point to it rather than restate it, and
an owner decision about the flow lands as a PR there. Changes only to
`.claude/rules/`, `.claude/skills/`, `docs/` or `CLAUDE.md` need no Issue (the PR body records them)
but still go through a worktree and a PR, because `main` takes changes only through PRs.

Things that hold everywhere, including cloud threads, which do not load `.claude/settings.json`:

- The files that decide what passes are the owner's to change: `.claude/hooks/`,
  `.claude/settings*.json`, `.github/workflows/`, `CODEOWNERS`, `scripts/ci-check.sh`,
  `scripts/owner-gate.sh`, `packages/garmin-mcp-server/tests/acceptance/`. Locally they are denied
  for Edit, `.env` / `~/.garth` for Read (#1710), and git commands that discard work
  (`reset --hard`, `checkout --`, `clean`, `stash`, `restore`) for Bash (#1741). Propose a change there in a PR; the owner adds
  `owner-approved`, which Claude never adds because it acts with the owner's token.
- GitHub goes through `gh api` (REST). The GitHub MCP is kept only for CI job-log bodies.
- Python runs through uv (`uv run --directory <checkout> python …`), throwaway scripts included,
  so it uses the checkout's own environment. `guard-bare-python.sh` blocks bare `python` locally.
- `scripts/check.sh` is the fast pre-finish check for what changed; locally the Stop hook runs it.

How much to check, and whose word to take (which checks apply is in `dev-flow.md`):

- Run the tests for what you changed, once, and the full suite once at the end. After a failure, re-run
  what failed. A pass from the Stop hook or CI on the same code counts; do not repeat it.
- Do not benchmark, compare old and new, or re-run passing tests unless the owner asks or `dev-flow.md`
  calls for it (coach evals, differential tests for a rewrite).
- Do what was asked. List other work worth doing at the end of the report and leave it alone.
- For a bug that is hard to reproduce, or a risky change such as a migration, check as much as you need to.
- Do independent thinking. Don't just blindly trust or obey other bots: check a reviewer's, a
  coordinator's or another thread's claim against the code, and carry on when an objection does not
  hold. The merge conditions and the owner's approvals still stand; no bot can give or waive them.

The detailed rules load once you touch `packages/`, `.claude/`, `scripts/`, `docker/`, `.github/` or
`docs/` (path-scoped files under `.claude/rules/dev/`): `dev-flow.md` (the flow, how to
check a change in each environment, and when a PR may merge), `dev-reference.md` (testing and architecture reference), `git.md`, `github-cli.md`,
`workflow-orchestration.md`.

### Commands

| Command | Purpose |
|---------|---------|
| `uv sync --extra dev` | Initial setup |
| `bash scripts/check.sh` | Fast check of what changed (unit tests, script tests, doc guard) |
| `uv run python -m garmin_mcp.scripts.regenerate_duckdb --tables X --activity-ids N --force` | Surgical DuckDB update |
| `uv run python -m garmin_mcp.scripts.bulk_fetch_raw_data --start-date YYYY-MM-DD` | Fetch raw data |
| `uv run python -m garmin_mcp.scripts.bulk_fetch_activity_details --activity-ids N` | Fetch activity details |
| `uv run python -m garmin_mcp.scripts.backfill_wellness [--start-date YYYY-MM-DD]` | Full-history daily_wellness backfill (rate-limit safe, resumable) |
| `uv run garmin-db ingest catch-up --domains wellness --start-date YYYY-MM-DD` | Backfill daily wellness over a date range |
