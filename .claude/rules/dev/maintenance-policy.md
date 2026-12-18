---
paths:
  - "pyproject.toml"
  - "uv.lock"
  - "**/package.json"
  - ".pre-commit-config.yaml"
  - ".github/**"
  - "docker/**"
---

# Maintenance Policy（依存更新・セキュリティ）

依存更新とセキュリティの判断基準。自動で回る仕組みと実行手順は `/maintenance` skill、運用ランブックは `docs/maintenance.md`。

## 判断基準

- **security（advisory あり）**: 即時。fix 版があれば patch/minor/major を問わず当週中に適用。fix 版が無ければ影響評価を Issue に残す
- **Python の advisory の正本は Dependabot alerts**（`gh api "repos/yamakii/garmin-performance-analysis/dependabot/alerts?state=open"`）。`pip-audit` の既定サービス（PyPI advisory DB）は GHSA のみの advisory を拾わず、filelock の 13 件を 1 か月見逃した（#1502）。`security-audit.yml` は OSV でも照合するが、pip-audit が 0 件でも Dependabot の open alert があればそれを security として扱う
- **minor / patch**: 自動（Dependabot + auto-merge）。`ci-guard` が唯一のゲートなので、**CI が exercise しない挙動変更は人が拾う前提を置かない**（テストで守る）
- **major**: 人間判断。Dependabot の PR に changelog / migration の要点をコメントし、必要ならコード変更を伴う Issue に切り出す。「単に最新だから」で上げない
- **上限ピン（`<N`）**: 例外扱い。理由（移行未調査 / 既知の破壊的変更）を pyproject のコメント or Issue に残し、`/maintenance` の度に解除可否を再判定する。現行: `mcp>=2.1.1,<3`（低レベル `Server` のハンドラ登録が major で変わるため、次の major も同様に調査が要る、#953）
- **ランタイム major（Python / Node LTS）**: 体験・環境に影響するため必ず人間に確認してから変更する
- **据え置きメジャーと PR 枠（#1112）**: 判断待ちの major PR を開けたままにするのは原則 OK（赤い PR が「決めていない」ことの可視化になる）。ただし `open-pull-requests-limit` は *version update* の枠で、**埋まると新規 PR が作られず週次 minor/patch グループが無通知で消える**。据え置きが増えたら **ignore ではなく上限を上げる**（現行 npm = 10）。security update は上限の対象外
- **`ignore` は最後の手段**: ignore した版は **security update も止まる**。使ってよいのは「解除条件が日付・イベントで確定していて、その package 自体が脆弱性を持ち得ない」場合だけで、理由と解除条件を `dependabot.yml` のコメントに書く。現行: `@types/node >=25.0.0`（型のみ・ランタイム追従が正しく、`.nvmrc` の Node 26 LTS 化と同じ PR で解除）。eslint / typescript には入れない（eslint 9 は upstream EOL のため CVE は必ず届かせる）

## Sandbox freeze（#1050）

sandbox（`docker/**`、`docker/managed-settings.json`、sandbox に触れる hook）は**完成扱いで凍結**する。
2026-09-07 だけで sandbox の PR が 6 本（#1029〜#1036）出て bubblewrap を同日中に導入・撤去し、32 GB 化（#1011）で
SIGKILL は解消済み。故障の無い改良は churn にしかならない。変更してよいのは次の 3 つだけ:

1. **再現可能な故障**が Issue に記録されている（失敗したコマンドと出力、再現手順つき）。「念のため」「より安全に」は不可
2. **security advisory**（base image / 同梱ツールの脆弱性）
3. **Dependabot の base-image bump**（`docker-build` CI + `sandbox-smoke.sh` がゲート）

spike / 探索的な hardening は起こさない。提案したくなったら Issue に「観測した故障」を書いて止める。
`docker-build` job と `sandbox-smoke.sh` は残すので、凍結によって回帰検知が減ることはない。
