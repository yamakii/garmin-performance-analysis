---
name: verify
description: Run the app and look at a change working end to end — start the MCP server and call get_run_report over stdio, then start garmin-web and screenshot the run page with Playwright. Use when asked to verify / try / see a change in the running app (例:「動かして確認して」「Web で見て」「/verify」), or before shipping a change whose effect tests cannot show (web look, report payload shape). Pass/fail stays with check.sh / CI / acceptance tests.
argument-hint: "[activity_id]  (cloud: fixture 12345678901 / local: a real run)"
allowed-tools: Bash, Read, Write
---

# /verify — 動かして見る

check.sh・CI・受け入れテストが合否を持つ。このスキルは「実際に動かして、見える形で確かめる」部分だけを担う。結果（MCP の応答の要点とスクリーンショット）を PR 本文の `## Verification` に貼る。

起動方法の正本は `scripts/start-mcp-server.sh` と `docs/garmin-web.md`。ここでは検証用の呼び方だけを書く。

## 0. どの DB で見るか

| 環境 | DB | activity_id |
|------|----|-------------|
| クラウド（`CLAUDE_CODE_REMOTE=true`、実データなし） | 検証用 DB をフィクスチャから生成 | `12345678901`（フィクスチャ） |
| ローカル（実 DB あり） | 実 DB を**読むだけ**。書き込み系ツールは呼ばない | 確かめたい実際のラン |

クラウドでは一時ディレクトリに検証用 DB を作り、以降のコマンドすべてに `GARMIN_DATA_DIR` を渡す（実 DB の場所には触れない）:

```bash
export GARMIN_DATA_DIR=/tmp/verify-data
mkdir -p "$GARMIN_DATA_DIR/database"
uv run --directory packages/garmin-mcp-server python tests/generate_verification_db.py \
  --output "$GARMIN_DATA_DIR/database/garmin_performance.duckdb"
```

ローカルでは `GARMIN_DATA_DIR` を設定しない（既定の data ディレクトリ＝実 DB）。worktree で作業中なら、以下のコマンドの `$ROOT` はその worktree。

## 1. MCP: 本物の stdio 経路で get_run_report を呼ぶ

in-process import ではなく、`scripts/start-mcp-server.sh` を MCP クライアントから起動して呼ぶ（shim → worker → reader の全経路を通すため）。スクリプトは scratch に置く:

```python
# /tmp/verify/mcp_call.py  —  usage: <root> <activity_id>
import asyncio, json, os, sys
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

async def main():
    root, aid = sys.argv[1], int(sys.argv[2])
    params = StdioServerParameters(command="bash", args=[f"{root}/scripts/start-mcp-server.sh"],
                                   env=dict(os.environ), cwd=root)
    async with stdio_client(params) as (r, w):
        async with ClientSession(r, w) as s:
            await s.initialize()
            res = await s.call_tool("get_run_report", {"activity_id": aid})
            data = json.loads(res.content[0].text)
            print("is_error:", res.is_error)
            print("keys:", sorted(data) if isinstance(data, dict) else type(data))
            print("activity_id:", data.get("activity_id") if isinstance(data, dict) else None)

asyncio.run(main())
```

```bash
uv run --directory "$ROOT/packages/garmin-mcp-server" python /tmp/verify/mcp_call.py "$ROOT" 12345678901
```

確かめること: `is_error: False`、応答が null でなく `activity_id` が一致、変更に関係するキー（例: `flow` / `signals` / `plan`）が期待どおり。変更したツールが別なら `call_tool` の名前と引数を差し替える。

## 2. Web: 起動してランのページを撮る

```bash
npm --prefix "$ROOT/packages/garmin-web/frontend" ci --no-audit --no-fund   # 初回のみ
npm --prefix "$ROOT/packages/garmin-web/frontend" run build
uv run --directory "$ROOT/packages/garmin-web" garmin-web --port 8799 >/tmp/verify/web.log 2>&1 &
echo $! >/tmp/verify/web.pid
until curl -sf -o /dev/null http://127.0.0.1:8799/; do sleep 2; done
```

- ポートは 8799 を使う。ローカルの常駐 garmin-web（8765）とリモート用（8767）には触れない。
- ルートのコマンドは `uv run --directory packages/garmin-web` 経由（リポジトリ直下の venv には `garmin-web` が無い）。

Playwright（プリインストール済み。`playwright install` はしない）で撮る:

```js
// /tmp/verify/shot.js  —  usage: node shot.js <activity_id>
const { chromium } = require('playwright');
(async () => {
  const id = process.argv[2];
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  const errors = [], api = {};
  p.on('pageerror', e => errors.push(String(e)));
  p.on('response', r => { if (r.url().includes('/api/')) api[new URL(r.url()).pathname] = r.status(); });
  await p.goto(`http://127.0.0.1:8799/activities/${id}`, { waitUntil: 'networkidle' });
  await p.screenshot({ path: '/tmp/verify/activity.png' });
  console.log('h1:', await p.locator('h1').first().innerText());
  console.log('api:', JSON.stringify(api));
  console.log('pageerrors:', errors.length);
  await b.close();
})();
```

確かめること: `/api/...` がすべて 200、`pageerrors: 0`、スクリーンショットで変更した箇所が描画されている（Read でスクリーンショットを見る）。変更したのが別ページなら URL を差し替える（ページ一覧は `docs/garmin-web.md` の Pages）。

## 3. 後片付けと記録

```bash
kill "$(cat /tmp/verify/web.pid)"
```

自分が起動したプロセスだけを止める。PR の `## Verification` に、MCP の出力 3 行・API ステータス・pageerrors 数・スクリーンショット（Project files / PR 添付）を載せる。期待と違ったら、それは検証の失敗として報告する（スキル側で合否を緩めない）。
