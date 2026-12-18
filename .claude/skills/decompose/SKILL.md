---
name: decompose
description: Decompose a large development task into an Epic plus implementable sub-issues on GitHub. Use when a dev task is big enough to need splitting into multiple coordinated GitHub issues (e.g. リファクタリング全体・新機能の段階実装). Argument is the task description.
argument-hint: <task description>
allowed-tools: Bash, Read, Glob, Grep, mcp__serena__activate_project, mcp__serena__find_symbol, mcp__serena__get_symbols_overview, mcp__serena__find_referencing_symbols, mcp__serena__search_for_pattern, mcp__serena__read_file, mcp__serena__list_dir, Write, AskUserQuestion
---

# /decompose — Task Decomposition into GitHub Issues

大きなタスクをコードベース調査 → Epic + Sub-issues に分解し、GitHub Issues として作成します。

## Arguments

$ARGUMENTS — タスクの説明（日本語 or 英語）。例: "ingestパイプラインをリファクタリングしたい"

## Steps

### Step 1: Serena 活性化

```
mcp__serena__activate_project(<リポジトリルートの絶対パス>)  # checkout 位置は環境依存（sandbox では /workspace）
```

### Step 2: コードベース調査

Serena のシンボル検索・参照検索で関連コードと依存を洗い出し、影響範囲と変更の複雑さを評価する。

**Test Plan 作成時のルール:**
- Design Interface に記載した各関数・メソッドに対して最低1ケース
- happy path + error/edge case を各1つ以上
- テスト関数名は `test_{what}` 形式で明示
- scenario は具体値を含む（「不正データ」ではなく「distance=-1.0」）
- `[marker]` は `@pytest.mark.*` に直結（unit/integration/performance）
- `--` の左 = Given/When (setup)、`→` の右 = Then (assertion)

### Step 3: 分解判定

調査結果から規模を判定:

- **小さいタスク** (1-2ファイル変更、明確なスコープ): 単発 Issue を作成（epicラベルなし）
- **大きいタスク** (3+ファイル、複数の独立した作業単位): Epic + Sub-issues に分解

### Step 4: 分解案の提示

ユーザーに以下を提示し、AskUserQuestion で承認を得る:

```
## 分解案: {タスク名}

### Epic: {Epic タイトル}
{ゴールの説明}

### Sub-issues:
1. **{Sub-issue 1 タイトル}** — {説明} [{見積もり: S/M/L}]
   - Files: {変更対象ファイル}
   - Blocks: #{他のsub-issue番号}
2. **{Sub-issue 2 タイトル}** — {説明} [{見積もり: S/M/L}]
   ...

### 依存関係:
{依存グラフを簡潔に}

この分解で進めますか？
```

### Step 5: GitHub Issues 作成

承認後、`gh api`（`.claude/rules/dev/github-cli.md`）で Issues を一括作成する。本文は scratchpad にファイルとして書き、`-F body=@<file>` で渡す:

#### 5a: Epic Issue 作成

> **checkbox を使わない。** sub-issue の open/closed state は GitHub のネイティブ sub-issue
> リンク（Step 5c でリンク）が issue state から自動集計するため、本文 checkbox は state を
> 二重管理して必ず drift する（#516）。本文には **state を持たないプレーン参照リスト**のみ置く。

```bash
gh api repos/yamakii/garmin-performance-analysis/issues -f title='{Epic タイトル}' -f 'labels[]=epic' -F body=@issue.md --jq '.number,.id'
```

`issue.md`:

````markdown
## Goal
{ゴールの説明}

## Sub-issues
> ステータスは GitHub のネイティブ sub-issue 欄（"X of Y completed"）と
> `/project-status` の live fetch が権威。下記は参照用で state を持たない。

- #{sub-issue-1 — 作成後に番号で更新} — {一言目的} — {Level}
- #{sub-issue-2} — {一言目的} — {Level}
...

## 依存関係
{state を持たない構造情報なので drift しない。ASCII グラフ可}

## Context
{コードベース調査で得た背景情報}
````

#### 5b: Sub-issue Issues 作成

各 Sub-issue を作成:

```bash
gh api repos/yamakii/garmin-performance-analysis/issues -f title='{Sub-issue タイトル}' -f 'labels[]=sub-issue' -f 'labels[]=design-approved' -F body=@issue.md --jq '.number,.id'
```

`issue.md`:

````markdown
## Summary
{何をするか}

Validation Level: {L1|L2|L3|skip}

## Parent
Part of #{Epic番号}: {Epic タイトル}

## Design
### Files to Create/Modify
- `path/to/file.py` -- {new/modify/delete}

### Interface
{主要なクラス・関数のシグネチャ}

## Test Plan

### `ClassName.method_name()`
- [ ] `test_scenario_happy_path` [unit] -- {setup/input} → {expected outcome}
- [ ] `test_scenario_edge_case` [unit] -- {setup/input} → {expected outcome}

### Integration
- [ ] `test_e2e_scenario` [integration] -- {setup} → {assertion}

## Merge gate
{任意。マージ前に必ず満たす条件（例: 実データでの spike 確認）。無ければ節ごと削除する}

## Dependencies
- Blocks: #{依存先のsub-issue番号}
- Blocked by: #{依存元のsub-issue番号}
````

> `## Merge gate` 節を書いた Issue は、`/implement` が検証・CI の通過後も auto-merge せずメインセッションに
> escalate する（#1425）。条件が無い Issue では節ごと削除する（空の節は無視される）。

#### 5c: ネイティブ sub-issue リンク + Epic 本文の参照更新

Sub-issues の番号が確定したら、**各 sub-issue を GitHub のネイティブ sub-issue として
Epic にリンク**する（checkbox の更新はしない）。これで Epic の "X of Y completed" が
issue state から自動集計され、`/project-status` の `sub_issues` 取得が全件返す。

```bash
# 作成した各 sub-issue を Epic にネイティブリンク（sub_issue_id は issue の内部 id）
gh api repos/yamakii/garmin-performance-analysis/issues/{Epic番号}/sub_issues -F sub_issue_id={sub-issue の内部 id}
```

> `sub_issue_id` は issue **番号**ではなく内部 **id**。作成時の `--jq '.number,.id'` の 2 行目を使う
> （取得し直すなら `gh api repos/yamakii/garmin-performance-analysis/issues/{番号} --jq .id`）。`-F` で数値として送る（`-f` だと文字列になり 422）。

リンク後、Epic 本文の Sub-issues 参照リストを実番号で更新（**checkbox にはしない**。
state を持たないプレーン参照のまま）:

```bash
gh api -X PATCH repos/yamakii/garmin-performance-analysis/issues/{Epic番号} -F body=@epic.md --jq .number
```

`epic.md`:

````markdown
## Goal
...
## Sub-issues
> ステータスは GitHub のネイティブ sub-issue 欄と /project-status の live fetch が権威。

- #51 Extract ApiClient singleton — シングルトン化 — L1
- #52 Extract RawDataFetcher — キャッシュ優先取得 — L2
...

## 依存関係
#51 → #52 → ...
````

### Step 6: 結果報告

```
Issues created:
  Epic: #{番号} {タイトル}
  Sub-issues:
    #{番号} {タイトル} [S/M/L]
    #{番号} {タイトル} [S/M/L]
    ...

Next: #{最初のsub-issue番号} から着手できます（design-approved の Issue はそれ自体がプランなので plan mode 不要）。
  gh api repos/yamakii/garmin-performance-analysis/issues/{番号} で設計を確認し、前提が崩れていなければそのまま実装に入ってください。
```

## Small Task Flow

単発の小さなタスクの場合:

```bash
gh api repos/yamakii/garmin-performance-analysis/issues -f title='{タイトル}' -F body=@issue.md --jq '.number,.id'
```

`issue.md`:

````markdown
## Summary
{何をするか}

Validation Level: {L1|L2|L3|skip}

## Design
{簡潔な設計}

### Files to Create/Modify
- `path/to/file.py` -- new | modify

## Test Plan

### `function_or_class()`
- [ ] `test_happy_path` [unit] -- {setup/input} → {expected outcome}
- [ ] `test_edge_case` [unit] -- {setup/input} → {expected outcome}
````

## Spike Flow

調査タスクの場合:

```bash
gh api repos/yamakii/garmin-performance-analysis/issues -f title='Spike: {調査タイトル}' -f 'labels[]=spike' -F body=@issue.md --jq '.number,.id'
```

`issue.md`:

````markdown
## Question
{調査したいこと}

## Scope
{調査範囲}

## Expected Output
{調査結果の形式 — 例: ADR, 比較表, PoC}
````
