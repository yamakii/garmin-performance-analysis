---
name: project-status
description: Show Epic progress as a dashboard with each sub-issue's status. Use when the user asks for project / Epic / issue progress. Optional argument is an Epic issue number; with none, shows all open Epics.
argument-hint: [epic-number]
allowed-tools: Bash, Read
---

# /project-status — Epic Progress Dashboard

Epic の進捗を Sub-issue の状態と共に表示します。GitHub は `gh api` で読む（`.claude/rules/dev/github-cli.md`）。

## Arguments

$ARGUMENTS — Optional Epic issue number. If not provided, show all open Epics.

## Steps

### Step 1: Epic 一覧 or 指定 Epic の取得

#### 引数なしの場合: 全 open Epic を表示

```bash
gh api "repos/yamakii/garmin-performance-analysis/issues?state=open&labels=epic&per_page=100" --jq '.[] | select(.pull_request == null) | {number,title}'
```

#### 引数ありの場合: 指定 Epic を取得

```bash
gh api repos/yamakii/garmin-performance-analysis/issues/$ARGUMENTS --jq '{number,title,state}'
```

### Step 2: Sub-issue と state の取得

Epic にネイティブリンクされた sub-issue を取る。完了判定はこの `state` で行う（`closed` → 完了）。

```bash
gh api "repos/yamakii/garmin-performance-analysis/issues/{Epic番号}/sub_issues?per_page=100" --jq '.[] | {number,title,state,state_reason,closed_at,labels:[.labels[].name]}'
```

0 件なら「リンクされた sub-issue なし」と表示する（リンク導入前に閉じた古い Epic が当たる）。

### Step 3: 進捗表示

完了数/総数は Step 2 の `state` で算出し、以下の形式で表示:

```
## #{Epic番号} {Epic タイトル} [{完了数}/{総数} complete]

  [x] #{番号} {タイトル} (closed {日付})
  [x] #{番号} {タイトル} (closed {日付})
  [ ] #{番号} {タイトル} (open — in progress)
  [ ] #{番号} {タイトル} (open)

Progress: ████████░░░░ 50%
```

複数 Epic がある場合は、各 Epic を上記形式で順に表示。

### Step 4: 次のアクション提案

未完了の Sub-issue のうち、依存関係がないもの（blocked by がない、または依存先が全て完了済み）を提案:

```
Next actionable:
  #{番号} {タイトル} — no blockers, ready to start
```
