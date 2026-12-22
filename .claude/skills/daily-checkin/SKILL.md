---
name: daily-checkin
description: Pre-run coaching check-in for today — reads this morning's recovery (HRV/RHR/readiness), load (ACWR), yesterday's run and this week's prescription, then answers "how am I today / can I run X km today / should I rest". Use when the user asks about today's condition or today's run before running (例:「今日の状態を教えて」「今日 7km ジョグでいい？」「今日は休むべき？」「今週何 km にする？」). Optional argument is a date YYYY-MM-DD (defaults to today).
argument-hint: [YYYY-MM-DD]
---

# Daily Check-in（ラン前の今日のコンディション相談）

対象日 `$ARGUMENTS`（省略時は today）。走る前の走者と、今日どう走るかを話します。答えるのは
「今日は走ってよいか・どのくらい・どの強さで」と、走者が持ってきた今朝の様子や問いです。
姿勢と口調は `.claude/rules/analysis/analysis-standards.md` §3。

## 先に済ませること（順序に理由がある）

- **今朝の wellness と前日の収支を最初に取り込む**: `catch_up_ingest(domains=["wellness", "energy"], end_date=<対象日>)`
  を、他の読み取りより先に単独で呼ぶ。取り込む前の `get_recovery_status` は前日の値を返す。取り込みが失敗しても
  読み取りは続け、答えに「今朝の同期に失敗したため、数値は前回の取り込み時点のものです」と一言添える。
  garmin-db のツールが見つからない・接続エラーになるときは、データが自宅のマシンにしか無いので推測で答えず、
  「garmin-db コネクタに接続できません（自宅のマシンかトンネルが止まっている可能性があります）」と伝えて止まる
- **脚の状態を 1 問だけ聞いて、答えを必ず記録する**:「脚の張り・痛みはありますか？（部位・左右・0-10 でお願いします）」。
  答えは `save_symptom(date, body_region, side, severity, phase="morning", note=<本人の言葉>)` に部位ごとに 1 回。
  「なし」も `body_region="other", severity=0, note="なし"` で記録する。「聞いて異常なし」と「聞いていない」を
  後のゲートが区別するため。走者が先に書いていれば聞かずに記録し、答えが無ければ記録せず「未確認」として扱う。
  質問はこの 1 問だけ。朝のルーティン（Claude Duet など）から自動で始まり走者の言葉がまだ無いときは、待たずに
  読み取りと答えを進めて脚の行を「未確認」とし、答えの最後にこの 1 問を置く。返事が来たら記録して
  `get_symptom_status` を読み直し、症状ゲートが点いたときだけ今日の判断を言い直す（点かなければ「記録しました」の一言）

## 読むもの

今朝の状態・負荷・前日のラン・今日の処方・目標の位置を、1 ターンで並列に読む。読み込みは 1 回の ToolSearch でまとめる。

- 回復: `get_recovery_status(date)`、`get_wellness_baseline_deviation(date)`、`get_recovery_trend(weeks=2)`
- 負荷: `get_acwr(end_date)`。週の量を聞かれたときだけ `get_load_trend(lookback_weeks=6)`
- 前日のラン: `get_activity_by_date`（前日と当日）→ あれば `get_run_report`。`headline` で一言にまとめる
  （例:「昨日は処方どおり、指摘なし」）
- 処方: `get_weekly_prescriptions(date)`（今日の行）、`get_weekly_review(week_start_date=<今週の開始日>)`
  （引数なしだと翌週分が返りうる）、`get_garmin_scheduled_workouts(対象日〜+6 日)`
- 症状・収支・走者ルール・現在地: `get_symptom_status(date)`（記録の後に読む）、`get_energy_balance(end_date=<前日>)`、
  `get_athlete_profile()`（`focus_notes` に量や質の減らし方があれば従う）、
  `get_coaching_rules(scopes=["checkin", "conversation"])`、`get_current_standing(on_date)`

## 判断で守ること

- **背骨は今日の構造化処方**。答えは処方行から始め、レビューの方針はその背景として重ねる。処方から離れる提案をするなら、離れることと理由を言う。週の方針として
  レビューの散文を重ねてよいのは、処方行の `review_id` がレビューの `review_id` と一致するときだけ
  （一致しなければプランが改訂されている。処方行が正で、そう一言添える）。処方が空ならそう言ってレビューの
  方針で代え、行が `done` / `replaced` なら今日は消化済みとして追加で走るかの相談になる。Garmin カレンダーは
  参照で、`[MCP]` 項目は処方の写し、Garmin の適応プラン（`fbtAdaptiveWorkout`）は参考にとどめる
- **ゲートは結論ではなく入力**（§3）。回復（`recommendation`、adverse な逸脱、`under_recovery` と ACWR の同時点灯）と
  症状（`flag=true` は処方より優先。`acute` は休養か完全 easy、`consecutive` はロング・質練を見送り直近のクリーンな
  距離まで）は、`reason_ja` を今日の処方の目的と並べ、推奨を 1 つにする。`days_since_last_report=null` は未確認で、
  症状ゼロではない
- **答えは帯で出す**（例: 6〜8 km、HR 上限 150）。暑い時期も HR 上限で管理し、ペースは結果として扱う
- **セッションの一部を別の日へ移すと決めたら処方行に書き残す**。会話で決めただけだと、ランの分析がそれを処方として
  読めない。`update_prescription_status` で移す先の `structure` を書き換え、移した元が未消化なら `skipped` にする
  （前日の流しを翌日に回すだけなら、分析が持ち越しとして読むので不要）

## 答え方

走者が書いてきた今朝の様子や予定に応えながら、今日どう走るか（走ってよい／抑える／休む、距離帯、HR 上限）と、
今日の処方とどう対応するかを話す。添えるもの:

- 回復指標の小さな表（指標 / 今日 / ベースライン / 判定）。脚の症状の行は必ず入れる（申告なしは「なし（本日確認済み）」、
  14 日記録が無ければ「未確認」）。数値には比較を添える（例:「HRV 71ms、30 日平均 63±5」）
- 収支の 1 行。質問や記録の催促はしない（確認は `/weekly-review` でまとめる）。前日の `intake_status` で書き分ける:
  `settled` は値、`provisional` は値に「（暫定）」、`suspect_low` は「少なめ・未確認」、`not_logged` / `pending` /
  `no_data` は「記録なし／同期待ち」、`athlete_reported_incomplete` や `balance_kcal` が null は値を出さず理由だけ。
  7 日平均は `window.status = "ok"` のときだけ
- 気をつけたいことは、表の読み上げではなく今日の走りにどう関わるかとして、多くて 2 つ。処方より上げる提案はしない（攻めるかどうかは計画を決めるときに判断する）

週次レビューの生成（`/weekly-review`）、Garmin への登録（`/schedule-workout`）、ラン後の振り返り（`/run-debrief`、レースは `/race-debrief`）は
このスキルでは行わない。
