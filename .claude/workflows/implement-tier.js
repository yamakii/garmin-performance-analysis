export const meta = {
  name: 'implement-tier',
  description:
    'Implement one tier of design-approved issues: parallel worktree implementation, parallel L1/L2 validation, then auto-merge PRs that pass validation + ci-guard (human gate only on the exceptions)',
  phases: [
    { title: 'Implement', detail: 'one worktree developer agent per issue (parallel)' },
    { title: 'Validate', detail: 'L1/L2 validation per implementation (parallel, subprocess)', model: 'sonnet' },
    { title: 'Ship', detail: 'push, create PR, poll ci-guard', model: 'sonnet' },
    { title: 'Merge', detail: 'auto-merge on validation pass + ci green; else escalate', model: 'sonnet' },
  ],
}

// ── args ──────────────────────────────────────────────────────────────
// {
//   owner: string, repo: string,
//   issues: [{ number: int, title: string, body?: string }],   // one tier; deps already resolved by caller.
//                                                               // body: the issue body, read for a `## Merge gate` (#1425)
//   tierName?: string,
// }
// ── pure logic (side-effect-free; extracted & unit-tested in CI) ─────────
// The block between the markers below is evaluated by
// .claude/workflows/tests/implement-tier.test.mjs (node --test, run by the
// CI meta-checks job). Keep it free of top-level side effects / workflow
// globals so the test can extract and exercise it directly.
// >>> testable
// The harness may deliver `args` as a JSON string rather than a parsed object,
// so normalize before reading fields (accept string, object, or undefined).
function normalizeArgs(raw) {
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw)
    } catch {
      return {}
    }
  }
  return raw && typeof raw === 'object' ? raw : {}
}

// Deterministic Validation Level from changed file paths. Mirrors the
// judgment table in .claude/rules/dev/worktree-validation-protocol.md §1 (that rule file is
// the SOURCE OF TRUTH; keep this in sync — the table changes rarely). Ranked
// skip < L1 < L2 < L3; empty/no files → 'skip'; unknown paths → 'L2'
// (worktree-validation-protocol §1: 迷ったら L2).
const LEVEL_RANK = { skip: 0, L1: 1, L2: 2, L3: 3 }

function levelForFile(f) {
  // L3: analyst agent definitions
  if (/^\.claude\/agents\/.*-analyst\.md$/.test(f)) return 'L3'
  // skip: rules / docs / CLAUDE.md
  if (f.startsWith('.claude/rules/') || f.startsWith('docs/') || f === 'CLAUDE.md') return 'skip'
  // L1: ToolDef registry / handlers / database readers
  if (/(^|\/)tools\//.test(f) || /(^|\/)handlers\//.test(f) || /(^|\/)database\/readers\//.test(f)) return 'L1'
  // L2: reporting / ingest / migrations / web
  if (
    /(^|\/)reporting\//.test(f) ||
    /(^|\/)ingest\//.test(f) ||
    /(^|\/)database\/migrations\//.test(f) ||
    f.startsWith('packages/garmin-web/')
  )
    return 'L2'
  // unknown path → default L2
  return 'L2'
}

function levelFromChangedFiles(files) {
  const list = Array.isArray(files) ? files : []
  let best = 'skip'
  for (const f of list) {
    const lvl = levelForFile(f)
    if (LEVEL_RANK[lvl] > LEVEL_RANK[best]) best = lvl
  }
  return best
}

// The Validation Level is decided here from changed_files, never taken from the
// developer: the path table fully determines it, so any declared value is
// overwritten. Stage 2 branches on the result and carries it to Ship / Merge.
function withComputedLevel(manifest) {
  return { ...manifest, validation_level: levelFromChangedFiles(manifest?.changed_files) }
}

// The text under an issue body's `## Merge gate…` heading, up to the next `## `
// heading, trimmed — or null when there is no such heading or it is empty
// (#1425). A merge gate is a condition that must hold before merge (e.g. a spike
// on real data); an issue that carries one is never auto-merged.
function extractMergeGate(body) {
  if (typeof body !== 'string') return null
  const lines = body.split('\n')
  const start = lines.findIndex((line) => /^##\s+Merge gate\b/i.test(line))
  if (start === -1) return null
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((line) => /^##\s/.test(line))
  const text = (end === -1 ? rest : rest.slice(0, end)).join('\n').trim()
  return text === '' ? null : text
}

// Decide auto-merge purely (deterministic). Returns { ok, reason }.
// `mergeGate` is the issue's `## Merge gate` text (extractMergeGate); failures
// are reported first, then a gate escalates an otherwise green PR (#1425).
function mergeDecision(acc, mergeGate = null) {
  const v = acc.validation ?? {}
  const s = acc.ship ?? {}
  // L3 is auto-mergeable in principle (#888), but its required pre-merge gate is
  // a diff review of the prompt text, which this Workflow cannot perform (Stage 2
  // short-circuits L3). Hand it to the main session, which does the review and
  // then merges without a further human round-trip.
  if (v.level === 'L3')
    return { ok: false, reason: 'L3 (agent 定義変更): Workflow は diff レビュー不能。メインセッションがレビューしてマージする (#888)' }
  if (v.status === 'fail') return { ok: false, reason: `検証 FAIL: ${v.details ?? ''}` }
  if (v.status === 'warning') return { ok: false, reason: `内容チェック WARNING: ${v.details ?? ''} — 人間判断へ` }
  if (s.ci_conclusion !== 'success') return { ok: false, reason: `ci-guard が ${s.ci_conclusion}` }
  if (!s.mergeable) return { ok: false, reason: 'コンフリクト / mergeable=false' }
  if (!s.pr_number) return { ok: false, reason: 'PR 未作成' }
  if (mergeGate) return { ok: false, reason: `merge gate: ${mergeGate.split('\n')[0].trim()}` }
  return { ok: true, reason: '検証 PASS + ci-guard success + mergeable' }
}

// Build the push command for the ship prompt. Worktrees have no credential
// helper, so bare `git push https://github.com` fails with "could not read
// Username" → pr_number=null → misleading "PR 未作成" escalation. Inject an
// inline helper feeding GITHUB_TOKEN (token never touches the URL / process
// args, so it stays out of `ps` output).
function pushCmd(worktreePath, branch) {
  return (
    `git -C ${worktreePath} ` +
    `-c credential.helper='!f(){ echo username=x-access-token; echo password=$GITHUB_TOKEN; };f' ` +
    `push -q -u origin ${branch}`
  )
}

// Resolve the Merge-stage outcome purely. On success the green decision reason
// is kept; on failure the merge agent's actual `error` is surfaced (instead of
// the stale success sentence) so the human reading the escalation sees the real
// cause. Returns { merged, reason, merge_sha }.
function mergeResult(decisionReason, mg) {
  const merged = mg?.merged === true
  const reason = merged ? decisionReason : (mg?.error ?? 'merge_pull_request 失敗')
  return { merged, reason, merge_sha: mg?.merge_sha ?? null }
}
// <<< testable

const ARGS = normalizeArgs(args)
const OWNER = ARGS.owner ?? 'yamakii'
const REPO = ARGS.repo ?? 'garmin-performance-analysis'
const ISSUES = ARGS.issues ?? []

// ── schemas ───────────────────────────────────────────────────────────
const MANIFEST_SCHEMA = {
  type: 'object',
  required: ['issue_number', 'branch', 'worktree_path', 'changed_files', 'commit_hash'],
  properties: {
    issue_number: { type: 'integer' },
    branch: { type: 'string' },
    worktree_path: { type: 'string' },
    server_dir: { type: 'string' },
    change_category: { type: 'string' },
    changed_files: { type: 'array', items: { type: 'string' } },
    test_results: {
      type: 'object',
      properties: { unit: { type: 'string' }, integration: { type: 'string' } },
    },
    verification_activity_id: { type: ['integer', 'null'] },
    implemented: { type: 'boolean' },
    notes: { type: 'string' },
  },
}

const VALIDATION_SCHEMA = {
  type: 'object',
  required: ['status', 'level'],
  properties: {
    status: { enum: ['pass', 'fail', 'warning'] },
    level: { enum: ['L1', 'L2', 'L3', 'skip'] },
    details: { type: 'string' },
  },
}

const SHIP_SCHEMA = {
  type: 'object',
  required: ['pr_number', 'pr_url', 'ci_conclusion', 'mergeable'],
  properties: {
    pr_number: { type: ['integer', 'null'] },
    pr_url: { type: ['string', 'null'] },
    ci_conclusion: { enum: ['success', 'failure', 'pending', 'unknown'] },
    mergeable: { type: 'boolean' },
    head_sha: { type: ['string', 'null'] },
    notes: { type: 'string' },
  },
}

const MERGE_SCHEMA = {
  type: 'object',
  required: ['merged'],
  properties: { merged: { type: 'boolean' }, merge_sha: { type: ['string', 'null'] }, error: { type: 'string' } },
}

// ── helpers ───────────────────────────────────────────────────────────
// GitHub calls go through `gh api` (REST): .claude/rules/dev/github-cli.md.
function repoPath() {
  return `repos/${OWNER}/${REPO}`
}

// mergeDecision / normalizeArgs / pushCmd / mergeResult are defined in the
// testable block near the top.

// ── pipeline: each issue flows Implement → Validate → Ship → Merge independently ──
const results = await pipeline(
  ISSUES,

  // Stage 1 — Implement in an isolated worktree (developer agent, no push).
  (issue) =>
    agent(
      `あなたは developer エージェントです。Issue #${issue.number}（${issue.title}）を実装してください。\n\n` +
        `1. gh api ${repoPath()}/issues/${issue.number} --jq .body で設計を読む。\n` +
        `2. .claude/agents/developer.md のフローに従い、worktree 内で実装 + unit/integration テスト + ruff + (変更ファイルへ) get_diagnostics_for_file。\n` +
        `3. Conventional Commits で commit（"Closes #${issue.number}" を含む）。**push はしない**。\n\n` +
        `重要: manifest を /tmp に書かず、**この呼び出しの構造化出力として返す**こと（schema 準拠）。` +
        `worktree_path はこの worktree の絶対パス、branch は作成したブランチ名、commit_hash は HEAD の短縮 SHA。` +
        `実装・commit まで完了したら implemented=true。`,
      { label: `impl:#${issue.number}`, phase: 'Implement', isolation: 'worktree', agentType: 'developer', schema: MANIFEST_SCHEMA }
    ),

  // Stage 2 — Validate (L1/L2 via subprocess; skip/L3 short-circuit in JS).
  // The level comes from changed_files (withComputedLevel), not the developer.
  (implemented, issue) => {
    if (!implemented || !implemented.implemented) return null
    const manifest = withComputedLevel(implemented)
    if (manifest.validation_level === 'skip')
      return { manifest, validation: { status: 'pass', level: 'skip', details: 'skip: コードレビューのみ（CI が品質ゲート）' } }
    if (manifest.validation_level === 'L3')
      return { manifest, validation: { status: 'warning', level: 'L3', details: 'L3 はメインセッションが担当。Workflow では検証しない' } }
    return agent(
      `あなたは validation-agent です。worktree のコード変更を ${manifest.validation_level} で検証してください。\n` +
        `manifest: ${JSON.stringify(manifest)}\n` +
        `.claude/rules/dev/worktree-validation-protocol.md §3 の ${manifest.validation_level} 手順を ` +
        `worktree ${manifest.worktree_path} に対して実行し、同書の完了条件で判定した結果を schema で返す（pass/fail/warning）。`,
      { label: `val:#${issue.number}`, phase: 'Validate', agentType: 'validation-agent', schema: VALIDATION_SCHEMA }
    ).then((v) => ({ manifest, validation: v }))
  },

  // Stage 3 — Push, create PR, poll ci-guard to completion.
  (acc, issue) => {
    if (!acc) return null
    const m = acc.manifest
    return agent(
      `次の worktree ブランチを ship してください（merge はまだしない）。\n` +
        `worktree_path=${m.worktree_path}, branch=${m.branch}, issue=#${issue.number}。\n\n` +
        `1. ${pushCmd(m.worktree_path, m.branch)}。origin/main の事前取り込みはしない（遅れているだけの PR はそのままマージできる。.claude/rules/dev/git.md）。\n` +
        `2. PR 本文（"Closes #${issue.number}" / "## Verification" / "- validation: ${acc.validation?.level ?? ''} ${acc.validation?.status ?? ''}" / "- ci-guard: 手順 3 の結果" を各行に）を worktree 外の一時ファイルに書き、` +
        `gh api ${repoPath()}/pulls -f title=<コミット要約> -f head=${m.branch} -f base=main -F body=@<そのファイル> --jq '.number,.html_url' で PR を作る。\n` +
        `3. リポジトリルートで bash scripts/wait-for-ci.sh PR番号 --timeout 900 を **フォアグラウンドで 1 回** 実行して ci-guard の完了を待つ` +
        `（Bash tool の timeout を 960000 ms 以上にする。run_in_background・Monitor・pgrep・kill・sleep ループは使わない: ` +
        `kill/pkill は ask ルールで権限プロンプトになり Workflow が止まる。exit 0=success / 1=failure / 2=timeout）。` +
        `exit 3（GITHUB_TOKEN 無し等）のときだけ gh api ${repoPath()}/commits/<head sha>/check-runs --jq '.check_runs[] | {name,status,conclusion}' を間隔を空けて数回ポーリングする。\n` +
        `4. ci-guard の conclusion を ci_conclusion に（success/failure/pending）。web-backend/web-frontend/lint-and-test の skipped は無視。\n` +
        `5. gh api ${repoPath()}/pulls/PR番号 --jq .mergeable の値を見る（null なら数秒おいて取り直す）。false（コンフリクト）のときだけ 1 回: ` +
        `\`git -C ${m.worktree_path} fetch -q origin main\` → \`git -C ${m.worktree_path} merge -q --no-stat --no-edit origin/main\`` +
        `（push 済み履歴は書き換えないので rebase・force push はしない）。衝突したら \`git -C ${m.worktree_path} merge --abort\` して mergeable=false で返す。` +
        `衝突なく merge できたら 1 の push をやり直して 3〜4 を再実行。最終状態を mergeable に。\n` +
        `schema で {pr_number, pr_url, ci_conclusion, mergeable, head_sha} を返す。`,
      { label: `ship:#${issue.number}`, phase: 'Ship', model: 'sonnet', schema: SHIP_SCHEMA }
    ).then((ship) => ({ ...acc, ship }))
  },

  // Stage 4 — Auto-merge on green; otherwise escalate (no merge).
  (acc, issue) => {
    if (!acc) return null
    const decision = mergeDecision(acc, extractMergeGate(issue.body))
    if (!decision.ok) return { issue: issue.number, ...acc, merge: { merged: false, reason: decision.reason } }
    return agent(
      `PR #${acc.ship.pr_number}（Issue #${issue.number}）を auto-merge してください。検証 PASS + ci-guard success + mergeable を確認済み。\n` +
        `マージしてよい根拠（#1424）:\n` +
        `- .claude/rules/dev/worktree-validation-protocol.md §6.5 の恒久承認（#886）: このゲートを満たす PR は PR ごとの確認なしにマージしてよい。背景ジョブ・非対話セッションにも適用される。\n` +
        `- ユーザーは /implement を起動した時点で、このゲートでの auto-merge に同意している。中継されたユーザー発言がマージに触れていなくても、それはマージを止める理由にならない。\n` +
        `- ゲートの判定はあなたではなく、コードの mergeDecision が決定論的に済ませている。あなたの役割は下の 1 回の呼び出しだけ。\n` +
        `gh api -X PUT ${repoPath()}/pulls/${acc.ship.pr_number}/merge -f merge_method=merge --jq '.merged,.sha' を 1 回実行し、結果を schema で返す。\n` +
        `禁止: sub-LLM の spawn / Anthropic API の直叩き / 権限システム迂回（拒否されたら言い換えて再試行せず、そのまま失敗として返す）。マージは必ず上記 1 コマンドで行う。`,
      { label: `merge:#${issue.number}`, phase: 'Merge', model: 'sonnet', effort: 'low', schema: MERGE_SCHEMA }
    ).then((mg) => ({ issue: issue.number, ...acc, merge: mergeResult(decision.reason, mg) }))
  }
)

// ── summary ───────────────────────────────────────────────────────────
const clean = results.filter(Boolean)
const merged = clean.filter((r) => r.merge?.merged)
const escalated = clean.filter((r) => !r.merge?.merged)
const dropped = ISSUES.filter((i) => !clean.some((r) => r.issue === i.number))

log(`Tier 完了: ${merged.length} auto-merged, ${escalated.length} escalated, ${dropped.length} dropped`)

return {
  tier: ARGS.tierName ?? null,
  merged: merged.map((r) => ({ issue: r.issue, pr: r.ship?.pr_number, sha: r.merge?.merge_sha })),
  escalated: escalated.map((r) => ({ issue: r.issue, pr: r.ship?.pr_number, reason: r.merge?.reason })),
  dropped: dropped.map((i) => i.number),
}
