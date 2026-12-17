---
name: implement
description: Parallel implementation orchestrator for an Epic whose design-approved sub-issues form two or more dependency tiers, or four or more independent issues with no shared files. Use only when the user wants the issues under an Epic auto-implemented in dependency order with worktree-isolated agents; a single issue or a few independent issues go through the single-session worktree→PR flow instead. Argument is the Epic number or a list of issue numbers with Blocked-by dependencies.
argument-hint: <epic-number | issue-numbers>
allowed-tools: Bash, Read, Glob, Grep, Task, Workflow, AskUserQuestion
---

# /implement — Parallel Implementation Orchestrator

**Epic 配下**の design-approved Issue を依存順（ティア）に自動実装する。

**起動条件は `implementation-workflow.md`「`/implement` の起動条件」が正本**: (a) 依存ティアが 2 段以上、
または (b) 依存の無い Issue が 4 件以上で同じティアの Files to Create/Modify が重ならない。どちらにも当たらない
単発 Issue・依存の無い 2〜3 件は Phase 1 の既定経路（そのセッションが worktree で実装 → PR → マージ）で
直列に処理するよう案内して終了する。

## Arguments

$ARGUMENTS — Epic 番号、または `Blocked by` で依存し合う Issue 番号のリスト。

Examples:
- `/implement #91` — Epic #91 配下の design-approved Issue を依存順に自動実装
- `/implement #51 #52 #53` — 指定 Issue を依存グラフに従って実装（#53 が #51/#52 に依存）

## Steps

### Step 1: Issue 取得と依存グラフ構築

```bash
# Epic の場合: ネイティブ sub-issue を取得（本文 checkbox は使わない）。`.claude/rules/dev/github-cli.md`
gh api "repos/yamakii/garmin-performance-analysis/issues/{epic}/sub_issues?per_page=100" --jq '.[] | {number,title,state}'

# 各 sub-issue の情報を取得
gh api repos/yamakii/garmin-performance-analysis/issues/{N} --jq '{number,title,state,labels:[.labels[].name],body}'
```

### Step 2: フィルタリング

1. **State**: OPEN の Issue のみ対象（CLOSED はスキップ）
2. **Label / 承認判定**:
   - **Epic 展開のサブ Issue**: `design-approved` ラベル必須。ラベルなし → スキップし報告: 「#{N} は design-approved がありません」（品質ゲート維持）
   - **明示指定された Issue 番号**: `design-approved` が無くても、body に **Design ＋ Test Plan セクションがあれば対象**とし、その場で `gh api repos/yamakii/garmin-performance-analysis/issues/{N}/labels -f 'labels[]=design-approved'` で付与してから進む。**Design か Test Plan が欠落**している場合のみスキップし、補完を依頼する
3. **Dependencies**: Issue body の `Blocked by: #N` から依存関係を抽出
4. **ファイル重複チェック**: 各 Issue body の Files to Create/Modify からパスを抽出し、同じティアに入る Issue 同士で
   重なるパスがあれば、番号の大きい方に暗黙の依存を足して次ティアへ送る（Step 3 のグラフ表示に
   `#{N} → Tier k+1 (shares <path> with #{M})` と明記）。Files セクションが無い Issue は重複判定できないので
   スキップし、補完を依頼する
5. **起動条件チェック**: 4 の後のグラフで (a) ティアが 2 段以上、または (b) Tier 0 に 4 件以上、のどちらも満たさなければ
   Workflow を起動せず、「既定経路（`implementation-workflow.md` Phase 1）で直列に実装してください」と案内して終了する

### Step 3: 依存グラフからティア分類

```
Tier 0: 依存なし → 即座に起動可能
Tier 1: Tier 0 の Issue に依存 → Tier 0 マージ後に起動
Tier 2: Tier 1 の Issue に依存 → Tier 1 マージ後に起動
...
```

ユーザーに依存グラフを表示:

```
Implementation Plan:
  Tier 0 (parallel):
    #51 Extract ApiClient singleton
    #52 Extract RawDataFetcher
  Tier 1 (after Tier 0):
    #53 Refactor IngestWorker (blocked by #51)
  Tier 2 (after Tier 1):
    #54 Add error handling (blocked by #51, #52)

  Skipped:
    #55 — design-approved label missing
    #56 — already closed
```

### Step 3.5: origin 同期（各ティア起動前・必須）

ティアの Workflow を起動する**前に毎回**、メインセッションがローカル main を origin へ
fast-forward only で同期する。`implement-tier.js` は git fetch もベース ref 指定もせず、worktree
作成はハーネスの `isolation: 'worktree'` に委譲する。ローカルの remote-tracking ref は fetch
しない限り古いままなので、**前ティアの auto-merge 完了後に fetch しないと、次ティアの developer が
「前ティアのマージ済み土台を含まないベース」から分岐 → 土台を再実装 → 巨大 add/add コンフリクト**
という事故が起きる。

ローカル main を `.claude/rules/dev/git.md` §2「ローカル main を origin に同期」の手順で同期する（`fetch -q` + `merge -q --no-stat --ff-only`）。

- **初回ティア（Tier 0）起動前**にも実行する（プラン承認から時間が経ち origin が進んでいる場合に備える）。
- **各ティア（Tier 1 以降）起動前**にも毎回実行する。前ティアの auto-merge が origin/main を進めるため、
  次ティアの worktree が最新土台から切られるよう fetch + ff-only が必須。
- `--ff-only` なので、ローカルに未コミット変更や独自コミットがあると**安全に失敗**（force しない・
  データ消失なし）。失敗したら理由を報告し、ユーザーに手動同期を促す（自動 stash / reset はしない）。

> Step 7a（全完了後の post-merge sync）はこの同期の**最終回**にあたる。手順は同一。

### Step 4: ティアを Workflow で実装（implement-tier.js）

各ティアは **`implement-tier` Workflow** に委譲する。1回の呼び出しが
「ティア内 Issue の並列 worktree 実装 → L1/L2 並列検証 → PR 作成 → 条件付き auto-merge」
を担い、結果（merged / escalated / dropped）を構造化して返す。

```
Workflow(
  scriptPath=".claude/workflows/implement-tier.js",
  args={
    "owner": "yamakii",
    "repo": "garmin-performance-analysis",
    "tierName": "Tier 0",
    "issues": [
      {"number": 51, "title": "Extract ApiClient singleton", "body": "<Step 1 の gh api で得た本文そのまま>"},
      {"number": 52, "title": "Extract RawDataFetcher", "body": "<同上>"}
    ]
  }
)
```

`body` には Step 1 の `gh api .../issues/{N}` で取得した本文を**加工せずそのまま**渡す。Workflow は本文の
`## Merge gate` 節をコードで読み、節がある Issue は検証・CI が通っても auto-merge せず escalate する（#1425）。

> Workflow は明示的なオプトイン機能。`/implement` の呼び出し自体がオプトインに該当する
> （ユーザーがティア自動実装を要求している）ため、このコマンド内での Workflow 起動は許可される。

Workflow 内部の流れ（`implement-tier.js`）:
1. **Implement**（並列）: 各 Issue を developer agent（`isolation: 'worktree'`）で実装。manifest を
   schema 付き構造化出力で返す
2. **Validate**（並列）: validation-agent が L1/L2 を subprocess で検証。`skip` は pass 扱い、
   `L3` は escalate（メインセッション担当のため Workflow では検証しない）
3. **Ship**: push → PR 作成（`Closes #{issue}`）→ `bash scripts/wait-for-ci.sh` を**フォアグラウンドで 1 回**実行して
   `ci-guard` の完了を待つ（`run_in_background` / Monitor / `pgrep` / `kill` は使わない — ask ルールで権限プロンプトが出て
   ティアが止まる）
4. **Merge**（auto-merge ゲート）: **L1/L2 PASS かつ `ci-guard` success かつ mergeable** の PR のみ
   `gh api -X PUT .../pulls/N/merge` で自動マージ。条件を満たさないものは merge せず escalate

### Step 5: Workflow 結果の処理

Workflow の返り値:
```json
{
  "tier": "Tier 0",
  "merged":    [{"issue": 51, "pr": 61, "sha": "..."}],
  "escalated": [{"issue": 52, "pr": 62, "reason": "ci-guard が failure"}],
  "dropped":   []
}
```

- **merged**: 自動マージ済み。ユーザーに PR とマージ SHA を報告
- **escalated**: auto-merge せず人間判断が必要。理由ごとに対応:
  - `検証 FAIL` → developer agent を resume して修正、再度 Workflow（該当 Issue のみ）
  - `内容チェック WARNING` → ユーザーに報告し判断を仰ぐ（マージするなら `/ship-pr --pr N --validated`）
  - `ci-guard が failure` → CI ログを確認して修正
  - `L3` → メインセッションが worktree の `.md` 差分を diff レビューし、`ci-guard` green ならマージ。E2E はマージ後の新規セッションで実行（`worktree-validation-protocol.md` §4）
  - `コンフリクト` → メインセッションが `git.md` §2「コンフリクト解消」の手順で merge 取り込み → push → CI 待ち → マージ。同一ティアの Issue が同じファイル（`utils/verdict.ts` のような集約ファイルや docs の同一表）を共有すると兄弟マージ後に必ずここに来るので、次回は Issue 分割の時点で共有ファイルを持たせないか直列化する
- **dropped**: agent 死亡 or skip。エラーを報告

### Step 6: 次のティアへ進行

ティアの merged Issue がマージされると依存が解け、次ティアが unblock される。

1. マージ済み Issue を完了としてマーク
2. 新たに unblock された Issue を次ティアとして特定
3. **Step 3.5（origin 同期: fetch + ff-only）を再実行**してから、次ティアの Issue で Step 4（Workflow）を再実行。
   前ティアの auto-merge 済み土台を次ティアの worktree ベースへ確実に取り込む

> auto-merge により merge → 次ティア unblock が Workflow 内で完結するため、複数ティアを
> 続けて流せる。escalated が残るティアのみ人間が介入する。

### Step 7: 全完了

#### 7a. ローカル main を同期（必須）

auto-merge は PR を **origin/main にのみ**反映する。ローカル作業ツリーは自動更新されず
origin より遅れて drift するため、**MCP サーバ・各種ツールはローカルから起動する以上、
マージ済みでもローカルでは旧コードが走る**。最終報告の前に、メインセッションが **Step 3.5 と
同一手順**（`git.md` §2）でローカル main を
origin へ同期する。これはティアごとの同期の**最終回**にあたる。

- `--ff-only` なので、ローカルに未コミット変更や独自コミットがある場合は**安全に失敗**
  （force しない・データ消失なし）。失敗したら同期できなかった旨と理由を報告し、ユーザーに
  手動同期を促す（自動 stash / reset はしない）。
- 成功したら同期後 SHA を報告する。MCP サーバコードを変更した Epic の場合は
  「ローカル main を `<sha>` に同期。live MCP に反映するには `mcp__garmin-db__reload_server()`
  （シグネチャ不変変更は zero-touch）。スキーマ形変更を含む場合のみ `/mcp` 再接続」と案内する。

#### 7b. Cleanup（マージ済み worktree/ブランチの安全掃除）

7a の同期後、メインセッションが `bash scripts/cleanup-merged-worktrees.sh` を実行する
（dry-run ではなく実行）。auto-merge で残った `.claude/worktrees/*` と `feat/*`・`worktree-*`
ブランチのうち、**origin/main にマージ済み かつ clean なものだけ**を削除する。

- 安全: `git worktree remove`（**`--force` なし**）+ `git branch -d`（**`-D` 禁止**）。dirty な
  worktree や未マージブランチは git が拒否＝残す。消せなかったものは warn 報告のみで止まらない。
- 実行後、スクリプトのサマリ（removed worktrees / deleted branches / skipped(理由付き)）を
  オーケストレータが報告する。

#### 7c. 報告

全 Issue が完了したら報告:

```
All implementations complete for Epic #{epic}:
  #51 → merged (PR #61)   [auto-merged: L1 PASS + ci-guard ✓]
  #52 → merged (PR #62)   [auto-merged: skip + ci-guard ✓]
  #53 → escalated (PR #63) [WARNING: 内容チェック — 要レビュー]

Local main: synced to <sha>   (または: ff-only failed — 手動同期が必要)
Cleanup: removed N worktree(s), deleted M branch(es); skipped K (理由)
```

## DuckDB 並列安全性

- 実装はテスト時 mock DB を使用 → 並列 OK
- DB schema migration が必要な PR → マージは順次（依存関係で自然に制御）

## Notes

- auto-merge ゲートと例外（人間ゲート）は `worktree-validation-protocol.md` §6 が正本。Workflow はそれを実装しているだけ
- **L3 は Workflow に載せない**: diff レビューはメインセッションが行う（同 §4）
- 各 PR の結果（merged/escalated）は Workflow 返り値からユーザーに提示し、GitHub で実際のマージ状態を確認する
