---
name: analyze-activity
description: Analyze a single running activity end-to-end — ingest the data, prefetch the context bundle and the deterministic run report, write the one coach-review section, and store it in DuckDB for the Web app; or catch up every activity in a range that is still missing analyses. Use when the user asks to analyze a run / activity for a date, or to analyze the runs that were missed (例:「ランを分析」「10/15のアクティビティを分析」「今月の分析漏れを分析して」「直近1週間で分析できていないactivityを分析して」). Argument is the target date YYYY-MM-DD (defaults to today), or `missing [N days | YYYY-MM-DD..YYYY-MM-DD]` for catch-up mode.
argument-hint: [YYYY-MM-DD | missing [N | start..end]]
---

# Analyze Activity Command

日付 $ARGUMENTS（省略時は today）のランを取り込み、コーチレビュー（`run_note`）を書いて DuckDB に登録します。
Web 版がそれを描画します（Markdown レポートは作らない）。**最初に、使える道具で道筋を選びます**:

- **`Workflow` ツールがある（ローカルの Claude Code）** → A. workflow に任せる
- **無い（claude.ai のチャット、Claude Duet、クラウドセッション）** → B. このセッションで順に行う。
  `Workflow` が無いことを理由に止まったり、走者に別の環境を案内したりしない

## A. workflow に任せる

このスキルの指示が Workflow 呼び出しの明示的オプトインに相当します:

```
Workflow(name="analyze-activity", args={"date": "$ARGUMENTS"})
```

`$ARGUMENTS` が空なら `args` を省略するか `{"date": "<today>"}` を渡します。workflow が取り込み →
`run-note-analyst` による `run_note` 生成 → 校正 → 登録までを行います。

## B. このセッションで順に行う

workflow と同じ段を、garmin-db コネクタのツールで順に行います（環境によってツール名に `mcp__garmin-db__` などの接頭辞が付きます）。
ツールが見つからない・接続エラーになるときは、データが自宅のマシンにしか無いので推測で書かず、
「garmin-db コネクタに接続できません（自宅のマシンかトンネルが止まっている可能性があります）」と伝えて止まります。

1. **取り込み**: `catch_up_ingest(end_date=<対象日>)` → `ingest_activity(date=<対象日>)` で activity_id と activity_date を得る。
   返り値のどこかに error があれば、そのドメインとエラー名を報告に入れる（「差分なし」と書かない）。ランが無ければ
   「その日にランはありません」と取り込みの要約を一言伝えて終える
2. **材料を読む**: `get_run_note_inputs(activity_id)` を 1 回だけ呼び（`report` が REPORT、`context` が CONTEXT）、同じターンで
   `get_analysis_contract("run_note")` を読む。error や空の REPORT・CONTEXT なら書かずに報告して終える
3. **run_note を書く**: `.claude/agents/run-note-analyst.md` の書き方（唯一のテスト、段のあるセッション、シーンの facts、
   数値は転記、出力例）に従って `analysis_data` を組む。evidence キー・moment_id・signal 名は REPORT に実在するものだけを使う。
   analyst 定義の `Write` とファイルパスの報告はこの道筋では行わない
4. **検証**: `validate_section_json("run_note", analysis_data)` が `valid: true` になるまで、`errors` の `loc` の箇所だけを直す
5. **校正**: 日本語の誤字・誤変換・活用崩れだけを直す。数値・キー・evidence / moment_id / signal の値・意味は変えない
6. **登録**: `insert_section_analysis_dict(activity_id, activity_date, section_type="run_note", analysis_data=<検証済みのもの>)` を
   1 回だけ呼ぶ。`success` が true なら「コーチレビューを登録しました（Web で見られます）」と、書いた内容の要点（story と
   next_challenge）を伝える。false なら `errors`（grounding ゲートの拒否理由）をそのまま伝え、自分で直して再送しない

キャッチアップモードも同じ手順を 1 件ずつ直列に回します。

## A の戻り値の扱い

- `status: "done"` → `succeeded` に `run_note` があれば「コーチレビュー登録完了」。`failed` に入っていれば grounding ゲートの拒否理由（`errors`）をそのまま伝える。自動リトライはしない
- `status: "no_run"` → その日にランが無かった。`catch_up_summary` を一言報告して終了

分析結果は Web 版が DuckDB から描画します（Markdown レポートは作らない）。

## キャッチアップモード（`missing`）

複数日・未分析分が対象のとき（「分析漏れを分析して」「日曜と昨日のワークアウトを分析して」など）は、日付を推測せずこのモードで処理します。

1. **範囲**: `missing` 単独 → 直近 14 日、`missing 7` → 直近 N 日、`missing 2026-07-01..2026-07-31` → その範囲。日付の列挙はそれぞれを対象日にする
2. **未分析の列挙**（1 回だけ）: `mcp__garmin-db__find_unanalyzed_activities(start_date, end_date)` の結果を日付昇順の表で先に示す（0 件なら終了）
3. **直列に 1 件ずつ**: DuckDB は single writer なので同時に 2 件を走らせない。A なら完了通知を受けてから次の `date` で Workflow を起動し、B なら 1 件の手順 1〜6 を終えてから次へ進む
4. 各件の報告は 1 行（日付 / activity_id / 登録可否）
5. 最後に同じ範囲で `find_unanalyzed_activities` を再実行し、残件と `errors` を報告する（自動リトライはしない）
