---
paths:
  - "packages/**"
  - ".claude/**"
  - "scripts/**"
  - "docker/**"
  - ".github/**"
  - "docs/**"
  - "CLAUDE.md"
---

# Workflow Orchestration

## Plan-First / Implementation
- 流れ・計画の重さ・確かめ方・マージ条件は `dev-flow.md` だけに書く。他所に再掲しない
- 計画（plan mode で承認を取るもの）には検証手順（どう確かめるか）も含める
- 全変更で Worktree（またはブランチ）→ PR が必須。docs/rules だけの変更で省略できるのは Issue だけ（`dev-reference.md` §1）

## Self-Improvement Loop
- After ANY user correction: append to `.claude/tasks/lessons.md`
- Format: `- [YYYY-MM-DD] {mistake} -> {correct approach}`
- lessons.md はルール昇格前の一時バッファ（恒久ルールの正本ではない）。溜めっぱなしにせず定期的に triage する:
  再発防止をルール化できる教訓は `.claude/rules/` に昇格させ、一度きり・陳腐化したものは破棄する。
  棚卸しの手順は `/project-status` の Step 5 に組み込まれている
- lessons.md / settings.local.json は git 管理外。背景ジョブでは bg-isolation guard が shared checkout への
  Edit/Write を拒否するため、これらの追記・削除は Bash 経由の `uv run python` で行う（python 直叩き・Edit は不可）
- Write rules in `.claude/rules/` that prevent the same mistake from recurring
- 開発作業に入るとき（このルールが読み込まれたとき）: lessons.md の関連項目を確認する

## Bug Fix Autonomy
- バグ報告と CI 失敗は確認を待たずに根本原因を調べ、修正・検証まで進めてよい（外部副作用は下の Autonomy Boundaries に従う）

## Autonomy Boundaries
- 外部副作用は毎回確認する。PR マージの恒久承認（#886）はマージにしか及ばない。以下は別枠で、実行前にユーザーの確認を取る:
  - Garmin Connect への書き込み（`schedule_custom_workout` / `cleanup_generated_workouts(dry_run=False)` 等のカレンダー・ワークアウト変更）
  - cloud routine / scheduled agent / cron の作成・変更（`/schedule`, `/loop`, CronCreate）
  - GitHub リポジトリ設定の変更（branch protection, auto-merge, Dependabot, Actions 設定, secrets）
  - DB の削除・全件再生成（`--delete-db`, テーブル drop, `rm` を伴う data/ の操作）
- ユーザーの直接依頼がその操作自体であれば（例:「今日のロングランを Garmin に登録して」）、その 1 操作だけは依頼をもって承認済みとみなす。付随して発生する他の書き込み・削除・設定変更は都度確認する
- 背景ジョブ・非対話セッションでも同じ。確認が取れないなら、その操作を残して他を完了し、報告で `needs input:` として明示する
- 根拠: 2026-09-02 の保守セッションでユーザーが「定期ルーチン化以外は進めて」と明示的に切り分けた（cloud routine 作成は恒久承認の範囲外）

## Core Principles
- 後回しにする `TODO` には Issue を切る。
