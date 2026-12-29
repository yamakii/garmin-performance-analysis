# REVIEW.md

What a reviewer of a pull request in this repository looks for. Read by the
fresh reviewer that `/ship-pr` starts (#1707) and by anyone reviewing by hand.
The reviewer gets the diff and this file, not the author's plan or reasoning:
the point is a second read that is not anchored on the first.

## What counts as a failure

Report these, each with the file and line that shows it:

- **The run report stops being deterministic.** `get_run_report` and the
  readers it uses must give the same numbers for the same data: no wall-clock
  time, random order, or unordered SQL feeding a value the coach quotes.
- **An LLM claim can skip the grounding gate.** Anything that lets a
  `run_note` (or other section) reach `section_analyses` without the
  evidence-key check in `insert_section_analysis_dict` / the merge gate.
- **The evaluation logic and its contract drift apart.** A threshold or
  category changed in the data layer without the matching change in
  `validation/contracts.py` (`dev-reference.md` §6).
- **Athlete data or secrets enter the repository.** Real activity data,
  DuckDB files, `.env` values, Garmin tokens, or eval outputs that the
  `.gitignore` hillclimb patterns are meant to keep out.
- **Something writes to Garmin Connect or deletes data without asking.**
  New calls to workout scheduling / cleanup, `--delete-db`, `DROP`, or `rm` on
  `data/` that do not go through the user's confirmation.
- **Units cross a boundary unconverted.** `splits.distance` is km in DuckDB and
  m in `objective_fitness.segments` (`dev-reference.md` §6).
- **The gates get weaker.** A change that makes a guard hook pass where it used
  to ask, drops a path from the `risky` filter in `ci.yml`, skips a test, or
  lets `ci-guard` pass when a job it needs was skipped or failed.
- **An acceptance test gets weaker.** Any change under
  `packages/garmin-mcp-server/tests/acceptance/` is read for whether it still
  checks what it checked before: a loosened tolerance, a dropped assertion or
  case, or an expected value moved to match new output is a finding unless the
  linked Issue says the behaviour was meant to change.
- **The change does not do what its Issue says.** Compare against the Design
  and Test Plan of the linked Issue; a Test Plan name with no test is a finding.
- **Something disappears that the Issue does not mention.** Go through the
  removed lines (`-`) of every file: an existing test or assertion, error
  handling, log, behaviour or instruction that is gone, neither moved nor
  replaced by an equivalent, is a finding unless the linked Issue asks for it.
  Report it even when CI passes and the code looks right.

## What not to report

- Anything CI already checks: ruff, black, mypy, pytest, `tests/docs`,
  `meta-checks`, vitest, tsc, the frontend build.
- Style preferences with no effect on behaviour.
- Pre-existing problems the diff does not touch (mention at most one, marked
  as pre-existing).

## Format

- One finding per item: what is wrong, why it matters here, `path:line`.
- Say how sure you are when you are not sure.
- At most five nits, and label them as nits. Every nit you report is likely to
  be fixed, which reruns CI and starts another review round, so keep only the
  ones worth that.
- If nothing is wrong, say so in one line. Do not invent findings to have some.
