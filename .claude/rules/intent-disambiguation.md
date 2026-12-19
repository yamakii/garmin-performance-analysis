# Intent Disambiguation Rules

## Understand user intent before acting

### Command Mappings
- "ランを分析" → MCP toolsで分析・解釈。スクリプト作成ではない
- 日本語の問題報告 → バグレポートとして扱う。コマンドとして実行しない

### Development Task Routing
コードを変える開発タスクは Issue を作成してから実装する（例外: `.claude/rules/` `.claude/skills/` `docs/` `CLAUDE.md` だけの skip レベル変更は Issue 不要、PR 本文が記録。Worktree + PR は必須）:
- **Issue 番号あり**: → 探索フェーズで `gh api repos/yamakii/garmin-performance-analysis/issues/N` → 設計をベースにプラン作成
- **Issue 番号なし**: → `Issue: TBD` でプラン作成 → プラン確定後に Issue 作成（plan mode で承認を取るのは `dev-flow.md` §1 の条件に当たるときだけ。それ以外は短い計画を示して進む）
- **分解が必要** (複数の独立した作業単位): → プラン内で `/decompose` を推奨

プランの重さ・確定後の実装フローは `dev-flow.md` §1 が正本。プラン確定時に Issue へ `design-approved` を付与する。

詳細は `.claude/rules/dev/dev-reference.md` を参照。

### User Preference Adoption
- ユーザーが特定のアプローチを指示したら、代替案を提示せず即座に採用する
- 例: "ingest時にフィルタ" → query-sideフィルタを提案しない
- 例: "Garminネイティブゾーン使用" → LTHR計算を提案しない

### Athlete's Own Read
- 走者が自分の見立てを添えて聞いてきたときの受け止め方は `analysis/analysis-standards.md` §3「走者が自分の見立てを添えて聞いたとき」（コーチ系スキルにも同梱される）

### Plan Approval Routing
- プランに優先度マトリクスあり → 承認後に自動で `/decompose`（再確認不要）
- プランに「推奨順」「1st/2nd/...」等の序列あり → その順序を採用
- プランに序列なし → 1つだけ確認: 「全件 Issue 化するか、特定の項目のみか」
- **承認済みプランの内容について「どれからやるか」等の再質問は禁止**

### When Ambiguous
- 1つだけ明確化質問をする（複数の質問で遅延させない）
