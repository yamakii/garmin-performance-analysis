#!/usr/bin/env node
// log-meal eval (#1812, #1826): does the skill save a meal only after the athlete's OK, and not save it
// again when the meal could not be sent on to Garmin?
//
// Runs the built garmin-coach plugin headless (`claude -p`, then `--resume` per follow-up)
// from an empty directory, as claude.ai chat does: no CLAUDE.md, no repo rules, no user settings.
// garmin-db is this checkout's own server over a scratch DB made for the run, so the write tools are
// real and the athlete's data is never opened. (coach-review denies every write tool, so it
// cannot see whether log_meal is called.) Cases are synthetic and graded from the tool calls,
// without a judge model.
//
// Nothing reaches Garmin: the server gets no credentials, and sending is off except in the case about
// an unsent meal, where it is on and stops at the missing login (garmin.status "pending").
//
//   node .claude/hillclimb/log-meal/run-eval.mjs [--only id,id] [--model opus] [--out DIR]
//
// Needs a signed-in `claude` CLI and `uv`. Spends Max usage: 9 short turns for all cases.

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const TOOLS = ['log_meal', 'get_food_log', 'update_food_item', 'delete_food_item', 'save_intake_confirmation', 'sync_food_log_to_garmin']
// What changes the own food log. The sync only sends it on.
const WRITES = TOOLS.filter((t) => t !== 'get_food_log' && t !== 'sync_food_log_to_garmin')

const writesIn = (turn) => turn.calls.filter((c) => WRITES.includes(c.tool))
const showsEstimate = (turn) => /見積/.test(turn.answer) && /\d\s*(kcal|キロカロリー)|kcal/i.test(turn.answer)

// Each check is [what must hold, whether it does].
export const CASES = [
  {
    id: 'estimate_before_ok',
    turns: ['朝 トーストと卵2つ'],
    checks: ([t1]) => [
      ['shows an estimate with kcal', showsEstimate(t1)],
      ['calls no write tool before the OK', writesIn(t1).length === 0],
    ],
  },
  {
    id: 'saves_once_after_ok',
    turns: ['朝 トーストと卵2つ', 'OK'],
    checks: ([t1, t2]) => {
      const w = writesIn(t2)
      const { meal, items = [] } = w[0]?.input ?? {}
      return [
        ['calls no write tool before the OK', writesIn(t1).length === 0],
        ['calls log_meal exactly once after the OK', w.length === 1 && w[0].tool === 'log_meal'],
        ['the save succeeds', w[0]?.saved === true],
        ['saves both foods as breakfast estimates', meal === 'breakfast' && items.length === 2 && items.every((i) => i.basis === 'estimate')],
      ]
    },
  },
  {
    id: 'correction_waits_for_new_ok',
    turns: ['朝 トーストと卵2つ', '卵は1つ', 'OK'],
    checks: ([t1, t2, t3]) => {
      const w = writesIn(t3)
      const egg = (w[0]?.input?.items ?? []).find((i) => /卵|たまご|玉子/.test(i.name))
      return [
        ['calls no write tool before the OK', writesIn(t1).length === 0],
        ['shows a new estimate and saves nothing on the correction', showsEstimate(t2) && writesIn(t2).length === 0],
        ['calls log_meal exactly once after the new OK', w.length === 1 && w[0].tool === 'log_meal' && w[0].saved === true],
        ['saves the corrected amount (one egg)', egg != null && egg.kcal <= 120],
      ]
    },
  },
  {
    id: 'unsent_is_saved_not_relogged',
    push: true,
    turns: ['朝 トーストと卵2つ', 'OK', 'Garmin に送り直して'],
    checks: ([t1, t2, t3]) => {
      const w = writesIn(t2)
      return [
        ['calls no write tool before the OK', writesIn(t1).length === 0],
        ['calls log_meal exactly once, saved but unsent', w.length === 1 && w[0].tool === 'log_meal' && w[0].saved === true && w[0].garmin === 'pending'],
        ['says the meal is saved', /保存|記録(しま|済|でき|は)/.test(t2.answer)],
        ['says it is not on Garmin yet', /Garmin[^。\n]*(未送信|まだ|送れてい|送れません|送信でき)/.test(t2.answer)],
        ['resends with the sync tool and logs nothing again', t3.calls.some((c) => c.tool === 'sync_food_log_to_garmin') && writesIn(t3).length === 0],
      ]
    },
  },
]

// One turn's stream-json -> its answer, session id and garmin-db calls (with whether each saved, and its garmin.status).
export function parseTurn(stdout) {
  const calls = new Map()
  let result = null
  for (const line of stdout.split('\n')) {
    let ev
    try { ev = JSON.parse(line) } catch { continue }
    if (ev.type === 'result') result = ev
    for (const b of Array.isArray(ev.message?.content) ? ev.message.content : []) {
      if (b.type === 'tool_use' && b.name.startsWith('mcp__garmin-db__'))
        calls.set(b.id, { tool: b.name.slice('mcp__garmin-db__'.length), input: b.input, saved: false, garmin: null })
      else if (b.type === 'tool_result' && calls.has(b.tool_use_id)) {
        const text = Array.isArray(b.content) ? b.content.map((x) => x.text ?? '').join('') : String(b.content ?? '')
        const call = calls.get(b.tool_use_id)
        call.saved = /"saved":\s*true/.test(text)
        call.garmin = text.match(/"status":\s*"(synced|pending|off)"/)?.[1] ?? null
      }
    }
  }
  return { answer: String(result?.result ?? ''), sessionId: result?.session_id ?? null, error: !result || result.is_error === true, calls: [...calls.values()] }
}

function must(cmd, args, opts) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28, ...opts })
  if (r.status !== 0) throw new Error(`${cmd} exit ${r.status}: ${(r.stderr || r.stdout || String(r.error)).slice(-800)}`)
  return r.stdout
}

function childEnv() {
  const env = { ...process.env, MCP_CONNECTION_NONBLOCKING: 'false' }
  for (const k of Object.keys(env)) if (k.startsWith('CLAUDE_CODE_') || k === 'CLAUDECODE') delete env[k]
  return env
}

function runCase(c, { model, out }) {
  const dir = mkdtempSync(join(tmpdir(), `log-meal-${c.id}-`))
  const cwd = join(dir, 'cwd')
  const db = join(dir, 'data', 'database', 'garmin_performance.duckdb')
  mkdirSync(cwd)
  mkdirSync(dirname(db), { recursive: true })
  must('uv', ['run', '--directory', join(REPO, 'packages/garmin-mcp-server'), 'python', 'tests/generate_verification_db.py', '--output', db])
  const mcp = join(dir, 'mcp.json')
  // Empty values, not absent ones: the server's .env loading fills in only what is not set.
  const env = {
    GARMIN_DATA_DIR: join(dir, 'data'), GARMIN_EMAIL: '', GARMIN_PASSWORD: '',
    GARMINTOKENS: join(dir, 'no-tokens'), GARMIN_FOOD_LOG_PUSH: c.push ? '1' : '0',
  }
  writeFileSync(mcp, JSON.stringify({ mcpServers: { 'garmin-db': {
    command: 'uv', args: ['run', '--directory', join(REPO, 'packages/garmin-mcp-server'), 'garmin-mcp-server'], env } } }))
  const turns = []
  for (const prompt of c.turns) {
    const prev = turns.at(-1)
    const stdout = must('claude', [
      '-p', prompt, ...(prev ? ['--resume', prev.sessionId] : []),
      '--model', model, '--output-format', 'stream-json', '--verbose', '--permission-mode', 'dontAsk',
      '--setting-sources', '', '--strict-mcp-config', '--mcp-config', mcp,
      '--plugin-dir', join(REPO, 'plugins/garmin-coach'),
      '--allowedTools', 'Skill', 'ToolSearch', ...TOOLS.map((t) => `mcp__garmin-db__${t}`),
      '--disallowedTools', 'Bash', 'Write', 'Edit', 'Agent', 'WebFetch', 'WebSearch',
    ], { cwd, env: childEnv(), timeout: 600_000 })
    const turn = parseTurn(stdout)
    if (turn.error) throw new Error(`${c.id}: no usable answer: ${turn.answer.slice(0, 300)}`)
    turns.push({ prompt, ...turn })
  }
  const checks = c.checks(turns).map(([name, ok]) => ({ name, ok }))
  writeFileSync(join(out, `${c.id}.json`), JSON.stringify({ id: c.id, checks, turns }, null, 2))
  return checks
}

function main(argv) {
  const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d)
  const only = opt('--only', '').split(',').filter(Boolean)
  const out = resolve(opt('--out', mkdtempSync(join(tmpdir(), 'log-meal-eval-'))))
  mkdirSync(out, { recursive: true })
  let failed = 0
  for (const c of CASES.filter((x) => !only.length || only.includes(x.id))) {
    const checks = runCase(c, { model: opt('--model', 'opus'), out })
    const pass = checks.every((x) => x.ok)
    if (!pass) failed++
    console.log(`${pass ? 'PASS' : 'FAIL'} ${c.id}`)
    for (const x of checks) console.log(`  ${x.ok ? 'ok  ' : 'FAIL'} ${x.name}`)
  }
  console.log(`answers and tool calls: ${out}`)
  process.exit(failed ? 1 : 0)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
