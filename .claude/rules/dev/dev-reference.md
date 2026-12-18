---
paths:
  - "packages/**"
  - ".claude/**"
  - "scripts/**"
  - "docker/**"
  - ".github/**"
  - "docs/**"
---
# Development Reference

参照用辞書。手順は `implementation-workflow.md`、検証とマージは `worktree-validation-protocol.md`、git は `git.md` が正本。

## 1. Project Workflow

- コードを変える開発タスクは Issue（Design + Test Plan）を作ってから実装する。設計が PR より先に残り、`/implement` やレビューが Issue を基準にできるため
- skip レベルの例外（#1051）: 変更が `.claude/rules/` `.claude/skills/` `docs/` `CLAUDE.md` だけ（`packages/` `scripts/` `docker/` `.github/` `.claude/agents/` `.claude/hooks/` `.claude/workflows/` を含まない）なら Issue は不要。Worktree + PR は変わらず要る（`main` は PR 経由でしか変わらない。skip レベルで省略できるのは Issue だけ）。PR 本文に Background / Change / Verification を書き、PR を設計記録にする。lessons.md の昇格もこの例外に入る
- プランの要否と粒度は `implementation-workflow.md` Phase 0 の Tier 判定が正本（`design-approved` の Issue はそれ自体がプラン / リスク条件に当たればフル / それ以外は軽量）
- 軽量プラン構造:
  ```
  Issue: #{number} | TBD
  Validation Level: L1 | L2 | L3 | skip
  目的: {何を・なぜ 1〜2 行}

  ### Files to Create/Modify
  - `packages/.../foo.py` -- modify

  ### Test Plan
  - [ ] test_method_handles_null [unit] -- None → []
  ```
- フルプラン構造（thin plan は Phase 0 で差し戻す）:
  ```
  Issue: #{number} | TBD
  Type: Implementation | Roadmap
  Validation Level: L1 | L2 | L3 | skip

  ### Files to Create/Modify
  - `packages/.../foo.py` -- new | modify

  ### Interface
  class FooBar:
      def method(self, x: int) -> str: ...

  ### Risks
  - [検証済] DuckDB の JSON 型は nested object をサポート (v0.9+)
  - [未検証] Garmin API の rate limit が bulk fetch に影響する可能性 → spike 推奨

  ### Test Plan
  - [ ] test_method_happy_path [unit] -- x=5 → "5"
  - [ ] test_method_edge_case [unit] -- x=-1 → raises ValueError
  ```
- Garmin API の値（`typeKey`、フィールド名、単位）に依存する設計は、プラン前に対象アクティビティの実データで値を確かめ、観測値を Risks に `[検証済]` で書く。確かめられないうちは `[未検証]` のまま実装しない。hiking を `typeKey=="hiking"` 前提で作り、実際は `"mountaineering"` で 0 件になった（#921）
- プラン確定後（フルは承認、軽量は提示）: Issue 作成（TBD のとき）→ `design-approved` 付与 → そのセッションが worktree で実装して PR（`implementation-workflow.md` Phase 1）。`/implement <epic>` の起動条件も同じ節にある

### Issue Sync

Issue body の Design / Test Plan は最新に保ち、Change Log に `(Plan):` `(Build):` `(Done):` `(Ship):` で追記する。
プラン確定時、Design / Test Plan が下の品質基準を満たす Issue に `design-approved` を付けてから実装に入る（単発 Issue でも付ける。`/implement` はこのラベルで絞り込む）。Design 節が無い・番号不明・dry-run のときは省く。

### design-approved 品質基準
- Test Plan に test_xxx 形式の関数名がある
- 各テストに [unit|integration] マーカーがある
- 入力値・期待値が具体的（数値 or 文字列）
- 新規クラス/関数 → Interface にシグネチャがある

満たさない Issue はラベルを外し、Issue コメントで補完を依頼する。

## 2. Git & Branching

- コード調査は Glob / Grep / Read（ローカルとクラウドで同じ）。型・import エラーは `ruff` / `mypy`、フロントエンドは `tsc` で確かめる
- garmin-db が古いままなら `reload_server()`、それでも直らなければ `/mcp`
- PR: 1 PR = 1 Sub-issue、title は Conventional Commits、body に `Closes #{issue}`
- Commit: Conventional Commits + Co-Authored-By。関心事は 1 つ（"and" が要るなら分ける。revert と bisect が 1 単位で効くように）
- 並列: 各 worktree = 1 branch = 1 PR。兄弟 PR マージ後のコンフリクト解消は `git.md` §2

## 3. Testing

- 本番データに依存するテストは書かない（CI とクラウドには実データが無く、手元でしか通らないテストになる）。マーカーは `unit` / `integration` / `performance` / `garmin_api` のどれかを付ける（`--strict-markers`）
- unit = mock・I/O なし・<100ms、integration = mock DuckDB、performance = 実データ可（無ければ skip）
- 読み取り専用 fixture は `scope="class"` / `scope="module"`
- DB fixture（#1062）: スキーマ付きファイル DB は root conftest の `initialized_db_path`（`tests.support.schema.init_schema(path)` のテンプレートコピー。fixture を使えない helper は `init_schema(path)` を直接呼ぶ）。スキーマ検証だけなら `memory_db_path`（名前付き in-memory DuckDB）。`GarminDBWriter()` を直接呼ぶのは旧スキーマからの migration を検証するテストと `memory_db_path` 上の DDL 検証だけにする。テストごとに ~3.5 MB のファイルと 1-2 s の DDL ができ、687 ファイル / 2.2 GB per run で I/O が止まった
- 実行順序に依存しない。テストごとに別の `activity_id` を使う（xdist で並列に走るため）
- テスト名は Issue Test Plan の `test_xxx` をそのまま使う（照合できるように）
- 受け入れテスト（`tests/acceptance/`）はオーナーが変える（`CLAUDE.md`）。落ちたらコードを直す

## 4. Architecture

- Filter at ingest: データ変換は ingest 時に行う。query 側の WHERE で汚いデータを隠すと、別の reader が同じ汚れを踏む
- HR ゾーンは Garmin native（`heart_rate_zones` テーブル）から読む。計算式（220-age 等）やハードコードは走者の実ゾーンとずれる
- 過敏な評価は閾値緩和ではなくカテゴリ分離で解く: 「厳しすぎる」と言われたら、一律に測っているものを training_type / 文脈で分けられないかをまず問う（例: ペース CV はテンポ走はシビアに、LSD / 時間重視ロングは緩く）
- 評価ロジックと契約の同期: データ層の評価ロジック（閾値・期待値・カテゴリ分け）を変えたら、`contracts.py`（`get_analysis_contract` の thresholds / instructions）も同じ PR で変え、契約側のテストを Test Plan に入れる。agent は契約を読んで評価するので、ずれるとテストは通ったまま出力品質だけが落ちる（#215 → #252）
- 単位の境界（km vs m）: DuckDB の `splits.distance` は km（`1.0` = 1km ラップ）、純粋モジュール `objective_fitness.segments`（`best_contiguous_segment` / `run_best_efforts`）は m を受け取る（内部で `target_distance_km * 1000` と比較）。DB のスプリットを渡す reader / query は 1000 倍してから渡す。忘れても例外は出ず、`run_best_efforts` が全ランで 0 件を返して客観フィットネス曲線・Critical Speed パネルが黙って空になる。m 単位 fixture の純粋関数テストでは見つからないので、km 単位の DB を通して出力が非空であることを確かめるテストも置く
- DuckDB の接続は `get_connection()` / `get_write_connection()` を使う（pre-commit の `no-direct-duckdb-connect` が raw `duckdb.connect()` を止める）。single writer なので locked エラーはリトライ（3 回, 2s backoff）
- DuckDB の日付は `datetime.date` で返るので、MCP/JSON の前に `str()` にする
- DB は 100+ activities の実データで、git 管理外なので消すと戻せない。削除・全件再生成はユーザーに確かめてから。直すときは `--tables X --activity-ids N --force` の surgical update を先に考える
- リファクタでは call site をすべて同時に直す。alias / re-export の互換 shim は残さない（使われ続けて二重の正本になる）

## 5. Real Data Validation

- worktree コードは subprocess（`uv run --directory <worktree> ...`）で検証し、`reload_server` は使わない。reload モデルと live 確認は `worktree-validation-protocol.md` §7
- MCP tool を変えたら実 activity_id で `statistics_only=True/False` の両方を確かめる
