export const meta = {
  name: 'trend-narration',
  description:
    'Prefetch a period-keyed longitudinal trend CONTEXT, generate coach narration (inline opus, medium effort), and save into trend_analyses',
  phases: [
    { title: 'Analyze', detail: 'inline opus/medium: prefetch CONTEXT to a file, narrate → trend.json' },
    { title: 'Finalize', detail: 'save into trend_analyses' },
  ],
}

// ── args ──────────────────────────────────────────────────────────────
// { period_start, period_end, granularity?, user_id? } (object or JSON string).
// granularity defaults to 'week'. Invoked by cron (after scheduled_sync detects
// a pending period via find_pending_trend_period) or manually for backfill.
//
// CONTEXT handoff is FILE-BASED (#1023): the deterministic layer
// (prefetch_trend_context, #790) is ~60KB (fitness_curve alone is ~43KB), so the
// narration agent redirects it into <temp_dir>/context.json with one Bash
// command and Reads it from there; the bundle never passes through a model's
// output. The temp dir is built here from the period (buildTrendTempDir), so no
// agent is needed just to create it. All accuracy-sensitive values (deltas,
// trend direction, fusion flags, headline_metrics incl. the deload prescription)
// are precomputed in the CONTEXT — the LLM only writes prose, so no fabricated
// "load is up 12%" verdicts (#714 ADR §4).
//
// ── pure logic (side-effect-free; extracted & unit-tested in CI) ─────────
// The block between the markers is evaluated by
// .claude/workflows/tests/trend-narration.test.mjs (node --test, meta-checks job).
// Keep it free of top-level side effects / workflow globals.
// >>> testable
// Normalize the harness arg (object | JSON string | undefined) to a stable shape.
// granularity is clamped to 'week' | 'month' ('week' default); user_id defaults.
function normalizeTrendArgs(raw) {
  const base = { period_start: null, period_end: null, granularity: 'week', user_id: 'default' }
  const fromObj = (o) => ({
    period_start: o.period_start ?? null,
    period_end: o.period_end ?? null,
    granularity: o.granularity === 'month' ? 'month' : 'week',
    user_id: o.user_id ?? 'default',
  })
  if (typeof raw === 'string') {
    const s = raw.trim()
    if (!s) return base
    try {
      const parsed = JSON.parse(s)
      if (parsed && typeof parsed === 'object') return fromObj(parsed)
    } catch {
      return base
    }
    return base
  }
  if (raw && typeof raw === 'object') return fromObj(raw)
  return base
}

// The period dates go into a shell command, so only plain ISO dates are accepted.
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

// Deterministic temp dir for one period (resume-safe: a re-run reuses the path
// and overwrites context.json / trend.json). Throws on anything that is not a
// plain ISO date or a known granularity, so an unexpanded shell expression or a
// missing arg fails before any agent runs.
function buildTrendTempDir(a) {
  for (const key of ['period_start', 'period_end']) {
    const v = a?.[key]
    if (typeof v !== 'string' || !ISO_DATE_PATTERN.test(v))
      throw new Error(`invalid ${key} ${JSON.stringify(v ?? null)}: expected YYYY-MM-DD`)
  }
  if (a.granularity !== 'week' && a.granularity !== 'month')
    throw new Error(`invalid granularity ${JSON.stringify(a.granularity ?? null)}: expected week | month`)
  return `/tmp/trend_${a.granularity}_${a.period_start}`
}

// One copy of the writing rules, shared with the weekly-narration skill that
// Claude Duet runs through the remote tools (#1880).
const WRITING_RULES = '.claude/skills/weekly-narration/writing-rules.md'

function narrationPrompt(ctx) {
  return (
    `期間 ${ctx.periodStart} 〜 ${ctx.periodEnd}（${ctx.granularity}）の縦断トレンドを、ランニングコーチとして解説してください。\n` +
    `**最初に Bash で CONTEXT をファイルへ書き出す**（数十 KB になるので、出力を自分で読み上げたり転記したりしない）:\n` +
    `   TD=${ctx.tempDir}; mkdir -p "$TD" && rm -f "$TD/context.json" "$TD/trend.json" && ` +
    `uv run --directory packages/garmin-mcp-server python -m garmin_mcp.scripts.prefetch_trend_context ` +
    `--period-start ${ctx.periodStart} --period-end ${ctx.periodEnd} --granularity ${ctx.granularity} > "$TD/context.json"\n` +
    `**続けて Read で ${ctx.tempDir}/context.json を読むこと**。空・JSON でない・"error" キーを含むときは、` +
    `trend.json を書かずにそのエラーを報告して終了する。\n` +
    `これが CONTEXT（prefetch バンドル, JSON）で、` +
    `トレンド値・回帰・融合フラグ・headline_metrics は全て決定的に計算済みです。` +
    `CONTEXT の全文を出力へ書き写す必要はありません。\n` +
    `**書き方の決まりは Read で ${WRITING_RULES} を読み、それに従うこと**（読めないときは trend.json を書かずに報告して終了する）。\n` +
    `headline_metrics / fusion_flags は CONTEXT の値をそのまま analysis_data に転記すること。\n` +
    `出力 JSON 構造:\n` +
    `{"granularity":"${ctx.granularity}","period_start":"${ctx.periodStart}","period_end":"${ctx.periodEnd}",` +
    `"analysis_data":{"narrative":"...","key_learnings":[...],"recommendations":[...],` +
    `"headline_metrics":{...転記...},"fusion_flags":{...転記...}}}\n` +
    `これを ${ctx.tempDir}/trend.json に保存すること（context.json と trend.json 以外のファイルは作らない）。\n` +
    `保存したら次を実行し、ok が true になるまで、problems に挙がった文を書き直して実行し直すこと（通らない下書きは登録で拒否される）:\n` +
    `   uv run --directory packages/garmin-mcp-server python -m garmin_mcp.scripts.save_trend_narration ${ctx.tempDir} --check`
  )
}

function mergeTrendPrompt(ctx) {
  return (
    `トレンド解説を DuckDB の trend_analyses に登録します。Bash で次を実行し、その JSON 出力をそのまま schema で返してください:\n` +
    `uv run --directory packages/garmin-mcp-server python -m garmin_mcp.scripts.save_trend_narration ${ctx.tempDir}\n` +
    `出力は {saved:bool, granularity, period_start} 形式。saved=false や例外は失敗として報告すること。`
  )
}

// <<< testable

const A = normalizeTrendArgs(args)

// ── schemas ───────────────────────────────────────────────────────────
const SAVE_SCHEMA = {
  type: 'object',
  required: ['saved'],
  properties: {
    saved: { type: 'boolean' },
    granularity: { type: ['string', 'null'] },
    period_start: { type: ['string', 'null'] },
  },
}

const ctx = {
  tempDir: buildTrendTempDir(A),
  periodStart: A.period_start,
  periodEnd: A.period_end,
  granularity: A.granularity,
}

// ── Phase Analyze: inline opus/medium — prefetch CONTEXT to a file, narrate → trend.json ──
phase('Analyze')
await agent(narrationPrompt(ctx), {
  label: 'trend-narration',
  phase: 'Analyze',
  // narration is the analytical core (why the trend moves, signal interplay),
  // kept inline (L2) rather than a new agent def (#792). opus at medium effort,
  // explicit rather than inherited from the session / user setting (#1395):
  // on the trend-narration eval (26 periods) it met every rule check the
  // sonnet-at-settings baseline did, in ~1/3 of the time (#1392).
  model: 'opus',
  effort: 'medium',
})

// ── Phase Finalize: save into trend_analyses ──
phase('Finalize')
// pure orchestration (reads trend.json, calls save tool) — haiku suffices.
const saved = await agent(mergeTrendPrompt(ctx), {
  label: 'save',
  phase: 'Finalize',
  model: 'haiku',
  schema: SAVE_SCHEMA,
})

log(`trend-narration 保存（${A.granularity} ${A.period_start}〜${A.period_end}）: saved=${saved?.saved}`)

return {
  status: saved?.saved ? 'done' : 'failed',
  granularity: A.granularity,
  period_start: A.period_start,
  period_end: A.period_end,
  saved: saved?.saved ?? false,
}
