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

GitHub の issue / PR / merge / CI 結果 / alert はすべて `gh api`（REST）で扱う。クラウドセッションは GraphQL と
`gh pr` / `gh issue` などのポーセリンを拒否するので、ローカルとクラウドで同じ書き方が通るのは `gh api` だけ（#1694）。
例外は CI ジョブログの本文だけ（下）。

## 書き方で外しやすいところ

- パスは `repos/yamakii/garmin-performance-analysis/...`。出力は `--jq` で要るフィールドだけに絞る
- 本文（issue / PR body / comment）はファイルに書いて `-F body=@<file>` で渡す（クォート崩れを避ける）
- 一覧は `--paginate` に頼らず `per_page=100&page=N` で回す（クラウドでは 1 ページで黙って止まることがある）
- `issues` 一覧は PR も含む。issue だけなら `--jq '.[] | select(.pull_request == null)'`。PR へのコメント・ラベルは `issues/N` 側
- sub-issue の追加は `issues/EPIC/sub_issues -F sub_issue_id=<id>`。`id` は番号ではなく `issues/M --jq .id` の値で、`-F`（数値）で送る
- マージは `-X PUT pulls/N/merge -f merge_method=merge`（`git.md` §1）。「not up to date」で拒否されたら `-X PUT pulls/N/update-branch`
- 書き込み（merge / close / comment / ラベル）は `workflow-orchestration.md` の Autonomy Boundaries に従う

## CI の完了を待つ

- required check は `ci-guard`。`web-backend` / `web-frontend` は `packages/garmin-web/**` か `packages/garmin-mcp-server/src/**`・`packages/garmin-mcp-server/tests/support/**`、ワークフローを変えたときだけ走り、それ以外は `skipped`（正常）
- 待つのは `bash scripts/wait-for-ci.sh <PR> --timeout 900` の 1 コマンド。exit 3（token 無し等）のときだけ
  `commits/<sha>/check-runs` を間隔を空けて数回取る
- サブエージェント / Workflow の中ではフォアグラウンドで 1 回実行する（Bash の timeout を 960000 ms 以上に）。
  `run_in_background` にして `kill -0` などで見張ると PC の `.claude/settings.local.json` の deny（`Bash(kill:*)`）で止まる（#993。2026-12 に確認、#1730）

## 例外: CI ログ本文は GitHub MCP（ローカルのみ）

`actions/jobs/{id}/logs` は Azure Blob へ 302 し、サンドボックスの egress allowlist に blob ホストが無いので `gh` では
取れない（blob を開けると Azure Blob 全体が開くので足さない）。hosted GitHub MCP はサーバ側で取ってくるので、この用途だけに使う:

- 失敗 job をまとめて: `mcp__github__get_job_logs(owner, repo, run_id=…, failed_only=True, return_content=True, tail_lines=100)`
- 単一 job: `mcp__github__get_job_logs(owner, repo, job_id=…, return_content=True, tail_lines=100)`（`failed_only` は付けない。
  `run_id` + `failed_only=False` は拒否される）

ローカルの `.mcp.json`（git 管理外）は `X-MCP-Toolsets: actions` と `X-MCP-Readonly: true` で actions の読み取りだけにする。
クラウドのスレッドには GitHub MCP が無いが、`gh api repos/yamakii/garmin-performance-analysis/actions/jobs/{id}/logs` がそのまま
本文を返す（2026-12-24 に確認）。長いので `grep -aE 'FAILED|Error'` などで絞る。
