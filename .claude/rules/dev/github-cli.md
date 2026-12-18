---
paths:
  - "packages/**"
  - ".claude/**"
  - "scripts/**"
  - "docker/**"
  - ".github/**"
  - "docs/**"
  - "CLAUDE.md"
---

# GitHub 操作は `gh api`（REST）

GitHub の issue / PR / merge / CI 結果 / alert はすべて `gh api`（REST）で扱う。ローカル（Docker サンドボックス）と
Claude Code on the web のクラウドセッションで**同じ書き方**が通るのは `gh api` だけ（クラウドは GraphQL と
`gh pr` / `gh issue` などのポーセリンを拒否する）。公式 best practices も外部サービスには CLI を推奨している（#1694）。

**例外は CI ジョブログの本文だけ**で、ローカルでは hosted GitHub MCP の `mcp__github__get_job_logs` を使う（後述）。

## 書き方の原則

- owner / repo は固定: `repos/yamakii/garmin-performance-analysis/...`（以下 `$R` と略記。シェル変数ではないので実コマンドでは展開して書く）
- 出力は `--jq` で必要なフィールドだけに絞る（`git.md` の出力予算と同じ考え方）
- 本文（issue / PR body / comment）は scratchpad にファイルを書き `-F body=@<file>` で渡す（クォート崩れを避ける）
- 一覧は `--paginate` に頼らず `per_page=100&page=N` で回す（クラウドでは `--paginate` が 1 ページで黙って止まることがある）
- `issues` 一覧は PR も含む。issue だけなら `--jq '.[] | select(.pull_request == null)'`

## 対応表

| 操作 | `gh api` |
|------|---------|
| issue 取得 | `gh api $R/issues/N --jq '{number,title,state,labels:[.labels[].name],body}'` |
| issue 作成 | `gh api $R/issues -f title='…' -F body=@issue.md -f 'labels[]=design-approved'` |
| issue 更新 | `gh api -X PATCH $R/issues/N -F body=@issue.md`（title / state も同様） |
| issue クローズ | `gh api -X PATCH $R/issues/N -f state=closed` |
| ラベル追加 | `gh api $R/issues/N/labels -f 'labels[]=design-approved'` |
| issue 一覧 | `gh api "$R/issues?state=open&labels=epic&per_page=100" --jq '.[] \| select(.pull_request == null) \| {number,title}'` |
| コメント | `gh api $R/issues/N/comments -F body=@comment.md` |
| sub-issue 一覧 | `gh api $R/issues/N/sub_issues --jq '.[] \| {number,title,state}'` |
| sub-issue 追加 | `gh api $R/issues/EPIC/sub_issues -F sub_issue_id=<子の id>`（**number ではなく** `gh api $R/issues/M --jq .id` の値） |
| PR 取得 | `gh api $R/pulls/N --jq '{number,state,merged,mergeable,mergeable_state,head:.head.sha}'` |
| PR 作成 | `gh api $R/pulls -f title='…' -f head=<branch> -f base=main -F body=@pr.md --jq '.number,.html_url'` |
| PR 一覧（ブランチ指定） | `gh api "$R/pulls?head=yamakii:<branch>&state=open" --jq '.[] \| {number,title}'` |
| マージ | `gh api -X PUT $R/pulls/N/merge -f merge_method=merge` |
| ブランチ更新（not up to date） | `gh api -X PUT $R/pulls/N/update-branch` |
| check-runs | `gh api $R/commits/<sha>/check-runs --jq '.check_runs[] \| {name,status,conclusion}'` |
| workflow run / job 一覧 | `gh api "$R/actions/runs?head_sha=<sha>"` / `gh api $R/actions/runs/<run_id>/jobs --jq '.jobs[] \| {id,name,conclusion}'` |
| Dependabot alert | `gh api "$R/dependabot/alerts?state=open&per_page=100" --jq '.[] \| {number,severity:.security_advisory.severity,package:.dependency.package.name,ghsa:.security_advisory.ghsa_id}'` |
| code scanning alert | `gh api "$R/code-scanning/alerts?state=open&per_page=100"` |

- PR 系は `pulls/N`、issue 系は `issues/N`（PR へのコメント・ラベルは `issues/N` 側）
- 書き込み（merge / close / comment / ラベル）は `workflow-orchestration.md` の Autonomy Boundaries に従う
- 認証: ローカルは `docker/run.sh` が渡す `GITHUB_TOKEN` を `gh` がそのまま読む。クラウドはプロキシが付与する

## CI チェック完了の確認

- required check は **`ci-guard`** — `conclusion: "success"` ならマージ可。
- `web-backend` / `web-frontend` は `packages/garmin-web/**` 変更時のみ走り、それ以外は `conclusion: "skipped"`（正常）。
- **完了待ちは `bash scripts/wait-for-ci.sh <PR>` を使う**。`ci-guard` が completed になるまで 1 コマンドでブロックする
  （`sleep` → check-runs 取得の LLM ループは 1 PR あたり 3-6 往復かかるため使わない）。exit 3（token 無し等）の
  ときだけ上表の check-runs を間隔を空けて数回取得する。
- **サブエージェント / Workflow 内ではフォアグラウンドで 1 回実行する**（Bash tool の timeout を 960000 ms 以上に）。
  `run_in_background` にして `Monitor` や `pgrep` / `kill -0` で終了を見張る書き方は、`Bash(kill:*)` の ask ルールに
  当たって権限プロンプトで止まり自律実行が壊れる（#993）。メインセッションが自分で待つときだけ `run_in_background` 可。

## 例外: CI ログ本文は GitHub MCP（ローカルのみ）

check-runs / jobs は conclusion とステップ名までしか返さない。**失敗ログの本文**は
`GET $R/actions/jobs/{id}/logs` が **302 で Azure Blob**（`productionresultssa*.blob.core.windows.net`）に
リダイレクトし、サンドボックスの egress allowlist（`docker/allowed-domains.txt`）に blob ホストが無いため
`gh` / `curl` では取れない（blob ドメインはサフィックス一致で Azure Blob 全体を開くことになるので足さない）。
hosted GitHub MCP はログ取得をサーバ側で行い本文を返すため、この用途に限って使う:

呼び方は 2 通りだけ。`run_id` は `failed_only=True` とセットでしか通らず、
`run_id` + `failed_only=False` は `job_id is required when failed_only is false` で拒否される:

```
# run 内の失敗 job をまとめて読む
mcp__github__get_job_logs(
  owner="yamakii", repo="garmin-performance-analysis",
  run_id=<workflow run id>,
  failed_only=True,           # run_id を使うときは必須
  return_content=True,        # URL ではなくログ本文を返す
  tail_lines=100,             # 末尾行数。まず 100 で足りる
)

# 単一 job を読む（成功 job も可）: failed_only は付けない
mcp__github__get_job_logs(
  owner="yamakii", repo="garmin-performance-analysis",
  job_id=<job id>,
  return_content=True,
  tail_lines=100,
)
```

run id / job id は上表の `actions/runs?head_sha=` / `actions/runs/<run_id>/jobs` で引く。

ローカルの `.mcp.json`（git 管理外・ユーザーごと）は **actions toolset のみ・読み取り専用**にする:

```jsonc
"github": {
  "type": "http",
  "url": "https://api.githubcopilot.com/mcp/",
  "headers": {
    "Authorization": "Bearer ${GITHUB_TOKEN}",
    "X-MCP-Toolsets": "actions",
    "X-MCP-Readonly": "true"
  }
}
```

書き込みはすべて `gh api` に移ったので readonly にでき、露出するツールも actions 系だけになる。
反映にはセッション再接続が必要（`/mcp`、または新規セッション）。

**クラウドセッションには GitHub MCP が無い**（claude.ai の GitHub 組み込み連携はリポジトリアクセスのみで MCP ツールを
提供しない）。クラウドで CI が落ちたら、jobs の `steps[]` で失敗ステップを特定し、同じテストをローカルで再現する。
