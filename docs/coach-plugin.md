# Coach plugin: the coaching skills in claude.ai chat and Claude Duet

The coaching skills run in claude.ai chat (web, desktop, mobile) and Claude Duet as the
`garmin-coach` plugin. This repository is its marketplace. Issue #1755.

## How it fits together

```
.claude/skills/<skill>/  +  .claude/rules/ , .claude/agents/   ← the source (local Claude Code reads these)
plugins/manifest.json                                          ← which skills each plugin carries
        │  uv run python scripts/build-plugins.py
        ▼
plugins/garmin-coach/skills/<skill>/SKILL.md                   ← built copy, committed
plugins/garmin-coach/skills/<skill>/references/*.md            ← rule / agent files the skill points to
.claude-plugin/marketplace.json                                ← the marketplace catalog
        │  merge to main → claude.ai syncs the marketplace
        ▼
claude.ai account → chat, Claude Duet, Cowork, Claude Code
```

- The build copies each listed skill, bundles every `.claude/rules/` or `.claude/agents/` file it
  points to (and the files those point to) under the skill's `references/`, and rewrites the paths.
  A path into `.claude/` that it cannot bundle (a workflow, a hook) stops the build.
- No `version` is written, so each commit to `main` is an update.
- Data comes through the `garmin-db` custom connector ([remote-mcp.md](remote-mcp.md)): the home
  machine must be on. Every tool the skills call is served remotely; `export` and
  `cleanup_generated_workouts` are not, and the skills say what to do without them.
- Chat and Duet have no `Workflow`, subagents or `AskUserQuestion`. Each skill says what to do
  without them in its own text (for example `/analyze-activity` writes the run_note in the
  session and stores it through the same grounding gate).

## Install once (owner)

1. claude.ai → **Customize → Plugins → Add → Add marketplace** → `yamakii/garmin-performance-analysis`.
2. Turn on **Sync automatically** for that marketplace.
3. Add `garmin-coach` from the marketplace. Check its **Connectors** tab: `garmin-db` must show
   **Connected**.
4. Remove the older manually uploaded `daily-checkin` skill, so the plugin's copy is the only one.
   A Duet routine that named it should name `garmin-coach:daily-checkin`.

Local Claude Code also receives the synced plugin, so `/garmin-coach:coach` appears beside the
repo's own `/coach`. To hide the duplicates on the PC, run `/plugin disable garmin-coach` there.

## Add, remove or change a skill

1. Edit the skill under `.claude/skills/` (or a rule it points to) as usual.
2. A new skill goes into `plugins/manifest.json`: a plugin's `skills`, or `not_distributed` for a
   development skill that needs a repo checkout. A removed skill comes out of the list.
3. `uv run python scripts/build-plugins.py`, then commit the source and the built files together.

`tests/docs/test_coach_plugin.py` fails when a skill is in neither list, when the committed build
differs from a fresh one, or when a built file still points into `.claude/`.
