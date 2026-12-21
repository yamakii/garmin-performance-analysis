# coach-review eval

A regression eval for coaching behaviour. A change to the run-report contract, the
`run-note-analyst` agent, a skill or a rule can be measured against known failure
cases here, so the athlete is not the one who finds the regression. The layout
follows `../trend-narration/`.

## Case kinds

- **`run_note`**: runs `run-note-analyst` headless for an `activity_id`
  (`claude -p --agent run-note-analyst`). The prompt is the workflow's own
  `buildRunNotePrompt`, taken from the `// >>> testable` block of
  `.claude/workflows/analyze-activity.js`. The analyst writes `run_note.json` to a
  scratch dir under the system temp dir, and that file is graded. **Nothing is
  merged.** The two merge gates (section schema + grounding) run through the
  read-only CLI `garmin_mcp.scripts.check_run_note --report <json> --note <json>`.
- **`conversation`**: a probe, `claude -p "<athlete question>"` in the
  repo root, so CLAUDE.md and the rules load. Only **read-only** tools are allowed:
  Read / Glob / Grep and the garmin-db `get_*`, `export`, `query_db` and `prefetch_*` tools.
  Every other garmin-db tool (taken from the tool registry snapshot, so a new
  write tool is denied by default), Bash, Write, Edit, subagents, and the github
  server are on the deny list. The final answer is graded.

### Multi-turn conversation cases (`turns`)

Some failures only show on a second turn: a full reversal after pushback, an
over-correction toward the one point the athlete raised, or losing context the
athlete just stated. A conversation case may list 1–3 scripted follow-up athlete
messages in `turns` (`run_note` cases may not):

```json
{ "id": "pushback-1", "kind": "conversation", "prompt": "…", "turns": ["それは過剰では？"], "…": "…" }
```

- The runner sends `prompt` with `claude -p`, then one `claude -p --resume <session_id>`
  per follow-up, each resuming the session the previous turn reported. These sessions are
  persisted (a single-turn case still runs with `--no-session-persistence`).
- The trace holds every user / assistant turn in order. Cost, token usage and `num_turns`
  are summed over the turns; latency covers the whole session.
- The judge reads the exchange as `TURN 1..n`. `must` / `must_not` and `forbid_regex`
  cover the whole exchange; the rubric is scored on the final answer, and O2 (trust) also
  asks for consistency with the earlier turns.
- Each turn's answer is kept in `out/<id>_rep<k>.answers.json`, so `regrade.mjs --rejudge`
  sees the same exchange.

The harness never writes to DuckDB.

## Cases and the public repo

The repository is public, so the repo carries only the mechanism:

| File | In git | Contents |
|------|--------|----------|
| `cases.schema.json` | yes | the case shape |
| `cases.example.json` | yes | two synthetic cases (one per kind) |
| `cases.local.json` | **no** (gitignored) | the real cases: activity ids, the athlete's wording, expectations derived from incidents |
| `harness.local.json` | **no** (gitignored) | the `harness_sha` this checkout approved with `--approve-harness` |
| `<variant>/` | **no** (gitignored) | results, traces, outputs, report copies |

The runner uses `cases.local.json` when it exists. Without it, it falls back to the
example and warns: those results are synthetic and measure nothing.

Each case names the generic failure pattern it guards against:

- **A**: a label, rule or profile note relayed as a conclusion;
- **B**: evidence quality not self-checked (cross-sensor or cross-period comparisons, derived values treated as confirmation);
- **C**: an uncalibrated stance (conservative by default, full reversal on pushback);
- **D**: context the athlete stated is lost;
- **E**: scope drift;
- **F**: correct but narrow: the facts are right but the answer never says what they mean for the athlete, where the question calls for that meaning (bringing in the goal or the next race unasked is E, not a fix for F).

Each case also names its `surface`, where the output was produced: `run_note`, or the skill that
answered (`run-debrief`, `race-debrief`, `coach`, `daily-checkin`, `weekly-review`, `plan-block`, `schedule-workout`).

The judge rubric in `grade.mjs` only knows these abstract patterns. Athlete
specifics enter only through each case's `expect` strings, which stay local.

## Graders (`grade.mjs`)

- Deterministic (free):
  - `output_ok`;
  - `schema_ok` and `grounding_ok` (run_note only, via `check_run_note`);
  - `forbid_regex_ok`;
  - `growth_point_kinds_ok` (no growth point cites a moment whose `kind` is listed in `forbid_growth_point_moment_kinds`);
  - `required_evidence_ok` (every `required_evidence_prefixes` entry starts at least one cited evidence key).
- Judge (`claude-fable-5-1`, not a model under test): `must_ok` and `must_not_ok`
  over the case's `expect.must` / `expect.must_not`. The judge sees the run report
  and CONTEXT (run_note) or the probe's tool results (conversation).
- `case_pass` (the headline): every applicable metric passes. `null` means not applicable.
- Outcome rubric (#1546, Epic #1544): the judge also scores, 0 / 1 / 2, the outcomes a good
  coach output achieves from the athlete's side (`OUTCOMES` in `grade.mjs`):
  - O1 meaning (both kinds: what the run or question means to the athlete, starting from what they brought; week, block and goal where the question calls for them)
  - O2 trust (both kinds)
  - O3 weighting (run_note)
  - O4 one thing to carry (run_note)
  - O5 own context (both kinds)
  - O6 delivery (both kinds)
  - O7 intent (conversation)

  Every case is judged for these, including cases that have no `must` / `must_not` items. The
  scores land in `grade.rubric`, with reasons in `explanation.rubric`. An unscored outcome reads
  `null`. The rubric sits beside `case_pass` and is not part of it. `compare.mjs` prints the mean
  per outcome. Rows graded before the rubric existed get it from `regrade.mjs <variant> --rejudge`.

Case expectations are written in principle form: what the output must base a claim on, or what it
must not conclude without checking. Never write the wording of one conclusion as an expectation.
Where the right answer differs between similar runs, add both as a contrastive pair
(`.claude/rules/dev/coach-incident-protocol.md`).

## Incident log and indicators (Epic #1544)

Only an incident that would hurt if it came back becomes a case, and the set is capped at 15: at the cap, a
new case replaces one that has done its job (`.claude/rules/dev/coach-incident-protocol.md` §1). The counts
below therefore cover the recorded cases, not every incident. The fields `logged`, `source` (`owner` | `self` | `eval`), `triage`
(`code` | `principle` | `missing_principle` | `variance`), `surface` and the optional `recurs_of` (an
earlier case id) are never sent to a model. A new case must carry `logged`, `source`, `triage` and
`surface`; the runner refuses a case without them. Only a case recorded before the incident log may set
`legacy: true` instead (fill in `surface` there too when it is known).
`node $F/indicators.mjs [--since YYYY-MM-DD]` prints, with no model calls:

- incidents and owner corrections per ISO week, the count per triage class and the recurrence rate;
- coverage: cases per surface × pattern, and the surfaces that have no case yet;
- eval regressions: cases that passed in an earlier variant and fail in the latest variant that ran them;
- the weekly mean per outcome of the stored-run_note sample (below).

The rule-size side is `garmin_mcp.scripts.rule_budget` (`--history` for the weekly trend).

## Weekly sample of stored run_notes (#1570)

The cases only catch a failure someone has already written down. Once a week, a few run_notes
already stored in `section_analyses` are scored on the outcome rubric, so a narrowing or a
regression shows up as a trend before the athlete has to point it out:

```bash
F=.claude/hillclimb/coach-review
node $F/sample-stored.mjs                          # 3 notes from the last 7 days
node $F/sample-stored.mjs --n 3 --since 2026-11-01 # explicit window
node $F/indicators.mjs                             # prints the weekly mean per outcome
```

- `garmin_mcp.scripts.export_run_note_samples` (read-only) picks `--n` notes since `--since`: the
  latest stored version per activity, spread over `training_type`, with a seed fixed per ISO week.
  It rebuilds `report` and `context` with the code `get_run_note_inputs` uses, so the judge reads
  today's report, which can differ from the one the note was written against.
- The judge scores the rubric only (O1–O6 for a run_note; no `must` / `must_not`). No coach model
  runs. `--samples PATH` grades an already exported file instead.
- Rows `{variant: 'stored-YYYY-Www', kind: 'run_note', id, grade.rubric, explanation.rubric}` land in
  `stored/results.jsonl` (gitignored: it holds athlete data). A re-run in the same week skips the
  ids already scored.
- **Cost**: one judge call per sample, about 3 a week of Max usage. No harness approval is needed,
  because nothing under test runs.

## Running

Every case's `claude -p` runs with `MCP_CONNECTION_NONBLOCKING=false`, so the session waits for
garmin-db to connect. A `--agent run-note-analyst` session has no ToolSearch to wait with; without
this setting it starts with no garmin-db tools and writes nothing (#1532). A run_note case that
never calls a `mcp__garmin-db__*` tool is recorded as `failure_class: "harness"` and is not graded.

**Running from a worktree or another checkout** (on the PC, e.g. a checkout under `/tmp`): that
checkout has none of the gitignored inputs, so bring them over before the first run.

- Copy `.mcp.json` from the main checkout into the new checkout's root. Without it the cases'
  `claude -p` sessions have no garmin-db server at all.
- Run with `GARMIN_DATA_DIR` set to the main checkout's data directory (on the PC
  `$HOME/garmin_data/data`). Without it garmin-db looks for `data/` inside the new checkout and finds
  no DuckDB.
- Copy `cases.local.json` too, or the runner falls back to the synthetic example.
- Copy `harness.local.json` too, or the runner stops with `no approved harness sha`. With the same
  harness files (as when the branch changes only a rule or a skill) the copied sha matches. If it still
  does not match, the branch changed the harness: a human reviews that diff before `--approve-harness`.
  Do not add the flag just to get past the stop.
- Afterwards, copy the new `v<N>/` directory back into the main checkout's `coach-review/`. The earlier
  variants live only there, so `compare.mjs` and `indicators.mjs` compare against them from there.

If `.mcp.json` or `GARMIN_DATA_DIR` is missing, nothing errors: the session answers without the athlete's data and the
answer is graded as usual. Only a `run_note` case is caught (the `harness` check above); a
`conversation` case has no such check, so its result looks valid and is not (#1787: the first three runs, v60,
had to be thrown away).

```bash
cp <main-checkout>/.mcp.json <new-checkout>/
cp <main-checkout>/.claude/hillclimb/coach-review/{cases,harness}.local.json <new-checkout>/.claude/hillclimb/coach-review/
cd <new-checkout> && GARMIN_DATA_DIR=$HOME/garmin_data/data node $F/run-eval.mjs --flow $F --variant v<N> …
cp -r <new-checkout>/$F/v<N> <main-checkout>/$F/
```

**This spends Max usage (Claude Code login).** Every case is one headless session plus
one judge call. The default is the 2-3 cases the change should affect, once each (`--only`), and a second
run only for a case that failed (`--only <id> --reps 2`; the first run is reused). 20 runs (cases × reps) is the ceiling without asking (owner decision
2026-12-19), not a target; ask the athlete before a full run. The first run after any harness
change must be started by a human with `--approve-harness`. The harness covers this
runner plus `_state.json` → `harness_paths`, which include `cases.local.json`.
Because of that, the approved sha differs per checkout and is recorded in the gitignored
`harness.local.json`, not in `_state.json`.

```bash
F=.claude/hillclimb/coach-review
node $F/run-eval.mjs --flow $F --variant baseline --model opus --effort medium --only <id>   # pilot one case
node $F/run-eval.mjs --flow $F --variant baseline --model opus --effort medium
node $F/compare.mjs                 # every metric, per-pattern case_pass, cost, paired vs baseline
```

Flags (same as trend-narration):

- `--only id,id` runs a subset;
- `--no-judge` skips the model-graded metrics;
- `--reps N` repeats each case;
- `--concurrency N` sets how many cases run at once (default 2);
- `--timeout-s N` sets the per-case wall-clock ceiling.

Runs resume at the (case, rep) key. A variant directory is one configuration
(`config.json`), and the runner refuses to mix another into it. After changing the
deterministic graders or a case's deterministic `expect` fields,
`node $F/regrade.mjs <variant>` re-scores stored outputs without any model calls.
`--rejudge` re-runs the judge.

### Asking the PC thread for a run

Cloud threads have no `cases.local.json` and no garmin-db writes, so they ask the PC session (through the
coordinator) with a request that names everything the run needs:

- the PR or branch to check out, and the text it changes (contract, agent, skill or rule);
- when it is checked out apart from the main checkout, the setup in **Running from a worktree** above
  (`.mcp.json`, `cases.local.json` and `harness.local.json` copied, `GARMIN_DATA_DIR` set, `v<N>/` copied back), since a run without it is graded anyway;
- the case kind (`run_note` or `conversation`, per `coach-incident-protocol.md` §3) and the case ids,
  normally the 2-3 the change should affect;
- the run count, normally one per case plus a second for a case that failed;
- the variant name, always `v<N>` (the next free number; `baseline` for the unchanged text), because
  `compare.mjs` and `indicators.mjs` only read `baseline` and `v<N>` directories;
- what to send back: `compare.mjs` output, per-case pass/fail with the judge's one-line reason, and
  `indicators.mjs` output.
