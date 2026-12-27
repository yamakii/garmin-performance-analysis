#!/usr/bin/env node
// Print what the weekly narration runs with, read from the workflow itself.
//
//   node scripts/narration-prompt.mjs 2026-12-21 2026-12-27
//   → {"prompt": "...", "model": "opus", "effort": "medium", "temp_dir": "/tmp/..."}
//
// The unattended runner (garmin_mcp.scripts.weekly_narration, #1880) has no
// Workflow tool, so it runs the same prompt through `claude -p`. Reading it from
// trend-narration.js keeps one copy of the prompt, the model and the effort.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const WORKFLOW = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../.claude/workflows/trend-narration.js',
)

const [periodStart, periodEnd] = process.argv.slice(2)
const src = readFileSync(WORKFLOW, 'utf8')

const block = src.match(/\/\/ >>> testable\n([\s\S]*?)\n\s*\/\/ <<< testable/)
if (!block) throw new Error('testable block not found in trend-narration.js')
const { narrationPrompt, buildTrendTempDir } = new Function(
  `${block[1]}\nreturn { narrationPrompt, buildTrendTempDir }`,
)()

const call = src.match(/await agent\(narrationPrompt\(ctx\), \{([\s\S]*?)\n\}\)/)
const option = (name) => call?.[1].match(new RegExp(`^\\s*${name}: '([^']+)'`, 'm'))?.[1]
const model = option('model')
const effort = option('effort')
if (!model || !effort) throw new Error('narration model / effort not found in trend-narration.js')

const granularity = 'week'
const tempDir = buildTrendTempDir({ period_start: periodStart, period_end: periodEnd, granularity })
const prompt = narrationPrompt({ tempDir, periodStart, periodEnd, granularity })
console.log(JSON.stringify({ prompt, model, effort, temp_dir: tempDir }))
