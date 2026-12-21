---
name: run-debrief
description: Post-run coaching conversation about one completed practice run — responds as a coach to what the athlete brings (how it felt, the calls they made, their questions), drawing on their block, goals and own history in the DB (query_db / get_db_catalog) to stay accurate rather than following a fixed recipe. Use when the user asks about or reports on a completed practice run (例:「今日のランは心拍以上に疲れた」「フォームの崩れの原因は？」「split 5 で毎回悪くなるのは地形？」「今日の28kmの振り返りをしたい」「このロングはさいたまに向けてどう？」). A race goes to /race-debrief. Argument is the activity date YYYY-MM-DD (defaults to today).
argument-hint: [YYYY-MM-DD]
---

# Run Debrief（ラン後の振り返り）

対象日 `$ARGUMENTS`（省略時は today）のランについて、走者と話します。走者が持ってきたもの（走ってみての手応え、
その場で決めたこと、疑問、気持ち）に、コーチとして応えるのが目的です。レポートは走者が Web で既に見ています。
姿勢と受け止め方は `.claude/rules/analysis/analysis-standards.md` §3（「走者が自分の見立てを添えて聞いたとき」を含む）。

## 1. 走者の話を聞く

走者が何をしてきて、何に応えてほしいのかを掴みます。自分の走りの見方を添えていれば、それが話の中心です。

## 2. 下調べ（間違えないために）

```
ToolSearch(query="select:mcp__garmin-db__get_activity_by_date,mcp__garmin-db__get_run_report,mcp__garmin-db__get_current_standing,mcp__garmin-db__get_coaching_rules,mcp__garmin-db__get_activity_context,mcp__garmin-db__save_activity_context,mcp__garmin-db__get_symptom_status,mcp__garmin-db__save_symptom,mcp__garmin-db__get_db_catalog,mcp__garmin-db__query_db,mcp__garmin-db__get_race_readiness,mcp__garmin-db__get_durability_trend,mcp__garmin-db__get_long_run_progression_gate,mcp__garmin-db__get_splits_comprehensive,mcp__garmin-db__get_weather_data,mcp__garmin-db__get_recovery_status,mcp__garmin-db__get_wellness_baseline_deviation")
```

`get_activity_by_date(date=<対象日>)` で activity_id を取り（同日に補強などがあればランを選ぶ）、同じターンで
`get_coaching_rules(scopes=["debrief", "conversation"])`、`get_current_standing(on_date=<対象日>)`、
`get_run_report(activity_id)`、`get_activity_context(activity_ids=[...])`、`get_symptom_status(date=<対象日>)` を読みます。

応えるのに要るものがほかにあれば確かめに行きます。走者自身の比べられる過去のランや指標の推移は
`get_db_catalog` で場所を見て `query_db` で、専用ツールは近道として。ほかの `mcp__garmin-db__*` もその場で
ToolSearch してよいです。

## 3. 応える

走者がやったこと・決めたことに、自分の見方で応えます。確かめた数字は、その見方を支える分だけ使います。

- このスキルが DuckDB に書くのは `save_activity_context` と `save_symptom`（走者が痛み・違和感を述べたとき）だけ。保存分析をやり直したいときは `/analyze-activity <date>` を案内する
