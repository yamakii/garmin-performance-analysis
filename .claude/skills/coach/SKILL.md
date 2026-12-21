---
name: coach
description: General coaching consultation — answers the athlete's training question (race strategy and pacing before a race, gear, training theory applied to their own plan, "should I…") after reading their own standing rules, goals, current block and this week's prescription, so the answer is anchored to their plan and data rather than generic advice. Use for running questions that are not today's readiness (/daily-checkin), a completed practice run (/run-debrief) or race (/race-debrief), the weekly plan (/weekly-review) or block registration (/plan-block) (例:「戸田ハーフの狙いを相談したい」「帰宅ラン用のシューズを相談したい」「ジョグで速くなるのはなぜ？」「保護期間は保守的すぎない？」). Argument is the question (optional).
argument-hint: [question]
---

# Coach（コーチへの相談）

`$ARGUMENTS`（省略時は会話の直前の質問）に、**この走者の目標・計画・データに根ざして**答えてください。
今日の体調・終わった 1 本・週の計画・ブロック登録の相談は、それぞれの専用スキルの手順で答えます。

## Step 1: 準備（1 回の ToolSearch でまとめてロード）

```
ToolSearch(query="select:mcp__garmin-db__get_coaching_rules,mcp__garmin-db__get_current_standing,mcp__garmin-db__get_athlete_profile,mcp__garmin-db__get_weekly_prescriptions,mcp__garmin-db__get_activity_context,mcp__garmin-db__save_activity_context,mcp__garmin-db__get_symptom_status,mcp__garmin-db__save_symptom,mcp__garmin-db__get_activity_by_date,mcp__garmin-db__get_run_report,mcp__garmin-db__get_acwr,mcp__garmin-db__get_load_trend,mcp__garmin-db__get_gear_wear,mcp__garmin-db__get_race_readiness,mcp__garmin-db__get_db_catalog,mcp__garmin-db__query_db,mcp__garmin-db__export")
```

リモートの garmin-db（クラウドセッション、claude.ai のチャット、Claude Duet）には `export` が無いので、履歴の集計を `query_db` で行います。ToolSearch が無い環境では、ツールはすでに読み込まれています。

## Step 2: 答える前に必ず読む（同じターンで並列）

- `get_coaching_rules(scopes=["conversation"])`
- `get_current_standing()`: 目標・目標ペース・今のブロックの目的と段・実証済みの量。答えが計画と食い違うなら、食い違いと理由を明示する
- `get_athlete_profile()`: 目標自身の達成基準と `focus_notes`（書いた時点の仮説）
- `get_weekly_prescriptions(week_start_date=<今週の開始日>)`: 今週の処方（日別の正本）
- `get_activity_context(start_date=<14日前>, end_date=<今日>)`
- `get_symptom_status()`: 痛み・違和感の記録と症状ゲート（量・強度の相談では答えの前提になる）

質問に応じて足すもの: 量・負荷・故障リスクは `get_acwr()` / `get_load_trend()`、シューズは `get_gear_wear()`（持っているシューズはここで読み、走者に聞かない）、レースの狙いは `get_race_readiness()`、特定のランは `get_activity_by_date` → `get_run_report`、走者自身の履歴や過去との比較は `get_db_catalog` で場所を見て `query_db`（Python で回す大量の集計だけ `export`）。

## Step 3: 判断と出力

姿勢と判断（見方・点検・保守的なゲート・反論への対応）、走者ルール・走者が述べた事情の扱いは
`.claude/rules/analysis/analysis-standards.md` §3（質問の受け止め方は同節「走者が自分の見立てを添えて聞いたとき」）に従います。
読んだ計画とデータは答えを外さないための下地で、答えそのものは走者の問いへの自分の見方です。
このスキルで加えるのは次の点だけです:

- 走者が条件や方針を示していれば、それを前提に答え、別案で置き換えない。聞かれていない解決策（やり方の手当て）や代案は付け足さない。見方の角度を広げるのはこれに当たらない
- データが無いことは「分からない」と言う（実績の範囲の外側を推測で言い切らない）
- 冒頭で自分の見方を述べ、根拠は見方を支える分だけ出典と一緒に添える。質問は最大 1 つで、データで答えが出ないときだけ
- 処方・ブロック計画を変えると決まったら、ここでは保存せず `/weekly-review`（版のペア更新）か `/plan-block` に渡す。Garmin への登録は `/schedule-workout`
