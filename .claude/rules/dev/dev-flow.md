---
paths:
  - "packages/**"
  - ".claude/**"
  - "scripts/**"
  - "docker/**"
  - ".github/**"
  - "docs/**"
---

# Dev Flow

コードを変える作業の流れと、マージしてよい条件の正本。git のコマンドは `git.md`、GitHub は `github-cli.md`。

## 1. 流れ: 1 Issue = 1 スレッド（またはセッション）= 1 PR

1. **Issue**: 目的、受け入れテスト（`test_xxx` の名前・入力・期待値）、触らないもの。`.claude/rules/` `.claude/skills/`
   `docs/` `CLAUDE.md` だけの変更は Issue を省き、PR 本文に Background / Change / Verification を書く
   （`dev-reference.md` §1）。`/decompose` が作った `design-approved` の Issue はそれ自体が計画で、前提が崩れて
   いなければ plan mode を通さない。
   **完了の条件**: 作り始める前に、何ができたら終わりかを Issue の `## 完了の条件` に短く書く。Issue の無い変更では
   依頼者への最初の返答（Projects ではスレッドの返信）に書き、PR 本文の先頭に同じ見出しで写す。中の数字・言葉の
   範囲・選んだ選択肢は理由と一緒に書く。依頼に条件が添えてあれば、それを使う
   - オーナーに先に聞くのは、次のどれかに当たり、かつリポジトリ・データ・記録済みのオーナー決定で決まらないもの
     だけ: 根拠のない数字・しきい値、読み方しだいで結果が大きく変わる言葉の範囲、振る舞いが変わる選択肢の選び分け。
     同じ Issue の問いは 1 回にまとめる（7.）
   - それ以外は聞かずに妥当なデフォルトを選び、選んだものと理由を条件に書いて進む。違っていれば PR で直す
   - 自明な変更（誤字、リンク切れ、既存ルールどおりの小さな修正）は条件 1 行で、確認なしで進む
   - 上に当たらなくても条件に自信がないときは、下書き PR で出してよい。冒頭に「どの条件に自信がないか」を 1 行で
     書く（書けないなら下書きにしない）。下書きは auto-merge もマージもしない。Projects ではスレッドが調整役に知らせ、先に調整役がその 1 行を
     見て、リポジトリ・データ・記録済みのオーナー決定で答えが出るなら、答えと判断の根拠を PR に 1 行残してスレッドに
     返す。スレッドは条件に反映して ready にし、§4 へ戻す。先に聞く 3 つに本当に当たるものだけを、理由を添えて
     オーナーに回す（調整役のいないセッションではオーナーが見る）
   - 完了の報告（PR の `## Verification` と依頼者への報告）は、条件ごとに満たしたか、変えたなら何をなぜかを並べる
2. **計画の重さ**: 公開 interface（MCP ToolDef の追加・引数、モジュールをまたぐシグネチャ）、DB スキーマ・migration・
   ingest 時の導出、analyst 定義・`.claude/workflows/`・`.claude/hooks/` の挙動、新しい依存、選択がオーナーの判断に
   属するもの、のどれかに当たれば plan mode でオーナーの承認を取る。それ以外は短い計画を示して進む
3. **場所と並列**: Projects ではスレッドが 1 Issue を受け持ち、自分のブランチを切って PR まで進める。その PR が
   マージされたらスレッドの実装は終わりで、次の Issue を同じスレッド・同じブランチで続けない。依頼が独立した
   複数の Issue に分かれるときは、スレッドが順番に片付けず、Issue に切って（`/decompose`）調整役に返す。調整役は
   同じファイルを触らない 5 本までを別々のスレッドで並べ、触るファイルが重なるものは前の PR のマージを待って
   始める（12/19 の PR #1760〜#1777 のうち 9 本が 1 スレッド 1 ブランチで直列に作られた反省）。スレッドはそれぞれ
   別のクラウドのコンテナで動くので DB・ポート・`ci-check` のロックは共有しない。同時に 1 本ずつにするのは次の
   2 つの手順だけ: §3 の評価ケースの実行と、マージ後のリモート garmin-db の再起動と確認。待つのはその手順だけで、
   実装・テスト・PR 作成・CI は並列のまま進める。「PC を使う作業」のようにくくって広げない。この 2 つに無い手順は
   対象外で、足すときはぶつかった実例を添えてここを直す。上限は問題が出たら見直す（オーナー決定 2026-12-20）。ローカルの対話セッションは
   `git worktree add`、背景ジョブは `EnterWorktree`（`git.md` §2。worktree 内のコマンドの書き方は `worktree-commands.md`）
4. **テストから書く**（§2）
5. **done**: `bash scripts/check.sh` が通り、受け入れテストが緑。Web の見た目や MCP の返す形が変わるなら `/verify`
   の結果（スクリーンショットか出力）を PR の `## Verification` に貼る。`packages/` を変えたら、全体の
   `uv run --directory <checkout> bash scripts/ci-check.sh` も通す。ローカルでは Stop hook が check.sh を走らせ、
   失敗なら差し戻す（3 回で打ち切り）。クラウドでは CI が同じことをする
6. **PR とマージ**: `/ship-pr` が commit → push → PR（本文に `## 完了の条件`、`Closes #N`、`## Verification`）→ reviewer agent →
   確かめた指摘の修正 → CI 待ち → マージを受け持つ。マージしてよいかは §4
7. **オーナーの確認は 1 件ずつ**: オーナーが読む・決めるもの（1. の先に聞くこと、2. の計画、§2 の受け入れテスト、
   §3 の全件評価）は、それだけで 1 つの確認として出し、進捗報告や他の依頼にまとめない。何を（URL）見て何を
   決めればよいかを書く。
   返事が来るまでその Issue の先へは進まない（他の Issue は進めてよい）。返事が無いまま実装・マージしない

## 2. テストから書く

- MCP ツールの入出力か DB スキーマが変わる変更では、最初に受け入れテストだけの commit を push し、オーナーが
  読んでから実装に入る（オーナー決定 2026-12-19）。数は全部読める本数に絞る
- それ以外は、落ちるテストを 1 本書いてから直す
- 単体テストだけで済ませない。挙動が変わるなら MCP を通る end-to-end（`tests/acceptance/` の形、`call_tool` 経由）を
  1 本以上。集計・判定のロジックには property テスト（hypothesis）、書き換え・移行には新旧に同じ入力を通して
  比べる differential テストが合う
- `tests/acceptance/` はオーナーが変える。落ちたらコードを直す

## 3. 環境ごとの確かめ方

- **実データの無いクラウド**: `data/` も Garmin の認証も無く、リモート garmin-db はホストの main で動くので、未マージの
  コードを実データで呼べない。PR では `check.sh` / CI を通し、リモート garmin-db の `query_db` で変更ツールが返すはずの
  主要な数値を作って `## Verification` に書く。マージ後、オーナー（PC のセッション）にホストで main 同期と
  `bash scripts/remote-mcp.sh restart` を頼み、反映されたらリモート garmin-db で同じ activity を呼んで確かめる。
  終わるまで報告に「マージ後確認 未了」と書き、同じツールへ変更を重ねない。不合格なら revert
- **analyst 定義（`.claude/agents/*-analyst.md`）**: 定義はセッション開始時に読み込まれるので、同じセッションでは
  新しい定義の挙動を確かめられない（#742）。マージ前は diff を読んで構造・出力キー・捏造ガードを確かめ、マージ後に
  新しいセッションで `/analyze-activity 2025-10-09`（Activity `20636804823`）を流す。構造（run_note が非 null、
  grounding ゲート通過、`section_analyses` 登録）は不合格なら revert、内容（数値が REPORT と一致、課題が outside かつ
  adverse なシグナルか off-plan の軸か `policy.verdict == "concern"` に乗る）は警告。終わるまで同じ定義へ変更を重ねない
- **workflow スクリプト**: `Workflow(name=...)` もセッション開始時の版を走らせる（#1093）。途中で新版を走らせるなら
  `Workflow({scriptPath: "<checkout>/.claude/workflows/<name>.js", args})`。返り値の `promptPreview` で版を確かめる
- **コーチが読む文章**（`contracts.py` の契約、`.claude/agents/`、コーチ系 skills = `plugins/manifest.json` の
  `plugins` に載るもの、コーチの会話で読まれる rules、memory）を変えたら、`coach-incident-protocol.md` §3 の評価を
  通してからマージする。既定は関係する 2〜3 件を 1 回ずつ。20 実行は確認なしで回せる上限で、全件はオーナーに聞く
  （オーナー決定 2026-12-19、12-20）。開発の手順だけの文章（`.claude/rules/dev/`、`not_distributed` の skills、
  `CLAUDE.md` の Changing the code）は対象外で、`## Verification` にそう書く
- **評価は PC で回す**: 評価ケース（`cases.local.json`）は git 管理外で PC にしか無い。クラウドのスレッドは PR を
  作ったら `## Verification` に「評価: 未了（PC）」と、変えた文章と効くはずの面（`run_note` か skill 名）を書き、
  PC のセッション（Projects ではスレッドからオーナーの PC へ Remote Control）に回すよう頼む。PC 側が関係する
  ケースを選んで `--only` で回し、ケース id・結果（落ちたものの `--reps 2` を含む）を PR に追記する。結果が
  載るまで auto-merge を有効にせず、マージもしない
- **リソース**: `ci-check.sh` は約 2 GB を使い、コンテナが 16 GiB 未満なら flock で直列化して待つ。この待ちは外さない。
  `can't start new thread` は cgroup `pids.max` に当たった環境の揺らぎで、差分と無関係なテストが落ちる。`ci-guard` を正とし、
  手元で切り分けるならそのテストだけ `-n 0` で回す

## 4. マージしてよい条件

- `ci-guard` が success で mergeable。merge API はルールセットが `ci-guard`（`owner-gate` を含む）を要求するので、
  セッションがゲートを飛ばすことはできない。マージは `merge_method=merge`（`git.md` §1）
- 高リスクパス（`ci.yml` の `risky`: hooks・settings・`.claude/workflows`・`.github`・ci-check・docker・依存マニフェスト・
  マイグレーション・`tests/acceptance`）を含む PR は、yamakii の `owner-approved` ラベルを `owner-gate` が待つ。
  オーナーがラベルを付けて auto-merge を有効にするので、セッションは PR の URL を伝えて次へ進む。Claude は
  オーナーのトークンで動くので、ラベルを付けない（付けるとオーナーの承認と区別できない）
- 条件を満たす PR は PR ごとの確認なしにマージしてよい（恒久承認 #886。マージのみで、main への直接 push や
  force push は含まない）。検証の失敗、CI の失敗、コンフリクト、Issue の `## Merge gate` が未達、§3 の評価が要るのに結果が PR に無い、
  §1.7 のオーナーの確認が済んでいない、のどれかに当たるときはマージせず、
  PR の URL と理由を報告する
- **自動マージを既定にする**（オーナーの恒久依頼 2026-12-20）: レビューと指摘の修正まで終えて push したら、PR ごとに
  聞かずに merge commit の auto-merge を有効にする。CI が済んでいて有効にできないときは、全チェックの合格を見て
  そのままマージする。先に有効にすると、レビュー前に入ってしまう。有効にしないのは、下書き、高リスクパス
  （オーナーが有効にする）、上の「マージせず」に当たる PR。マージ後の作業（再起動・実データ確認）が残る PR は、
  それを報告に書く
- マージ後: ローカル main を同期し（`git.md` §2）、`bash scripts/cleanup-merged-worktrees.sh`。背景ジョブは
  `ExitWorktree(action="remove")` で戻ってから行う

## 5. live MCP サーバへの反映

MCP サーバは安定した shim と差し替えられる worker でできている（Epic #478）。

| 変えた場所 | 反映 |
|-----------|-----|
| worker 側（tools/ handlers/ database/ 等）でシグネチャ不変 | `reload_server()` |
| tool の追加・削除・引数の変更 | `reload_server()` と `/mcp` 再接続 1 回 |
| shim 側（`server.py` / `worker_client.py`） | `/mcp` 再接続か次のセッション。`reload_server` では変わらない |

- `reload_server` は呼んだ時点の cwd に worker を固定する。worktree の中で reload してその worktree を消すと、
  遅延 import のツールだけが `ModuleNotFoundError` で落ちる。worktree を出たら main の checkout から reload し直す
- ingest 時の導出を変えたら「reload → backfill → 再分析」の順にする。reload 前に `/analyze-activity` を流すと、
  古い worker の `ingest_activity` が再導出して backfill の値を戻す（Epic #827）
- 未反映のコードは live tool ではなく subprocess（`uv run --directory <checkout> python -c ...`）で確かめる。
  サブエージェントは `reload_server` を呼ばない（呼ぶと `mcp__garmin-db__*` を失って戻れない）
