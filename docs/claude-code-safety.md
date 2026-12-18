# Claude Code safety settings

What stops Claude Code from doing something that cannot be taken back, in each
place it runs, and the user-level settings that are not in this repository
(#1709, Epic #1703).

The question behind every setting here: *if Claude gets this wrong once, can it
be taken back?* Wrong code can (CI and review catch it). A leaked Garmin
password, a deleted DuckDB file or a force push cannot, so those are stopped by
the environment rather than by instructions.

## Where Claude Code runs, and what guards it

| Where | Boundary | Repo hooks / deny rules | Last line |
|-------|----------|-------------------------|-----------|
| Docker sandbox (`docker/run.sh`, the default) | Container + egress allowlist firewall ([`docker/README.md`](../docker/README.md)) | Yes (`.claude/settings.json`) | CI + ruleset (`ci-guard`, `owner-gate`) |
| Directly on the host (no Docker) | Claude Code's `/sandbox`, if you enable it (below) | Yes | CI + ruleset |
| Claude Code on the web / Projects threads | Fresh cloud container, no `data/`, no Garmin credentials | **No**: threads do not load `.claude/settings.json`, so neither the guard hooks nor deny rules apply | CI + ruleset, and the rules in `.claude/rules/` |

In the Docker sandbox Claude Code's own Bash sandbox is pinned off on purpose:
bubblewrap cannot run under the container's hardening, and the container
firewall is the stronger boundary. See
[`docker/README.md`](../docker/README.md#claude-codes-built-in-sandbox-pinned-off).

## Running directly on the host: enable `/sandbox`

Outside Docker nothing isolates what a command starts. `npm test` or a
dependency's install script can read `.env` or `~/.garth` and send it out, and
deny rules only see the command text, not what the script does. Turn on the
sandbox in your **user** settings (`~/.claude/settings.json`), not in the
repository:

```json
{
  "sandbox": {
    "enabled": true,
    "autoAllowBashIfSandboxed": false,
    "allowUnsandboxedCommands": false,
    "failIfUnavailable": true,
    "credentials": {
      "envVars": [
        { "name": "GARMIN_EMAIL", "mode": "deny" },
        { "name": "GARMIN_PASSWORD", "mode": "deny" },
        { "name": "GARMINTOKENS", "mode": "deny" },
        { "name": "GITHUB_TOKEN", "mode": "deny" }
      ]
    }
  }
}
```

- `failIfUnavailable`: if the sandbox cannot start, Claude Code refuses to run
  commands instead of running them unsandboxed.
- Do not add the test runner or broad entries like `"docker *"` to
  `excludedCommands`; an excluded command runs with no isolation at all.
- Check it works: ask Claude to run `touch ../hello.txt`. It must fail.
- Git over SSH does not work inside the sandbox. Use HTTPS for `origin`, or push
  from a terminal outside Claude Code.
- The sandbox is not a security boundary against a hostile repository: a
  cloned repo's `.claude/settings.json` can loosen it. Read that file before you
  start Claude Code in a repository you did not write.

## Auto mode and old allow rules

Auto mode's classifier blocks risky commands (force push, `git reset --hard`)
unless you asked for them. A specific allow rule saved from an old "don't ask
again" prompt bypasses the classifier entirely: `Bash(git push *)` lets
`git push --force` through too.

1. Open `~/.claude/settings.json` and the gitignored `settings.local.json` in this repo's `.claude` directory,
   and delete broad `allow` entries, especially `Bash(git push *)`,
   `Bash(rm *)`, `Bash(gh api *)` and `Bash(uv run *)`.
2. Run `/auto-mode-setup`, then `claude auto-mode critique` to review what the
   classifier will allow.
3. If you customise `autoMode` (`environment`, `allow`, `soft_deny`,
   `hard_deny`), keep `"$defaults"` in each list; without it your list replaces
   Anthropic's defaults instead of adding to them.

Auto mode lowers the risk; it does not remove it. Changes to anything outside
this repository (Garmin Connect, GitHub settings, the host) still need your own
look.

## What the repository enforces

- Guard hooks (`.claude/hooks/guard-*.sh`): force push, push to `main`, deleting
  `data/` / `result/` / `*.duckdb`, `git commit --no-verify`, and any `gh`
  command touching the `owner-approved` label ask you first. Commits on `main`
  are refused. A hook that cannot parse its input stops instead of passing.
- Stop hook (`.claude/hooks/on-stop.sh`): when Claude tries to finish a local
  session, it runs `scripts/check.sh` on what changed and sends Claude back to
  work if a check fails. After three failures in a row it lets Claude stop and
  says so. Cloud sessions skip it; CI is the check there.
- `owner-gate` in CI: a PR touching hooks, settings, CI, `docker/`, dependency
  manifests, migrations or the acceptance tests (`tests/acceptance/`) merges only after you add `owner-approved` at its
  current head. Claude acts with your GitHub token, so it cannot be told apart
  from you on GitHub; the label is yours to add.
- Daily DuckDB snapshots outside the data directory: see
  [`maintenance.md`](maintenance.md#duckdb-backups-1708).
