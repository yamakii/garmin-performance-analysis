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
- 流れ・計画の重さ・確かめ方・マージ条件は `dev-flow.md` だけに書く。他所（skills、Projects の指示、memory）には
  再掲せず参照だけにする。オーナーの決定もここへの PR で入れる（写しが #1782 の変更からずれた反省）
- 計画（plan mode で承認を取るもの）には検証手順（どう確かめるか）も含める
- 全変更で Worktree（またはブランチ）→ PR が必須。docs/rules だけの変更で省略できるのは Issue だけ（`dev-reference.md` §1）

## 訂正から学ぶ
- 訂正のたびにルールを書き足さない（ルールが積もって読まれなくなる）。コーチ出力の誤りは `coach-incident-protocol.md` に従う（評価ケースにするのは繰り返すと困るものだけ、上限 15 件）
- 開発の誤りは、月 1 回の fix 系 PR の振り返り（定期タスク。一覧と手順は `docs/maintenance-routines.md`）で掘り起こし、型として繰り返しているものだけをテストか hook かルールにする

## Bug Fix Autonomy
- バグ報告と CI 失敗は確認を待たずに根本原因を調べ、修正・検証まで進めてよい（外部副作用は下の Autonomy Boundaries に従う）

## Autonomy Boundaries
- 外部副作用は毎回確認する。PR マージの恒久承認（#886）はマージにしか及ばない。以下は別枠で、実行前にユーザーの確認を取る:
  - Garmin Connect への書き込み（`schedule_custom_workout` / `cleanup_generated_workouts(dry_run=False)` 等のカレンダー・ワークアウト変更）
  - cloud routine / scheduled agent / cron の作成・変更（`/schedule`, `/loop`, CronCreate）
  - GitHub リポジトリ設定の変更（branch protection, auto-merge の許可, Dependabot, Actions 設定, secrets）。PR ごとの auto-merge は `dev-flow.md` §4
  - DB の削除・全件再生成（`--delete-db`, テーブル drop, `rm` を伴う data/ の操作）
- ユーザーの直接依頼がその操作自体であれば（例:「今日のロングランを Garmin に登録して」）、その 1 操作だけは依頼をもって承認済みとみなす。付随して発生する他の書き込み・削除・設定変更は都度確認する
- 背景ジョブ・非対話セッションでも同じ。確認が取れないなら、その操作を残して他を完了し、報告で `needs input:` として明示する
- 根拠: 2026-09-02 の保守セッションでユーザーが「定期ルーチン化以外は進めて」と明示的に切り分けた（cloud routine 作成は恒久承認の範囲外）

## Core Principles
- 後回しにする `TODO` には Issue を切る。
