---
name: plan-block
description: Interactively register or update the mid-term training plan (mesocycle blocks and the long-run ladder) into DuckDB, read later by the weekly review, daily check-in and analysis. Use when the user wants to set or revise the training block plan / long-run ladder (「ブロック計画」「ロング階段」). The Web app is read-only, so registration happens here.
---

# ブロック計画コマンド

選手の**中期計画（メソサイクル・ブロックとロング階段）**を対話で登録/更新し、`save_training_blocks` で DuckDB に保存します。

## 重要事項

- **洗い替え方式**: `training_blocks` は user_id 単位で**全件まるごと置き換え**られる。1 ブロックだけ直す場合も「変更しないブロックを含めた全件」を渡すこと（取りこぼすと消える）
- 保存が `{"error": ...}` を返したら何も書き込まれていないので、次へ進む前に確認する
- **ロング階段は週 1 エントリ**で、各週は `target_km` / `target_minutes` の**どちらか一方だけ**（時間で管理する週は分）
- **このスキルは日々のワークアウトを作らない**。曜日ごとの処方は週次レビュー（`save_weekly_prescriptions`）の担当。ここはあくまで「どの週にロングを何 km まで伸ばすか」までの粒度
- **Garmin には一切書き込まない**（カレンダー登録は `/schedule-workout` の担当）

## ワークフロー

### Step 1: 現状の読み込みと表示

既存のブロック計画を取得する：

```
mcp__garmin-db__get_training_blocks()
```

返却は `{blocks, active_block, ladder_step, on_date, week_start_date}`。`blocks`（フェーズ / 期間 / タイトル / 質練/週 / 減量モード）、現ブロックのロング階段、今週のステップ（前週 → 今週 → 次週）を表で要約する。`blocks` が空なら「**未登録です**」と明示する。

この返却内容を**ベース**として保持する。以降の対話で変更がなかったブロックはこの値をそのまま流用する。

### Step 2: 対話で編集内容を収集

`AskUserQuestion`（無い環境では本文で）で項目ごとに小分けして聞く。想定される編集操作：

- **ブロック追加**: 新しいフェーズ（例: テーパー、レース週、リカバリー）を末尾/途中に足す
- **ブロック修正**: 期間・目的・質練本数・減量モード・カットバック規則を直す
- **ブロック分割**: 1 ブロックを 2 つに割る（例: build を build + cutback に分ける）
- **ロング階段の編集**: 週ごとの目標距離/時間・HR 上限・種別（`build` / `hold` / `cutback` / `race` / `taper`）を直す

各ブロックで確認する項目（phase・期間・purpose・weight_mode・質練の本数と種類・long_run_ladder・cutback_rule・notes。形と値の正本は `save_training_blocks` のツール説明）を、既存値を初期値にして聞く。

`notes` は、走者があとでスマホで読み返す文章です。コーチの覚え書きではなく、
`.claude/rules/analysis/analysis-standards.md` §3 の姿勢と言葉で、走者に話すように書きます。Step 1 で読んだ登録済みの
`notes` を文章の手本にします。計画を直したときは、経緯を後ろに足していくのではなく、いまの計画を説明する文章に書き直します
（以前の版は履歴に残る）。

### Step 2.5: アンカーなしの対案（大きな計画判断のときだけ）

登録済みの計画から考えると、考え直しを求められても小さな手直しで終わりやすい（既存案がアンカーになる）。
大きな判断では、既存計画を見ない別エージェントにゼロから組ませ、Step 3 で 2 案を並べて選手に選んでもらう。

**起動条件**（どれか 1 つに当たれば実行する）:

- 変更が**ブロック境界**に触れる（ブロックの追加・分割・削除、`start_date` / `end_date` の移動、`phase` の付け替え）
- **ロング階段**の組み方を変える（ピーク距離・伸ばす段数・据え置き/カットバックの置き方）
- **質練の構成**を変える（`quality_sessions_per_week` / `quality_types`）
- 選手が**見直し・考え直し**を求めた（「見直したい」「ゼロから考えたい」「そもそもこの計画でいいか」など）

どれにも当たらない小修正（メモ・タイトルの修正、1 段だけの HR 上限の修正など）では実行しない。

**手順**:

1. 事実を集める: `get_current_standing()` の `goals[]` と `proven`、goals の `notes`（`get_athlete_profile()`、目標自身の成功条件）、Step 1 の `blocks` の**今日より前の週**（週開始・phase・`kind`。cutback / recovery / taper は「意図的な減量週」）、`get_activity_context(<16 週前>〜<今日>)`。`focus_notes` 等の散文・過去の結論は転記しない。
2. 下の**ブリーフ**の `{...}` を埋めて `Agent(subagent_type="general-purpose")` を 1 回呼ぶ（新しいエージェント定義は作らない）。ブリーフには **今日以降の登録計画・選手が Step 2 で出した編集案・メインセッションの見立てを一切入れない**。
   サブエージェントが無い環境（claude.ai のチャット、Claude Duet）では、同じブリーフを自分で読み直し、ブリーフに書いた情報と使ってよいデータだけで対案を組む。既存計画を見たあとなので完全には目隠しにならないと、Step 3 で選手に一言添える。
3. 返ってきた JSON を控え、Step 3 で並べて示す。`tools_called` に「読まないもの」が混ざっていたら、その対案は使わず理由を添えて選手に伝える（アンカーが外れていないため）。

**ブリーフ（テンプレート）**:

````markdown
あなたはランニングコーチです。下の目標に向けた中期計画（フェーズ・ロング階段・週量）を、既存の計画を一切見ずにゼロから組んでください。

## 目標（goals[] ＋ notes を転記）
{goal_rows_json}

## 現在地（事実のみ）
- 実証済み: {proven_json}
- 過去の週（減量週の低い週量を体力低下と読まない）: {past_weeks_json}
- 走者が述べた事情: {activity_context_json}

## 基準
- today: {YYYY-MM-DD}
- 計画期間: {plan_start} 〜 {最も遠い目標の race_date}
- 週の開始曜日: {week_start_day}（0=月曜）

## 使ってよいデータ（これ以外のツール・テーブルは読まない）
- mcp__garmin-db__get_load_trend(lookback_weeks=16)
- mcp__garmin-db__get_acwr()
- mcp__garmin-db__get_post_event_window()
- mcp__garmin-db__get_recovery_trend(weeks=8)
- mcp__garmin-db__get_long_run_progression_gate(activity_id=<下の export で得た直近ロングの activity_id>)
- mcp__garmin-db__export(format="csv", query=<次の SQL のみ>)。返った handle の CSV は Read で読む。リモートの garmin-db（クラウドセッション、claude.ai のチャット、Claude Duet）では export が無いので、同じ SQL を mcp__garmin-db__query_db で読む
  SELECT activity_id, activity_date, total_distance_km, total_time_seconds, avg_heart_rate
  FROM activities
  WHERE activity_date >= '{today の 16 週前}' AND total_distance_km >= 15
  ORDER BY activity_date

## 読まないもの
- get_training_blocks / prefetch_weekly_review_context / get_weekly_review / get_weekly_prescriptions / get_garmin_scheduled_workouts
- get_athlete_profile / get_current_standing / get_activity_context（必要な分は上に転記済み）
- 上の SQL 以外の export（training_blocks / weekly_reviews / athlete_profile 系のテーブルを含む）

## 進め方
1. まず **requirements** を立てる: レース当日までに何ができている必要があるか（最長ロング、週量、レース前に必要なロングの本数、テーパーの長さなど）を、目標と一般的なトレーニング原則から根拠付きで列挙する。
2. 測定データで**現在地**を確かめる: 直近の週量と最長ロング、ACWR、レース後の保護期間、回復トレンド、直近ロングの伸長ゲート。
3. requirements から**逆算**して phases / ladder / weekly_volume を組む（現在地から requirements まで、無理のない伸ばし方とカットバックで届くか）。届かないときは、届かないことをそのまま requirements の `feasible: false` に書く。
4. 選んだ一つひとつに理由を付ける。

## 出力（JSON を 1 つだけ返す）
{
  "requirements": [{"id": "R1", "statement": "...", "basis": "...", "feasible": true}],
  "phases": [{"phase": "base|build|peak|taper|race|recovery|cutback", "start_date": "YYYY-MM-DD", "end_date": "YYYY-MM-DD", "purpose": "...", "quality_sessions_per_week": 0, "quality_types": []}],
  "ladder": [{"week_start": "YYYY-MM-DD", "target_km": 0.0, "target_minutes": null, "kind": "build|hold|cutback|race|taper"}],
  "weekly_volume": [{"week_start": "YYYY-MM-DD", "target_km": 0.0}],
  "rationale_per_choice": [{"choice": "...", "reason": "...", "requirement_ids": ["R1"]}],
  "tools_called": ["get_load_trend", "..."]
}
`ladder` は週 1 エントリで、`target_km` と `target_minutes` はどちらか一方だけを持つ。
````

### Step 3: 全件を提示して承認を得る

**Step 2.5 を実行したとき**は、全件の提示より先に 2 つの案を並べ、**違いだけ**をその理由と一緒に示して選手に選んでもらう。同じ項目は表に入れず「その他は同じ」と一行で書く。

```markdown
## 2 つの案の違い

| 項目 | 案 A（登録計画＋今回の編集） | 案 B（アンカーなしの対案） | B の理由 |
|------|------------------------------|----------------------------|----------|
| ロングのピーク | 28km（W5） | 30km（W6） | R2: レース前に 30km を 1 本（rationale_per_choice より） |
| テーパー | 2 週 | 3 週 | R4: … |

その他は同じ。どちらで進めますか？（A / B / 一部を組み合わせる）
```

- 「B の理由」は `rationale_per_choice` の `reason` と `requirement_ids` から引く。A 側の理由が会話や登録計画の `purpose` / `notes` にあればそれも添える。どちらかを推して決めない（選ぶのは選手）
- `feasible: false` の requirement があれば、表の下に一文で示す（どちらの案でも届かない前提があるため）
- 選ばれた案（組み合わせを含む）を `save_training_blocks` の形（`phase` の値、週 1 エントリのラダー、`target_km` / `target_minutes` の排他）に直してから、下の全件提示に進む

組み立てた**全ブロック**（変更していないブロックも含む）を Step 1 と同じ表形式で提示し、変更点を箇条書きで添える。

- 「洗い替えのため、以下の全件で置き換えます」と明示する
- 変更点は「何を → 何に」の形で示す
- 「この内容で保存します。よろしいですか？」と確認する
- 修正要望があれば該当箇所を直して再提示し、承認まで繰り返す

### Step 4: 保存

承認を得たら、MCP ツールで保存する（Bash 許可不要）：

```
mcp__garmin-db__save_training_blocks(blocks=<全ブロックのリスト>)
```

### Step 5: 結果の要約表示

保存後、結果を要約表示する：

```markdown
## 保存完了

- **ブロック数**: [count] 件
- **バージョン**: version_id=[version_id]（以前の計画は履歴として復元可能）
- **現在アクティブ**: [active_block.title]（[start_date] 〜 [end_date]）
- **今週のロング階段**: [current.target_km]km
```

`count` と `version_id` は `save_training_blocks` の返り値。アクティブブロックと今週のステップは保存後に `get_training_blocks()` を再取得して確認する。
