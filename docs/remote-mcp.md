# Remote MCP: the coach from Claude Code on the web

Use the coaching skills (`/coach`, `/daily-checkin`, `/run-debrief`, `/weekly-review`,
`/schedule-workout`) from a **Claude Code on the web** cloud session (claude.ai/code) while
the data stays in DuckDB on the home machine. Epic #1671.

This repository is public. This page and everything in the repo stay generic: the real
hostname, Access team, AUD tag, account identifiers and credentials live only in
`~/.config/garmin-remote/` on the home machine. Report a weakness through a **private
security advisory**, not a public issue.

The web site has its own remote instance on the same tunnel: [remote-web.md](remote-web.md).

## Architecture

```
cloud session (claude.ai/code, repo cloned from GitHub)
  └─ claude.ai custom connector "garmin-db"        ← authorization held by the claude.ai account
       └─ HTTPS → Cloudflare Access (managed OAuth) ← owner-only policy
            └─ Cloudflare Tunnel (cloudflared system service, remotely managed)
                 └─ 127.0.0.1 → garmin-mcp-remote (systemd --user)
                      └─ worker with GARMIN_MCP_TOOL_SCOPE=remote → home DuckDB
```

- The cloud session clones the repo, so skills, rules, `CLAUDE.md` and hooks load as-is.
  The local `.mcp.json` is not tracked, so no stdio server starts in the cloud.
- claude.ai passes its connectors into cloud sessions and authenticates them itself;
  connector hosts are reachable without a network-allowlist entry.
- **No secret goes in the cloud environment.** Environment variables there are readable by
  anyone who uses the environment; the connector's authorization stays with the account.
- **The home machine must be on.** There is no copy of the data in the cloud.

## Fail-closed layers (`garmin_mcp/remote_server.py`)

1. Loopback-only bind; a non-loopback bind refuses to start.
2. Every request must carry `Cf-Access-Jwt-Assertion`, verified at the origin: Access team
   signing keys, the application's `aud`, the team issuer, `exp`. No token → 401.
3. `Host` must be the public hostname (DNS-rebinding protection) → otherwise 421.
4. Tool scope enforced twice: the worker serves and dispatches only `remote=True` tools, and
   the shim refuses any other name before it reaches the worker. `reload_server` /
   `get_server_info` are not served.
5. Missing configuration (including `GARMIN_DATA_DIR`) refuses to start.

Each call writes one audit line (tool, argument **names**, outcome; never values):
`journalctl --user -u garmin-mcp-remote | grep garmin_mcp.remote.audit`.

## Exposed tools

Opt-in per tool with `ToolDef(remote=True)`; the list is pinned by
`tests/snapshots/remote_tools.json` and marked `Remote: yes` in
[mcp-tools-reference.md](mcp-tools-reference.md). Everything except what acts on the home
machine or deletes on the Garmin account (#1689): Access already limits the connector to the
owner and `query_db` reads the whole DB, so closing reads protects nothing. Every remote DB
write keeps history (append-only rows, profile / training-block snapshots, deactivated rule
rows) or only sets prescription fields; a run_note goes through
`insert_section_analysis_dict`, which runs the schema / emoji / grounding gate first.
Garmin calendar writes (`schedule_weekly_prescriptions`, dry run first; `schedule_custom_workout`)
touch `[MCP]` workouts only. Not exposed: `export` (files on the home machine),
`rename_workout` and `cleanup_generated_workouts` (rename / delete Garmin workouts), and the
server tools `reload_server` / `get_server_info`.

To expose another tool: set `remote=True`, update the snapshot, and get the PR reviewed by
the owner (no auto-merge for scope changes).

Home-only in a cloud session — each skill says what it does instead:
| Step | Cloud session |
|---|---|
| `export` + Python | aggregate with `query_db` |
| `cleanup_generated_workouts` | registration already runs the same cleanup |
| `trend-narration` (uv scripts) | skipped; the pending period is reported |

## claude.ai skills (chat and Claude Duet routines)

Outside a cloud session the repo is not cloned, so `.claude/skills/` and `.claude/rules/` are
not loaded. Skills meant for claude.ai itself (a chat, or the morning check-in routine in
Claude Duet) live in `docs/claude-ai-skills/<name>/SKILL.md`: self-contained copies that
carry the coaching posture inline and name tools without the `mcp__garmin-db__` prefix.

| Skill | Source in Claude Code | Starts with |
|---|---|---|
| [daily-checkin](claude-ai-skills/daily-checkin/SKILL.md) | `.claude/skills/daily-checkin/SKILL.md` | `catch_up_ingest(domains=["wellness", "energy"], end_date=<today>)` |

Install: zip the skill folder (`cd docs/claude-ai-skills && zip -r daily-checkin.zip daily-checkin`)
and upload it from **Plugins → Add → Upload plugin** (claude.ai/plugins; older layouts: Customize → Skills → + → Upload a skill). Skills need code execution enabled (Settings → Capabilities). The frontmatter `description` must stay within 200 characters. It needs the `garmin-db` connector from Setup
step 4 enabled for the chat or routine. A routine run asks the leg-symptom question at the end
of its answer instead of waiting for a reply first.

**Keep the copies in step**: a change to a Claude Code coaching skill's steps or tool calls
goes into its claude.ai copy in the same PR, then the zip is uploaded again.

## Setup (home machine)

1. Cloudflare: a tunnel routing the public hostname to `http://127.0.0.1:<port>`, and an
   Access self-hosted application on that hostname with managed OAuth, dynamic client
   registration limited to claude.ai's callback, and an owner-only policy.
   `cloudflared service install` runs the tunnel as a system service.
2. Config, outside git:
   ```bash
   mkdir -p -m 700 ~/.config/garmin-remote
   cp deploy/remote/env.example ~/.config/garmin-remote/env   # fill in, chmod 600
   ```
   Garmin ingest / calendar tools also need `GARMIN_EMAIL` / `GARMIN_PASSWORD` in
   `~/.config/garmin-remote/garmin.env` (chmod 600); without it, the other tools still work.
   The local launcher (`scripts/start-mcp-server.sh`) reads the same file, so the desktop
   app — which does not inherit `~/.zshrc` — gets the credentials from one place. A value
   already in the environment wins; `GARMIN_CREDENTIALS_FILE` overrides the path.
3. Service:
   ```bash
   cp deploy/remote/garmin-mcp-remote.service.example ~/.config/systemd/user/garmin-mcp-remote.service
   systemctl --user daemon-reload && systemctl --user enable --now garmin-mcp-remote
   loginctl enable-linger "$USER"
   ```
4. claude.ai → Settings → Connectors → add a custom connector **named `garmin-db`** with
   `https://<public host>/mcp`, OAuth fields empty, and sign in through Access.
   The name matters: cloud-session tools are named `mcp__<connector name>__<tool>`, so
   `garmin-db` gives the same `mcp__garmin-db__*` names the skills use at home.
5. Check from a new cloud session: ask it to list its `mcp__garmin-db__` tools.

## Operating

| Command | Effect |
|---|---|
| `bash scripts/remote-mcp.sh status` | unit, tunnel, loopback probe (expects 401) |
| `bash scripts/remote-mcp.sh down` | **kill switch**: every remote call fails; no sudo |
| `bash scripts/remote-mcp.sh up` | start again |
| `bash scripts/remote-mcp.sh restart` | **after merging handler / ingest-path code**, otherwise remote calls run the old worker |
| `sudo systemctl stop cloudflared` | also take the tunnel down |

The unit runs from the main checkout, so sync main before `restart`.

## Alternatives considered

- **Remote Control** (driving the home Claude Code session from claude.ai/code): no
  development and every tool works, but a compromised account would get a shell on the home
  machine. The connector limits that to the exposed tools.
- **Copying the data to the cloud** (cloud DB or snapshots): health data leaves the home
  machine, and writes would need syncing back.
