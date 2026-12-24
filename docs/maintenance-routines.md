# Maintenance routines

Scheduled Claude tasks that look after the repository (#1856, owner request 2026-12-24). This file
says what each one looks at and what it does with what it finds; the scheduled task itself only
points here, so a change to a routine is a PR to this file. Dependencies and security have their own
schedule in [`maintenance.md`](maintenance.md) and are not repeated here.

| Routine | When (JST) | A finding becomes |
|---------|------------|-------------------|
| [Web look](#web-look) | every Tuesday | broken → Issue + PR; a matter of looks → Issue with options |
| [Docs drift](#docs-drift) | monthly, 5th | one docs PR |
| [Fix-PR review](#fix-pr-review) | monthly, 2nd | one Issue with proposals |
| [CI and flaky tests](#ci-and-flaky-tests) | monthly, 1st and 15th | flaky test → Issue + PR; slow CI → Issue |
| [Dead code](#dead-code) | 8th of March, June, September, December | Issue + PR |

Why these intervals: the Web app changes every week, and Tuesday comes after Monday's Dependabot
merges. Twice a month is enough for flakiness: the 500 CI runs up to 2026-12-24 had no re-run and
no failure without a cause. The first dead-code pass found nine items built up since February, so
once a quarter keeps up.

## Rules for every routine

- Work from a fresh `main`. The change flow, the checks and the merge conditions are `dev-flow.md`:
  code changes get an Issue first, `owner-approved` paths wait for the owner, text the coach reads
  waits for its evaluation.
- Before opening an Issue or PR, search the open ones and those closed since the last run. Add to
  an open one instead of opening a second.
- One run opens at most one PR per finding type. What does not fit goes into the Issue as a list.
- **Nothing found: post nothing**, and open no Issue or PR.
- Something found: one message in Japanese, at most five lines, with what a user of the app would
  notice, the link, and what the owner has to decide, if anything.
- A routine that could not run (no repository access, a command that no longer exists) says so in one
  message. That is a finding, not an empty run.

## Web look

Opens every page against made-up data that covers thin and odd days: no heart rate, no form sensor,
indoors, very short, very long, two runs in a day, races, a run off its plan, one run only, no runs.

```bash
npm --prefix packages/garmin-web/frontend ci --no-audit --no-fund
npm --prefix packages/garmin-web/frontend run build
W=$(mktemp -d)
for kind in full sparse empty; do
  uv run --directory packages/garmin-web python tests/scenario_db.py --kind $kind \
    --output $W/$kind/database/garmin_performance.duckdb > $W/$kind.tsv
done
# once per kind, each on its own port (8801, 8802, 8803)
GARMIN_DATA_DIR=$W/full uv run --directory packages/garmin-web garmin-web --port 8801 &
NODE_PATH=$(npm root -g) node packages/garmin-web/frontend/scripts/sweep.mjs \
  http://127.0.0.1:8801 $W/out-full $W/full.tsv
```

1. `sweep.mjs` reports what is broken by itself: exceptions, API errors, content wider than the
   screen, `NaN` and the like, blank pages. It opens the folded parts too.
2. Then look at the screenshots, the 390 px ones first: a heading with nothing under it, text that
   contradicts the number beside it, overlapping labels, a chart whose scale hides the data.
3. When a merged PR since the last run added a page, a state or a column that no scenario covers, add
   the scenario to `tests/scenario_db.py` in the same PR as the fix, or on its own.

Before reporting, check with `query_db` on the remote garmin-db that the state exists or can exist in
the athlete's data; a state that only the made-up data has is not a finding. Broken things are fixed.
How something should look is the owner's choice: put the screenshot and two or three options in the
Issue and stop there. Never put the athlete's data or a screenshot of it in the repository or on GitHub.

## Docs drift

`tests/docs` already guards generated tables, counts and links. This routine reads for what a test
cannot see: a sentence that was true when written.

1. List what changed in the last month in `packages/*/src`, `scripts/`, `.github/`, `docker/` and
   `.claude/`, and read the docs, rules and skills that describe those parts.
2. Run the commands the docs give, where they are safe to run (no Garmin access, no writes to real
   data), and compare stated triggers, versions, paths and defaults with the code.
3. Fix the text, or drop a detail that will only go stale again. When the code is what is wrong, open
   an Issue instead of changing the doc to match.

Out of scope: `CHANGELOG.md`, `docs/design/`, and text the coach reads (it needs the evaluation in
`dev-flow.md` §3; list those in the PR body).

## Fix-PR review

Lists the last month's `fix` PRs and sorts each into a regression test, a `REVIEW.md` line, or a
one-off. It proposes in one Issue and changes nothing: a rule is added only for a kind of mistake that
repeats (`workflow-orchestration.md`).

## CI and flaky tests

1. CI history since the last run (`gh api .../actions/workflows/ci.yml/runs`, 100 per page): runs with
   `run_attempt > 1`, and failures on a commit whose code did not cause them. `owner-gate` failures and
   the red run of a tests-first commit are expected.
2. The suites in random order, three seeds each. Install `pytest-randomly` into a throwaway
   environment, not the project's:

   ```bash
   export UV_PROJECT_ENVIRONMENT=$(mktemp -d)/venv
   uv sync --directory packages/garmin-mcp-server --extra dev
   uv pip install --python $UV_PROJECT_ENVIRONMENT/bin/python pytest-randomly
   cd packages/garmin-mcp-server && $UV_PROJECT_ENVIRONMENT/bin/python -m pytest \
     -m "unit or integration" -n 3 --maxfail=50 -q --randomly-seed=1   # then 2, 3
   ```

   The same for `packages/garmin-web` in its own environment (without `-n`), and
   `npx vitest run --sequence.shuffle --sequence.seed=1` in the frontend.
3. The median time of each CI job against the last run's Issue or the table below. Report a job that
   got more than 30 % slower and now takes over 3 minutes, with the slowest tests (`--durations=15`).

A test that fails without a code cause gets its cause fixed. Skipping it, retrying it or loosening its
assertion is not a fix.

| Median, seconds | 2026-12-24 |
|-----------------|-----------|
| lint-and-test | 141 |
| web-frontend | 62 |
| web-backend | 32 |

## Dead code

```bash
uvx vulture packages/garmin-mcp-server/src packages/garmin-web/src --min-confidence 60
(cd packages/garmin-web/frontend && npx --yes knip)
```

Both tools only suggest. Delete what `git grep` over the whole repository, tests, docs and string
literals included, shows to be unused; a function that only its own test calls goes together with that
test. Known false alarms: FastAPI route functions, pydantic validators, `get_latest_*_date` (called by
name from `ingest/catch_up.py`), and exports that are used inside their own file. Leave migrations, MCP
tools, DB columns and anything a doc names as an entry point; list them in the Issue when they look
unused.
