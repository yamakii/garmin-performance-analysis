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
| [CI and flaky tests](#ci-and-flaky-tests) | monthly, 1st and 15th | flaky test or slowdown → Issue + PR; no cause found → Issue |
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
bash packages/garmin-web/frontend/scripts/web-look.sh "$(mktemp -d)"   # argument: an empty output directory
```

The script starts its own server per database on a free port, waits for it, and stops it at the end; it
fails if a server does not start, so an old one is never looked at by mistake.

1. The findings it prints are what is broken by itself: exceptions, API errors, content wider than the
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
3. The time of each CI job against its baseline below: the median of its last 20 successful runs
   (`started_at` to `completed_at` in `gh api .../actions/runs/<id>/jobs`, skipped jobs left out; with
   fewer than 10 runs since the baseline date, leave the job for the next time). It is a slowdown when
   that median is **more than 20 % and at least 5 seconds over the baseline**, however short the job is.

| Job | Baseline, seconds | Slowdown from |
|-----|-------------------|---------------|
| lint | 21 | 26 |
| test (database) | 49 | 59 |
| test (rest) | 64 | 77 |
| web-frontend | 34 | 41 |
| web-backend | 37 | 44 |
| meta-checks | 21 | 26 |
| docs-guard | 19 | 24 |
| docker-build | 108 | 130 |

The first five are the medians of the first 20 successful runs after #1864 (2026-12-24 to 12-28), which
split `lint-and-test` into `lint` and the two `test` jobs. The other three are the medians of 2026-12-14
to 12-20 (10 to 84 runs a job).

web-frontend is over its line for a known reason: on 2027-01-01 its median was 43, because since
2026-12-28 the repository holds the old and the new look of the Web app side by side. The baseline stays
at the value from before, and the job is measured again once the old look is removed (#1894, item 11).
If it is still over the line then, look for another cause; if the old look stays, raise the baseline.

- **Why a fixed baseline**: against the previous run, a job that gets 10 % slower each time is never
  reported. Against a fixed value the small steps add up. Only a PR changes the table.
- **Why 20 runs and 20 %**: single runs of the same job differ by a third or more, because GitHub's
  machines do. Resampling the runs since 2026-12-15, the median of 20 stayed within 10 % of the job's
  own median nine times out of ten, and passed 20 % in at most 1 of 4,000 draws; the median of 10 did
  so up to 25 times. The 5 seconds keep a job of 20 seconds from being reported for its start-up time.
- **Check on past runs**: with the late-September median (140) as the baseline, this rule reports
  the old lint-and-test job from the start of October to early December, when it sat at 177 to 190.

A test that fails without a code cause gets its cause fixed. Skipping it, retrying it or loosening its
assertion is not a fix.

A slowdown gets its cause found first: which step of the job grew (`steps` in the same answer), then for
a test step the slowest tests (`--durations=15`) and the number of tests, then the PR where it began.

- A cause that can be fixed (a slow fixture, repeated set-up, a lost cache) → Issue + PR, with the time
  before and after. A change to `.github/workflows/` or `scripts/ci-check.sh` waits for the owner's
  `owner-approved`.
- Tests that are duplicates, of little value or only heavy in how they are built → may be removed or
  reworked in that PR. Its body says which tests, why, and which other test catches the same failure.
  Skipping a failing test or loosening an assertion stays out, and tests in `tests/acceptance/` are
  listed as candidates, not removed.
- Growth that is worth its time (many new tests) → a PR that raises the baseline and says why, so that
  the owner sees what the time went to.
- No cause found → an Issue with the numbers. While it is open, add to it instead of opening another.

When a speed-up lands, or a median is more than 20 % under its baseline, lower the baseline by PR.
Otherwise the time won can be lost again without a report.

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
