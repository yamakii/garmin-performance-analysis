---
name: weekly-review
description: Coach-perspective weekly review of the Garmin training plan for a target week W, weighing the prior completed week's results, past reviews, and goals, then saved to DuckDB. Use when the user asks for a weekly training review. Optional argument is the target week; with none, a smart default picks the current or next week based on today.
argument-hint: [target week]
---

# Weekly Review

これからこなす**プラン週 W** の処方を、**直前の完了週 W-1 の実績**・過去レビュー・目標を踏まえてコーチとして組み、
DuckDB に保存します。W が進行中なら、today までに W で走った分を「今週ここまで」として補足的に加味します。
姿勢は `.claude/rules/analysis/analysis-standards.md` §3。専用エージェントには委任せず、このセッションが組みます。

このスキルが答えるのは「W をどう走るか（各日の処方）と、その理由」です。理由はブロックとラダー段、
積み上げか deload か、回復、目標までの距離から来ます。保存したレビューは Web と `/daily-checkin` が読み、
処方行は日々の判定とランの分析の正本になります。

## 読むもの（数値は再計算しない）

- `catch_up_ingest(end_date=today)` を最初に呼ぶ（書き込み。処方と実績の突き合わせもここで走る）。続けて
  `prefetch_weekly_review_context(target=$ARGUMENTS)`（None | "this" | "next" | "YYYY-MM-DD"）が W の確定と
  read 系の結果（プロフィール・負荷・`get_recovery_trend` / `get_recovery_status` / `get_wellness_baseline_deviation`・
  補強・収支・ブロック・処方・Garmin カレンダーほか）を 1 往復で返す。確定した W・W-1・`week_in_progress` を一言で示す
- 同じターンで `get_activity_context(start_date=prev_start, end_date=week_end_date)`、
  `get_coaching_rules(scopes=["planning", "conversation"])`、`get_current_standing(on_date=week_start_date)`。
  走者が述べた事情と走者ルールは、実績・回復の読みに反映する。扱い方は
  analysis-standards §3
- バンドルの値は決定的に算出済みで、閾値の正本はツール側。読み直して計算し直さない。各キーは null-on-error なので、
  欠けたキーは「取得できなかった」と講評に書いて続ける
- profile が未登録（`current_focus` が null かつ目標が空）なら、レビューを作らず `/set-goal` を促して止める

## 判断で守ること

**骨格は登録済みのブロックとラダー段**（`/plan-block` で登録したもの。Garmin Coach の適応プランは正ではない）。
`training_block` の `block`・`ladder_step`（`current` が W のロング目標。`previous` / `next` と比べて伸長・据え置き・
カットバックを読む）・`weeks_to_block_end`・`quality_sessions_per_week` / `quality_types`・`weight_mode` を使う。
ブロックが null なら `/plan-block` を一文で促し、負荷と回復で組む。ラダーが null なら「W はラダー未定義」。
W に登録済みの処方（`prescriptions_current_week`）があれば、改訂はその行から差分で組む。W-1 の遵守は
`prescriptions_prev_week.adherence` をそのまま引用する。

**目標から逆算した W のフェーズと、登録ブロックとのギャップ**を A / B レースそれぞれの視点で短く言う。
`focus_notes` が局面や質練の本数を定めていればそれに従い、無ければ残り週数で: 12 週超は有酸素ベース・筋持久力
（ロング漸増、Z2 中心、質練は週 1 まで）、6〜12 週は筋持久力とマラソンペース耐性、5 週以内は専門的耐久とテーパー
（ロングをピークから漸減、総量を落とす）。A / B で残り週数が大きく違えば、直近のレースを優先しつつ本命 A の土台と
矛盾しないテーマにする。
比べる相手は Garmin ではなくブロック。Garmin は `garmin_conflicts`（`quality_on_long_day` / `second_quality_session` /
`quality_in_cutback_week`）があるときだけ、その項目と置き換え案を 1〜2 文で触れ、空なら触れない
（`scheduled_workouts` が null のときだけ `get_garmin_scheduled_workouts` で補う）。

**節目の週だけ、アンカーなしの対案を並べる**。ブロックやフェーズの境界（`weeks_to_block_end = 0`、または
`block.start_date` が W 内）、レースの直後（`load_trend.long_run.event_window.last_event.date` が W-1 内）、レース戦略の
判断（W 内にレース、または走者がペース配分を相談）に当たる週は、既存計画を見ない別エージェントに W からレースまでを
組ませ、2 案を走者に選んでもらう。手順は `/plan-block` の Step 2.5 をそのまま使い、目標行と standing は
`get_current_standing` から転記する（バンドルのキーはブリーフに入れない）。計画期間は W から最も遠い `race_date` まで。
戦略判断で起動したらレース当日のペース配分も求める。選手が選ぶまで W の処方は確定しない（ブロックが変わるなら
登録は `/plan-block`）。

**積み上げか deload かは、2 つのゲートと、回復・痛みで決める**。
- 進行ゲート: `load_trend.long_run.gate` と `recovery.long_run_recovery_cost.cost_flag`。`cost_flag = true` なら
  ロングを伸ばさず同距離で反復する。`insufficient_data` は「翌朝コストは未評価」
- カットバック: `cutback_due_long_run`・`cutback_due_event_window` のどちらかで `cutback_due`。
  これは回復や進行ゲートの指標では覆さず、理由を `gate_counterweight` と並べて推奨を 1 つにする。覆すのは
  `cutback_override` だけ（reason を引用）
- 回復・痛み: 朝の回復指標の崩れが続いている（HRV ベースライン割れの連続 `under_recovery` か
  RHR `fatigued`）か、症状ゲートが点いていれば、`cutback_due` や `cutback_override` の有無によらず抑える
- 週量の連続増（`load_trend.volume.consecutive_build_weeks`）と `acwr.status` は負荷の参考として値を示すだけで、
  それだけを理由に `cutback_due` や減量にしない
- 何をどの順で減らすかを `focus_notes` が定めていればそれに従い、無ければ次の deload にする
- deload はロングを直近ピーク比 −30〜40%、週量 −20〜30%、質ゼロ、休養 +1 日。`cutback_due = false` なら進行ゲート
  GREEN を条件に小刻みな漸進（時間 +5〜10%、上限 +10〜15%）。保護期間中（`event_window.in_window`）はロングを
  `ceiling_km` 以下に（deload と競合したら小さい方）。`insufficient_data` なら直近の確定ピーク以内

**負荷と回復は掛け合わせて読む**（RHR・HRV・睡眠・training readiness）。HRV `under_recovery` か
RHR `fatigued` のとき、ACWR が caution 以上なら「積み過ぎ・回復不足」、optimal なら睡眠・生活要因を疑い、どちらも
抑える。HRV も RHR も崩れていなければ、ACWR が高くても「順調に吸収」で漸進の根拠になる。
睡眠スコアが低い週（おおむね 60 未満）は主因の候補として触れる。回復データが欠けた週は
「回復データ不足のため負荷ベースで講評」と書く。
- 症状: `symptoms.status.flag = true` は `cutback_due` と同格で、回復が緑でも優先する（該当部位に負荷が乗る種別を
  落とし、ロングは直近のクリーンな距離まで、質練ゼロ。`reason_ja` を引用）。記録が無ければ「症状記録なし」と書く
  （省かず、記録を促さない）
- early-warning: 個人ベースライン逸脱（`baseline_deviation`）があれば、続くかどうかを見る対象として 1〜2 文で
  触れる（1 日だけの逸脱は質練を外す理由にしない）。無ければ「ベースライン内」

**体重・収支**は `energy_balance` と `weight_mode` で（目標帯の正本は `analysis/energy_balance.py`）。`window.status = ok`
なら `target.verdict` を週平均の収支と目標帯の関係として一文で、体重の推移と食い違う `calibration.status` を添える。
記録不足・途切れや null は「摂取記録が不足のため体重のみで判断」と、この節で 1 回だけ書く。
- 窓内の `intake_source = "food_log"` かつ `intake_status = "provisional"` の日は、週次レビューの時点で確定する
  （走者の決定）。聞かずに日ごとに `save_intake_confirmation(date, status="complete", note="週次レビューで確定")` を
  保存し、確定した日と摂取 kcal を一行で示す（抜けに気づいたら後から足せる）
- 窓内に `intake_status = "suspect_low"` の日があれば、確定せずに 1 つの質問にまとめて聞き、答えを日ごとに
  `save_intake_confirmation(date, status="complete"|"incomplete", note=<本人の言葉>)` で保存する
- どちらかを保存したら `get_energy_balance(end_date=<energy_balance.end_date>, window_days=7)` を読み直す

**W の各日を処方する**（Garmin の予定を採点するのではない）。重点（`current_focus` / `focus_notes`）を最優先にし、
重点が高強度の優先度を下げているならスピード偏重のセッションは慎重に扱う。
- 各行と推奨に時間・距離・心拍（`fitness_summary.hr_zones` から bpm。`gap_detected=true` なら `recent_runs` を基準）を
  入れる。暑い時期も心拍上限で管理し、ペースは結果として扱う
- ロングは必ず 1 本（`ladder_step.current`、deload なら短縮。ラダー未定義なら直近ロングと進行ゲートから決めて
  `overall` で触れる）
- 連続ランを制限する: 週 3〜4 回なら 3 日連続にしない、週 5 回なら 4 日連続にしない、週 6 回なら 1 日休養
- 中間レース（priority B）は全力 PB を狙わず制御された練習として扱い、W がそれを意識しすぎた高強度になっていないか
  確かめる。補強は頻度と配置（高強度ランと同日・連続でないか）と `category_counts` の中身
- 実績の評価は W-1 主軸。補強・山行（`strength` / `hiking`）は週間距離・ACWR・フォームに含めず、回復と負荷の
  文脈でだけ扱う（0 件なら「補強記録なし」）
- `past_review` の指摘がどうなったかに触れる

**W の天気を確かめてから日を並べる**。場所は planning の走者ルールにある練習地（無ければ一度だけ聞き、planning の走者ルールとして残すかも同じ問いで
確かめる）。
`WebSearch` で「<練習地> 10日間天気」を探し、日別の最高・最低気温・降水確率・降水量・雪・風が載るページ
（tenki.jp の 10 日間天気など）を `WebFetch` で読み、W の日ごとに確かめる。予報の値は発表時刻と出典つきで引用し、
推測で埋めない。質練（threshold / tempo / interval）かロングの日が雨・雪・強風になりそうなら、天気の良い日との
入れ替えを選択肢として示す（上の連続ランの制限は保つ）。処方表は推奨する並びで保存し、
入れ替え案は `recommendations` に 1 件で書く。走者が入れ替えを選んだら、下の「週の途中でプランを改訂するとき」の
手順で保存し直す。検索や取得ができない、W が予報の範囲外、のときは「W の予報は取得できなかった」と書いて続ける。

## 答え方

走者が添えて話したこと（週の手応え・事情・迷い）があれば、まずそれに自分の見方で応える。そのあと
「対象週 W（プラン）を実績週 W-1 で評価する」と一文入れ、次の順で示す。処方を変えない週や、走者の問いが
1 点に絞られた週でも、7 つとも出す（処方表は保存する処方そのもので、Web と `/daily-checkin` がこれを読む）:

1. 実績サマリー（W-1 主軸、W 進行中分は補足）
2. W のブロックとラダー段（`previous → current → next`、質練枠）と W-1 の処方遵守（ずれの理由を一文）
3. 目標逆算フェーズと登録ブロックのギャップ（対案を出した週はその直後に「2 つの案の違い」表）
4. 負荷トレンドと積み上げ / deload の判定（ロング連続伸長週数を主軸に、週量ランプ・ACWR は参考、保護期間は上限 km）
5. 先週の回復の質（負荷×回復、症状、ロングの翌朝コスト、early-warning）と体重・収支、W の天気
6. 対象週 W の処方表（日付 / セッション / 判定 / コメント。各行が保存する処方 1 件。判定は ✅ ブロック通り /
   🟡 条件付き / 🔴 ブロックと矛盾するので置き換えた）
7. goal_alignment、recommendations（最大 2 件、具体値つき）、overall（ロングへの言及を含む）

回答も散文も日本語で、散文はポイントごとに 1〜2 文。散文に絵文字を書かない（記号は処方行の `rating` だけ。散文にあると保存が
拒否される）。`cutback_due` や「積み過ぎ・回復不足」・`cost_flag` の結論は、`expected_phase`・`recommendations`・
処方行を同じ向きに揃える。

## 保存（レビュー → 構造化処方の 2 段）

表示のあと、2 段とも保存を呼びます（拒否されたら返ったエラーをそのまま報告する。呼ばずに拒否を推測しない）。
対案を並べた節目の週だけは、走者が案を選んでから保存します。
日別プランの正本は処方行で、レビュー JSON は背景の散文です。保存キーは W の開始日・終了日（週の開始曜日は
`athlete_profile.week_start_day`、0=月〜6=日、無ければ月曜）。同じ W の再実行は上書きせず新しい版として追記されます。

```
mcp__garmin-db__save_weekly_review(review)   # -> {status, user_id, week_start_date, review_id}
```

```json
{
  "week_start_date": "YYYY-MM-DD",
  "week_end_date": "YYYY-MM-DD",
  "review_date": "YYYY-MM-DD",
  "review_data": {
    "plan_week_start": "YYYY-MM-DD",
    "actuals_week_start": "YYYY-MM-DD",
    "this_week": {"volume_km": 0.0, "run_count": 0, "intensity_distribution": {}, "hr_discipline": "...", "highlights": ["..."]},
    "prev_week_adherence": {"prescribed": 5, "done": 3, "replaced": 1, "skipped": 1, "pending": 0},
    "garmin_next_week": [{"date": "YYYY-MM-DD", "title": "...", "type": "..."}],
    "block_alignment": "ビルド期 3 週目、ラダー 3 段目 (25km)。あるべきフェーズと整合",
    "garmin_conflicts": [{"date": "YYYY-MM-DD", "garmin_title": "...", "reason": "..."}],
    "periodization": {
      "weeks_to_a_race": null, "a_race": "<A レース名>", "weeks_to_b_race": 17, "b_race": "<B レース名>",
      "expected_phase": "...", "block_phase": "build", "ladder_step_km": 25.0, "weeks_to_block_end": 2, "gap": "...",
      "load_trend": {
        "long_run_build_weeks": 3, "cutback_due_long_run": true, "consecutive_build_weeks": 3,
        "last_cutback_weeks_ago": null, "acwr": 1.43, "acwr_status": "caution",
        "cutback_due_event_window": false, "cutback_due": true,
        "weekly_ramp": [{"week": "YYYY-MM-DD", "load_km": 31.0, "longest_run_sec": 6000}]
      }
    },
    "recovery": {
      "rhr_trend": "stable", "rhr_median_7d": 48, "rhr_median_30d": 50,
      "hrv_below_baseline_days": 1, "hrv_under_recovery": false, "sleep_score": 72,
      "recommendation": "easy", "load_recovery_verdict": "順調に吸収", "data_available": true,
      "early_warning_flag": false, "early_warning_note": null,
      "symptom_flag": false, "symptom_note": "症状記録なし",
      "long_run_recovery_cost": {"activity_id": 0, "criteria_fired": 2, "cost_flag": true, "insufficient_data": false}
    },
    "weight_tracking": {"recent_median_kg": null, "trend": "...", "flag": "...", "energy": {"...": "下記の 6 キー"}},
    "goal_alignment": "...",
    "recommendations": ["...", "..."],
    "overall": "..."
  },
  "agent_name": "weekly-review",
  "agent_version": "1.0"
}
```

- バンドルの値はそのまま転記する: `prev_week_adherence` ← `prescriptions_prev_week.adherence`、`garmin_conflicts` ←
  同名キー（`garmin_next_week` は衝突項目だけを `{date, title, type}` に）、`periodization.load_trend` ←
  `load_trend.long_run` / `load_trend.volume` / `acwr`、`block_phase` / `ladder_step_km` / `weeks_to_block_end` ←
  `training_block`（ラダーが分ベースなら `ladder_step_km` は null）、`recovery.symptom_flag` ← `symptoms.status.flag`、
  `recovery.long_run_recovery_cost` ← 同名キーの 4 項目（ロングが無ければ null）、`weight_tracking.recent_median_kg` ←
  `energy_balance.weight.recent_median_kg`、`weight_tracking.energy` ← `window.mean_balance_kcal` / `window.paired_days` /
  `window.required_days` / `target.verdict` / `target.calibration_status` / `logging.lapsed`（`energy_balance` が null なら null）
- 言葉で書くもの: `block_alignment`、`expected_phase`、`gap`、`load_recovery_verdict`、`early_warning_note`（逸脱なしは
  null）、`symptom_note`（null にしない）、`weight_tracking.trend` / `flag`、`goal_alignment`、`recommendations`、`overall`
- `plan_week_start` は W の開始日、`actuals_week_start` は W-1 の開始日、`review_date` は today

続けて処方表を構造化して保存する（返った `review_id` を渡す）:

```
mcp__garmin-db__save_weekly_prescriptions(week_start_date=<W の開始日>, prescriptions=[...], review_id=<review_id>)
```

```json
{"date":"2026-09-13","session_type":"long","purpose":"long_easy","allowances":{"walk":true},
 "title":"ロング25km ラダー3段目","target_km":25.0,"target_minutes":null,"hr_high":150,"hr_low":null,
 "rating":"✅","rationale":"ラダー3段目。進行ゲート緑。補給の歩きは可。"}
{"date":"2026-09-10","session_type":"easy","purpose":"easy","target_km":null,"target_minutes":35,"hr_high":150,"hr_low":null,
 "workout":{"template":"easy_strides","params":{"minutes":35,"hr_high":150,"reps":4}},
 "rating":"✅","rationale":"脚の回転を保つ神経筋刺激。35分は流しを含む当日の総量。"}
```

語彙と組み合わせの正本は `save_weekly_prescriptions` のツール説明で、合わない値は保存時に拒否される。守る規約:

- 判定は `rating`、コメントは `rationale`（ラダー段・カットバック・回復ゲートのどれに従ったかを 1 文）
- `purpose` は一般的なカテゴリで、選手の事情は `title` / `rationale` へ。登録済みレースの当日は `purpose="race"`
- 質練と流しは `workout` テンプレート（流しは `easy_strides`）。easy / long は HR 上限だけ（`hr_low` は null）
- **`target_minutes` の定義**: `long` / `easy` / `recovery` はその日走る全体（総量）で、W/U＋本体＋C/D に分けた
  本体だけの分数を入れてはいけない。`threshold` / `tempo` は本体のみ（前後 15 分はツールが足す）。`target_km` は
  どのセッションでも全体の距離。表示・時計・判定が同じ数字を指すよう、タイトルとコメントは別の総量を名乗らない
- 休養日も `session_type="rest"` の行にする。新しいバッチは新しいレビュー版とペアで保存する（同じ `review_id` で
  2 度目のバッチは拒否される）

**週の途中でプランを改訂するとき**は、処方だけを保存し直さない（散文と処方がずれる）。改訂後の方針で
`save_weekly_review` を呼んで `review_data.revision_note` に理由を 1 文入れ、新しい `review_id` で全日分の
`save_weekly_prescriptions` を保存する。返り値に `needs_reregistration` があるときだけ、ユーザーに確かめてから
`schedule_weekly_prescriptions(week_start_date=<W>, dry_run=False)` でカレンダーを揃える（扱いは `/schedule-workout`）。
どの行をどう変えたかを一言で報告する。

## 終わりに

`get_pending_trend_period(end_date=today)` が null 以外なら `Workflow(name="trend-narration", args=pending)` を起動し、
完了通知の `saved` を確かめてから再度問い合わせる。null・`saved` が true でない・同じ期間が再び返る・起動 4 回で止め、
失敗はその期間と理由を報告する（自動リトライしない）。リモートの garmin-db（クラウドセッション、claude.ai のチャット、Claude Duet）では `Workflow` が無いか家の DB に届かないので
起動せず、未生成の期間を伝える。

完了報告: どの W をどの W-1 で評価したか、保存した処方の件数（`count`）、Web で見られること（再実行は新しい版）、
生成したトレンド期間と `saved` の成否。
