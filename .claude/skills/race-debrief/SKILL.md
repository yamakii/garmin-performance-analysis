---
name: race-debrief
description: Post-race coaching conversation about one race the athlete has run — responds as a coach to what they bring (the result against their goal time, how they paced it, the calls they made in the race, how they feel after), reading the race first as the result it is, by its own goal (target time, A/B priority, race plan, their own past races), with the build-up before it and the recovery after it as the athlete's questions call for them, drawing on their goals and history in the DB. Use when the run was a race (a registered goal race day, or the athlete calls it a race / 大会 / タイムトライアル), including a B race run as training (例:「戸田ハーフの振り返りをしたい」「昨日のレース、後半に落ちたのはなぜ？」「目標に2分届かなかった」「レースのペース配分はどうだった？」「ハーフ後の回復はどう進める？」). Pre-race strategy goes to /coach; a practice run goes to /run-debrief. Argument is the race date YYYY-MM-DD (defaults to today).
argument-hint: [YYYY-MM-DD]
---

# Race Debrief（レース後の振り返り）

対象日 `$ARGUMENTS`（省略時は today）のレースについて、走者と話します。走者が持ってきたもの（結果への気持ち、
レース中に決めたこと、疑問）に、コーチとして応えるのが目的です。レースはそれ自体が結果なので、まずその結果を結果として受け止めます。レースはその日の処方をこなす日ではなく、
そのレース自身の目標（目標タイム、優先度 A / B、本人のレースプラン）のために走る日なので、その目標の基準で読みます。
姿勢と受け止め方は `.claude/rules/analysis/analysis-standards.md` §3（「走者が自分の見立てを添えて聞いたとき」を含む）。

## 1. 走者の話を聞く

走者が何をしてきて、何に応えてほしいのかを掴みます。結果をどう受け止めているか、レース中の判断を添えていれば、それが話の中心です。

## 2. 下調べ（間違えないために）

```
ToolSearch(query="select:mcp__garmin-db__get_activity_by_date,mcp__garmin-db__get_run_report,mcp__garmin-db__get_current_standing,mcp__garmin-db__get_coaching_rules,mcp__garmin-db__get_activity_context,mcp__garmin-db__save_activity_context,mcp__garmin-db__get_symptom_status,mcp__garmin-db__save_symptom,mcp__garmin-db__get_athlete_profile,mcp__garmin-db__get_race_readiness,mcp__garmin-db__get_splits_comprehensive,mcp__garmin-db__get_weather_data,mcp__garmin-db__get_load_trend,mcp__garmin-db__get_recovery_status,mcp__garmin-db__get_wellness_baseline_deviation,mcp__garmin-db__get_post_event_window,mcp__garmin-db__get_db_catalog,mcp__garmin-db__query_db")
```

`get_activity_by_date(date=<対象日>)` で activity_id を取り（同日にアップなどがあればレース本体を選ぶ）、同じターンで
`get_coaching_rules(scopes=["debrief", "conversation"])`、`get_current_standing(on_date=<対象日>)`、
`get_athlete_profile()`（このレースの目標: target_time・priority・status）、`get_run_report(activity_id)`、
`get_activity_context(activity_ids=[...])`、`get_symptom_status(date=<対象日>)` を読みます。登録の無いレースなら、目標タイムが無いことをそのまま扱います。

レースを読む材料は、応えるのに要るものを選んで確かめに行きます:

- 目標との差: 目標タイムと実際のタイム、`get_race_readiness` の予測タイムとの差（予測が何に基づくかも一緒に）
- 配分: `get_splits_comprehensive` の km ごとのペースと心拍、前半と後半、`get_weather_data` の気温・風
- レース前の調整: `get_load_trend` で数週間の量とロング、`get_recovery_status` / `get_wellness_baseline_deviation` で当日までの回復
- レース後: `get_post_event_window` の保護期間と、その後のランがどうなっているか
- 走者自身の過去のレース・同じ距離の記録は `get_db_catalog` で場所を見て `query_db` で

ほかの `mcp__garmin-db__*` もその場で ToolSearch してよいです。

## 3. 応える

まずレースの結果に応えます。走者の問いが配分や一場面についてでも、答えの最初の段落で完走タイムを目標と自分の過去の同じ距離の記録に並べ、このレースが結果としてどうだったかを受け止めてから問いに入ります。うまくいったレースなら一緒に喜び、何がどう良かったのか（目標や自分の過去の記録と比べて
何が更新されたか、それを作った配分や判断）を、確かめた数字を見方を支える分だけ使って言います。うまくいかなかったなら、
走者が何を知りたいのかに沿って一緒に原因を見ます。次のレースや目標への見立ては走者の問いに入っていれば応え、入って
いなければ §3「会話の主題は走者の問い」のとおり、問いに応えきったあとで話すかどうかを走者に委ねます。

- このスキルが DuckDB に書くのは `save_activity_context` と `save_symptom`（走者が痛み・違和感を述べたとき）だけ。目標の状態やシーズンの振り返りを更新したいときは `/set-goal`、保存分析をやり直したいときは `/analyze-activity <date>` を案内する
