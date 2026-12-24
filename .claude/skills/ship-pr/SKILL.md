---
name: ship-pr
description: Run the full ship workflow — commit, push, create or merge the PR, and close issues. Use when the user asks to ship / commit / push the current changes or to merge a specific PR. Optional argument is a commit message, or flags like --pr N / --close M.
argument-hint: [commit message | --pr N --close M]
allowed-tools: Bash, Read, Write, Glob, Grep
---

# /ship-pr — Commit & Push Workflow

Run the full ship workflow for the current changes. GitHub calls go through `gh api` (`.claude/rules/dev/github-cli.md`).

## Steps

0. **State diagnosis** (only when `$ARGUMENTS` is empty — no commit message, no `--close`, no `--pr`):

   Check the following in order. Execute from the first incomplete step found:

   a. **Open PR on current branch**: Use `gh api "repos/yamakii/garmin-performance-analysis/pulls?head=yamakii:{branch}&state=open" --jq '.[] | {number,title}'`. If a PR exists and is open → go to Step 1-PR (PR flow).

   b. **Uncommitted changes**: Run `git status --short`. If there are staged or unstaged changes → go to Step 1 (normal flow).

   c. **Unpushed commits**: Run `git log --oneline @{u}..HEAD` (an error means no upstream, i.e. unpushed). If there are commits → go to Step 3 (Push).

   d. **Pushed feature branch without a PR**: If the current branch is not `main` and has no open PR → create the PR (Step 3 note) and go to Step 1-PR.

   e. **Unclosed Issue**: Extract issue numbers from recent commits:
      ```bash
      git log -n 5 --format='%s %b' | grep -oE '#[0-9]+'
      ```
      For each extracted number, check if the issue is still open using `gh api repos/yamakii/garmin-performance-analysis/issues/N --jq .state`. If any issue state is "open" → execute Step 4 (Close Issue) with that number.

   f. **All complete**: If none of the above apply → report 「全ステップ完了済みです。未完了の作業はありません。」 and stop.

   If `$ARGUMENTS` is not empty (commit message, `--close`, or `--pr` provided), skip Step 0 and follow the flow for the given flags.

---

## PR Flow (when `--pr` is specified or PR detected)

### Step 1-PR: CI 確認

まず **1 コマンドで ci-guard の完了を待つ**（`sleep` → check-runs 取得の手動ループは使わない）:

```bash
bash scripts/wait-for-ci.sh {PR_NUMBER} --timeout 900   # run_in_background=true 推奨（CI は 5〜10 分）
```

exit 0 = `ci-guard` success、1 = failure 系、2 = timeout、3 = 環境エラー（`GITHUB_TOKEN` 無し等）。
exit 3 のときだけ `gh api` でポーリングする:

```bash
gh api repos/yamakii/garmin-performance-analysis/pulls/{PR_NUMBER} --jq '{state,mergeable,head:.head.sha}'
gh api repos/yamakii/garmin-performance-analysis/commits/{HEAD_SHA}/check-runs --jq '.check_runs[] | {name,status,conclusion}'
```

check-runs は head commit の CI チェックを返す。required check `ci-guard` が `conclusion: "success"` ならマージ可。`web-backend` / `web-frontend` は `packages/garmin-web/**` か `packages/garmin-mcp-server/src/**`・`packages/garmin-mcp-server/tests/support/**`、ワークフローの変更時のみ走り、それ以外は `conclusion: "skipped"`（正常）。

マージ条件は `dev-flow.md` §4:
- `ci-guard` の conclusion が success でなければマージしない（`web-*` の `skipped` は正常）
- checks が failing → report to user and stop (do not merge)
- `ci-guard` が見ない止め条件（下書き PR、§3 の評価結果が PR に無い、§1.7 のオーナー確認が済んでいない など、`dev-flow.md` §1.1 と §4）に当たるなら、マージも auto-merge の有効化もしない

### Step 1.5-PR: 新鮮なレビュアー（#1707）

`packages/` か高リスクパス（`ci.yml` の `risky`）を含む PR は、マージ前に**実装の経緯を知らない**レビュアーを 1 回走らせる。
書いたセッションは自分の前提に引っ張られて同じ見落としを繰り返すため、diff と `REVIEW.md` だけを渡す
（プラン・実装の説明・自分の懸念は渡さない）。基準と進め方は `.claude/agents/reviewer.md` にある。docs / rules / skills だけの PR は CI 通過で足りるので省く。

```
Agent(subagent_type="reviewer", prompt="PR #{PR_NUMBER} をレビューしてください。")
```

指摘があれば、直す前に別のエージェントで 1 回だけ確かめる。レビュアーも間違えるので、実在しない指摘で
コードを変えないためで、指摘の一覧（ファイル・行・主張）だけを渡す:

```
Agent(subagent_type="Explore", prompt="次の各指摘について、該当ファイルと行を読み、主張が実際のコードに当てはまるかを
confirmed / not_confirmed と 1 行の根拠で答えてください。推測で補わないこと。\n{指摘の一覧}")
```

直すのは confirmed の指摘だけ。not_confirmed は根拠と一緒に PR コメントに残す。確かめは 1 往復で止め、
直したあとにレビューを回し直さない。

役割は 3 つに分ける: レビュアーは見つける、このセッションは直す（push → Step 1 に戻る）、マージの可否は
ブランチルール（`ci-guard` と `owner-gate`）が決める。指摘に同意できないときは直さずに理由を PR コメントに残す。
nit は直してもよいが、直すと CI が回り直すことを踏まえて選ぶ。

### Step 2-PR: Merge (merge commit — reason in `.claude/rules/dev/git.md` §1)

Auto-merge is the default (`dev-flow.md` §4): once the review fixes are pushed and none of the Step 1 stop
conditions applies, enable it without asking
(desktop app: `mcp__ccd_pr__set_auto_merge` with `merge_method="merge"`). When it cannot be enabled because
CI has already finished, or the tool is not available, check that every check passed and merge directly:

```bash
gh api -X PUT repos/yamakii/garmin-performance-analysis/pulls/{PR_NUMBER}/merge -f merge_method=merge --jq '.merged,.sha'
```

Note: Branch deletion is handled by GitHub's auto-delete setting.

### Step 3-PR: ローカル同期 + クリーンアップ

main の checkout で `.claude/rules/dev/git.md` §2「マージ後」を実行する: ローカル main を
quiet fetch + ff-only で同期（`checkout main` / `git pull` は使わない）→ `bash scripts/cleanup-merged-worktrees.sh`。

> `worktree-agent-*`（`Agent(isolation: "worktree")` 由来）など ship 経由でない残留ブランチは
> `bash scripts/prune-merged-branches.sh` で一括掃除できる（`git branch -d` ベースで安全）。

cleanup の結果
（removed worktrees / deleted branches / skipped(理由付き)）をユーザーに報告する。**origin/main に
マージ済み かつ clean なものだけ**を削除し（`git worktree remove` は `--force` なし、`git branch -d`
で `-D` 禁止）、dirty・未マージは git が拒否＝残す。消せなかったものは warn のみでフローは止めない。

### Step 4-PR: Issue クローズ

If `--close` is specified, or PR body contains `Closes #N`:
- Extract issue number from PR body if not specified
- Execute Step 4 (Close Issue) with that number

If neither is present (a skip-level docs/rules PR shipped without an Issue, `dev-reference.md` §1),
there is nothing to close: report the merge and stop.

---

## Normal Flow (no PR)

1. **Review changes**: Run `git status --short` and `git diff --staged --stat`, then `git diff --staged -- <file>` only for the files you need to read, to understand what will be committed. If nothing is staged, show unstaged changes and ask what to stage.

2. **Commit**: Create a commit using Conventional Commits format. If the user provided a commit message as argument (before `--close`/`--pr`), use it. Otherwise, auto-generate from the diff.

   Format (the session attribution trailers are given by the harness at session start; use them verbatim):
   ```
   <type>: <description>

   <harness attribution trailer>
   ```

   If an issue number is known (`--close` or the branch name), put `Closes #<issue>` in the body:
   ```
   <type>: <description>

   Closes #<issue>

   <harness attribution trailer>
   ```

3. **Push**: the canonical push form in `.claude/rules/dev/git.md` §2 (no pre-push merge of origin/main).
   Pushing to `main` directly is blocked (branch protection + guard-push): a feature branch is merged only
   through a PR (PR Flow above). If no PR exists yet, create one with `gh api repos/yamakii/garmin-performance-analysis/pulls -f title=… -f head=<branch> -f base=main -F body=@pr.md`
   (body file in the scratchpad: `## 完了の条件` from `dev-flow.md` §1 + `Closes #N` + `## Verification`) and continue with Step 1-PR.

4. **Close Issue** (if `--close` specified): After the PR is merged (the body's `Closes #` closes it; this step only covers the Change Log guard and an Issue that stayed open):

   a. **Change Log guard**: Check if the Issue body has a `## Change Log` section using `gh api repos/yamakii/garmin-performance-analysis/issues/{number} --jq .body`.
      - If Change Log exists → proceed to close
      - If Change Log does NOT exist → write the current body plus the entry below to a scratchpad file and `gh api -X PATCH repos/yamakii/garmin-performance-analysis/issues/{number} -F body=@<file>`. Entry:
        ```
        ## Change Log
        - YYYY-MM-DD (Ship): Closed via /ship-pr
        ```
      - If update fails → warn and proceed (best-effort)

   b. **Close the Issue**:
      ```bash
      gh api -X PATCH repos/yamakii/garmin-performance-analysis/issues/{number} -f state=closed --jq .state
      ```

   c. If the closed Issue is a sub-issue (has "Part of #XX" in body), show the Epic's updated progress using `gh api repos/yamakii/garmin-performance-analysis/issues/{epic-number}/sub_issues --jq '.[] | {number,state}'`.

## Arguments

$ARGUMENTS — Optional commit message and/or `--close <issue-number>` and/or `--pr <pr-number>`.

Examples:
- `/ship-pr` — auto-diagnose state and execute appropriate step
- `/ship-pr fix: correct form evaluation` — use provided message, push
- `/ship-pr --close 51` — auto-generate message, push → PR → CI → merge, close #51
- `/ship-pr feat: extract ApiClient --close 51` — use message, push, close #51
- `/ship-pr --pr 42` — merge PR #42 via merge commit, sync local, cleanup worktree
- `/ship-pr --pr 42 --close 51` — merge PR #42 + close Issue #51
