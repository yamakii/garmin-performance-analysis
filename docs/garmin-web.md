# garmin-web

Web app for browsing Garmin running analysis results stored in DuckDB.

- **Backend**: FastAPI (`packages/garmin-web/src/garmin_web/`)
- **Frontend**: Vite + React + TypeScript (`packages/garmin-web/frontend/`)

## Running the app

### Production-style (single process)

Build the frontend once, then start the server. FastAPI serves the built
SPA from `frontend/dist` with an `index.html` fallback for client-side
routes (deep links like `/activities/123` work).

```bash
# 1. Build the frontend
npm --prefix packages/garmin-web/frontend run build

# 2. Start the server (default: http://127.0.0.1:8765)
uv run garmin-web
uv run garmin-web --host 0.0.0.0 --port 8888   # custom bind
```

> ⚠️ **Security:** The web app has **no authentication** and displays personal
> health data. The default `127.0.0.1` bind keeps it local-only. Binding to a
> non-loopback address (e.g. `--host 0.0.0.0`) exposes that data to everyone on
> the network. Only do so on a trusted LAN; the CLI logs a warning when the host
> is not `127.0.0.1`/`localhost`.

If `frontend/dist` does not exist, the server logs a warning and serves
the API only.

### From a phone outside home

Do not bind the local server to a public address. A separate instance,
`garmin-web-remote` (loopback port 8767), serves the same app behind Cloudflare
Tunnel + Access with the Access JWT verified at the origin; the local server above
is unchanged. Setup and operation: [remote-web.md](remote-web.md).

### Development (two processes)

Run uvicorn with auto-reload and the Vite dev server side by side.
Vite proxies `/api` to port 8765 (see `frontend/vite.config.ts`).

```bash
# Terminal 1: backend (port 8765)
uv run --directory packages/garmin-web uvicorn garmin_web.app:create_app --factory --reload --port 8765

# Terminal 2: frontend dev server (port 5173)
npm --prefix packages/garmin-web/frontend run dev
```

Open http://localhost:5173 during development.

## Design system

The look is "read it from the figure" (Epic #1894), in `frontend/src/next/`. It
replaced Morning Brief at the everyday addresses (#1931). The old look is served
under `/old` by a router of its own (`frontend/src/OldApp.tsx`) until it is
removed; each page of the one links to the same page of the other. `/next/…`,
where the pages were tried out, sends on to the everyday address.

- One face (Zen Kaku Gothic New). Every colour, type size and class lives in
  `frontend/src/next/next.css`, scoped under `.nx`; `next.css.test.ts` fails on a colour or an inline style anywhere else.
- `week/WeekTable.tsx` draws days of the plan with what was run (home, plan and
  weekly review share it); `week/sessions.ts` puts a day into words.
- `parts.tsx` holds the text parts (heading, large numbers, sections, loading
  and failure), `figure/` the SVG figures. `Figure` measures its column and lets
  a press, a slide or the arrow keys read one position; the values change in
  place instead of in a tooltip. Positions laid out in rows, like a month's
  days, pass `rows`.
- A page arrives from the top (`arrival.ts`, #1949): until nothing waits any more,
  nothing below the first 「読み込んでいます」 is shown, so what is on screen does
  not move. A failed part is not waited for, and after 2 seconds without anything
  new the rest is shown anyway. What waits later (a fold, another month) hides nothing.
- Red means out of range on the bad side: a morning reading outside the
  athlete's own range, this morning or for three days in a row
  (`condition/reading.ts`), any morning of the week a coach's note is on whose
  HRV was under that day's band (`notes/mornings.ts`), a load above its 1.3 limit, a run whose average
  heart rate went over the cap it was given, and a long run that faded by more
  than 5% (`performance/series.ts`).
- Sentences are made from the numbers and name no cause.

| Route | What the page shows |
|-------|---------------------|
| `/` | the week in one figure (distance, load and the mornings), today, the last run, the week and the race (#1897) |
| `/condition` | eight weeks of the body on one day axis, then weight and energy (#1895) |
| `/activities/:id` | one run: the answer in large numbers, the flow and the lap table, against the usual range, the coach's words, plan and course (#1898) |
| `/performance` | five rows on one month axis (whole months, or years over the whole record), form per sensor, the rest under さらに詳しく (#1899) |
| `/goal` | the prediction against the target, the races, the rules agreed with the coach (#1900) |
| `/activities` | the runs of a period by month, with search by name and place (#1901) |
| `/plan` | days to the race, long runs planned and run on one week axis up to the race, this week's table, the month as bars (`?month=`) with a link to each week's review, every training block (#1902) |
| `/weekly-reviews[/:weekStart]` | distance and heart rate of the seven days over the week table with the coach's comments; an earlier version shows its own plan beside the runs (#1903) |
| `/weekly-notes[/:weekStart]` | a note of blocks opens with the coach's headline and keeps the coach's order; a note of text opens with the week's distance and the mornings of low HRV; the mornings stand under what was run each day (#1929) |

### The old look (`/old`)

`/old` follows the **Morning Brief** design system (Epic #1115; spec in
`docs/design/morning-brief-handoff.md`, mocks in the Claude Design project it
links). Two faces (BIZ UDPGothic for prose, IBM Plex Mono for every number,
date and label), a paper ground with near-black ink, one accent (teal) for
today / links / the primary action, and status colors that tint only 注意 / 悪.
Blocks are hairline rules and whitespace, never cards with shadows; the tokens
live in `frontend/src/index.css` (`@theme`) and `components/chartTheme.ts`, and
`components/Card.test.ts` fails the build if a retired decoration class
(`rounded-xl`, `shadow-*`, `bg-gradient`, raw `slate-*` hues, the old display /
numeric faces) reappears.

**No emoji anywhere on the site** (#1186 / #1187 / #1188, enforced by #1428).
Verdicts are words (良好 / 注意 / 要改善, 計画どおり / ずれ) or the `✓` / `!`
glyphs; the stored `rating` key (a verdict mark) is turned into its word by
`frontend/src/utils/verdictRating.ts`, the only source file allowed to spell
one. What counts as emoji is defined once per language and pinned together by
`tests/test_pictograph_parity.py`: `garmin_mcp.validation.pictographs` on the
server, `frontend/src/utils/emoji.ts` in the browser. Three layers keep it out:

- **Write gate** — every store the site renders prose from refuses a payload
  with emoji (weekly reviews and prescriptions except `rating`, the athlete
  profile, training blocks, symptoms, trend narration, and section analyses at
  both the gated insert (`insert_section_analysis_dict` / `merge_section_analyses`) and the
  writer).
- **Display strip** — prose saved before the gate (`weekly_reviews`,
  `athlete_profile`) is served with its emoji removed by the web queries; the
  stored history is not rewritten.
- **Frontend guards** — `src/test/noPictographsInSource.test.ts` fails on any
  emoji in a non-test source file (comments included), and component tests
  assert rendered output with `expectNoPictographs` from `src/test/utils.tsx`.

## Pages

The SPA follows one information-architecture rule: **one page answers one
question** (Epic #890). The six nav entries are the six questions; detail and
fallback routes hang off a list page and stay out of the nav. Page components
live in `packages/garmin-web/frontend/src/next/`; the tables below describe the
pages of the old look (`frontend/src/pages/`), which carry the same questions.

| Route | Nav label | Question | Main content |
|-------|-----------|----------|--------------|
| `/` | ホーム | 今日どう動く? | Verdict line (今日の処方だけ; 回復が低く計画が今朝より前なら「走る前に見直し。」) + 処方のコメント・段取り・体の状態 → 明日のメニュー → vitals row (HRV / RHR / 睡眠・準備度 / ACWR, each deep-linking into `/condition`) → this week's 7-day strip + coach note → progress (featured race countdown, last run — 前回ランの処方判定・注意フラグとコーチ所見 1 文) |
| `/activities` | ラン | 走った記録は? | Month-grouped run list: each run named by its kind in the plan's words and colours, or by its race, with where it was. Filters by kind (ロング / ポイント練 / レース), date range (直近3ヶ月 first; 4週 / 1年 / 全期間; 3ヶ月 and 1年 count whole calendar months, 4週 is one block) and a text search |
| `/condition` | 体調 | 今の体の状態は? | Verdict line (回復状態 + 基準外の項目) → vitals row (HRV / RHR / 睡眠・準備度・Body Battery / ACWR) → RHR/HRV recovery (a dot per night, the 7-day mean and the personal band) → training load (weekly distance above ACWR, two panels) → body composition (weight / fat / lean in kg on one shared span) → this week's cautions (form anomalies) and energy balance, one line each when there is nothing to report |
| `/performance` | 走力 | 速くなっているか? | Verdict line (速くなっている / 停滞 / 落ちている) with what VDOT and the pace at 140 bpm did in four weeks as its lead and a link to the coach's note on the latest week (`/weekly-notes`), then a vitals row (実走からのVDOT / 心拍140のペース / 低い強度の割合 / 後半の落ち), a page-level period segment (半年 / 1年 / 全期間) that moves every chart, and six stacked sections: 走力 (real-run VDOT steps vs Garmin VO2max), 同じ心拍でのペース (easy runs at 140 bpm with monthly medians), 走行量, 強度の配分 (hours up to Z2 vs Z3+), 後半の落ち (runs of 10 km or more) and フォーム (wrist and pod drawn apart). Lactate threshold, critical speed, heat effect, monthly volume, the five zones and contact-time fade are folded under their section |
| `/goal` | 目標 | 目標に届く? | Verdict line (目標タイム vs 予測 + あと N 日) → A / B race columns (countdown, target, prediction folded into the race it was computed against) → 予測の推移チャート (objective VDOT curve × `predict_race_time`, 目標線 + レース日 + 必要な傾き while behind the target) → current phase (first sentence of the focus, link to `/plan`, rules, 4 件目以降は Disclosure) → other registered races as ruled rows → the latest season's retrospective, older ones folded |
| `/plan` | 計画 | この1ヶ月どう積むか? | Training-block bands over a month grid (rows = weeks, columns ordered from `week_start_day`, so the Sunday long run is last), each day showing its prescription vs the actual run, a per-week adherence chip linking to that week's review, and the month total |

Detail and fallback routes (no nav entry):

| Route | Reached from | Content |
|-------|--------------|---------|
| `/activities/:id` | activity list, recent runs | One run, read in the order a runner asks (no stars, no points): header (when and where, purpose + distance as the name, 処方の判定と注意フラグ, KPI row, one sentence against the last run of the same kind and a like distance from `/similar-run`) → コーチの総評 (`run_note`: story and 持ち越す 1 点 open, the points and the question folded) → ランの流れ (one chart on a real distance or elapsed-time axis: a panel per metric with the `report.flow` steps over the `/time-series` readings, the elevation below; the scenes of `report.moments`, numbered on the chart only on a multi-step session; then every split in a four-column table, or the 区間 table with its laps folded) → 計画との照合 (`report.plan.checks`: a table only for what was off) → いつもと比べて (`report.signals`: a track only for what left the athlete's own range + HR zones) and コースと条件 (conditions, GPS track) → 次のセッション (`report.next_session`, only when the plan names it) → phases and `以前の分析（旧形式）` behind disclosures。フォーム異常のあるスプリット行を強調（`/split-anomalies`）、過去分析の版切り替えあり |
| `/weekly-reviews` | plan grid | Weekly review list, latest version per week |
| `/weekly-reviews/:weekStart` | plan grid, review list, home plan card | One week as a page: the coach's overall comment, seven days of plan / run / comment, the hand-over note, and folded material; earlier versions at the end |
| `/weekly-notes[/:weekStart]` | performance | The coach's note on one finished week (the latest without a week): 朝の回復 (overnight HRV on its band, resting HR) and 週の距離 (with the eight weeks before it) drawn from the records, then the saved text; previous / next / any week that has a note, and its earlier versions. A note saved as blocks (#1889) shows the coach's headline and blocks in the coach's order instead (朝の回復 / two runs compared / the athlete's words / 週の距離 / the next session / text), with every figure looked up from the records |
| `*` | mistyped or stale URLs | 404 page rendered inside the layout, so the nav stays one click away |

Cross-cutting behaviour worth knowing before editing a page:

- **`/trends` is retired.** The 16-card mega-page was split into `/condition`
  and `/performance` (#892); `/trends` now redirects to `/condition` and carries
  the hash and query string across, so old bookmarks and the home tiles'
  `#training-load` / `#recovery` / `#form-anomaly` deep links still land on
  their card.
- **Filters live in the URL.** `/activities` keeps its range preset, kind and
  search text in `?range=` / `?kind=` / `?q=`, so a filtered view survives reload, back
  navigation and bookmarking (#893). Garmin writes one place as 「戸田市」 or
  "Toda City", so the text search looks for a place in both spellings; the
  cities and wards it knows are in `utils/placeNames.ts` (#1922).
- **Failures are per card, not per page.** Each card owns its query behind a
  `QueryBoundary`, which shows a skeleton while pending and a retryable in-card
  alert on error, so one broken endpoint no longer blanks a whole page.
- **No duplicated answers.** A number is owned by exactly one page: the home
  tiles link to the `/condition` card instead of restating it, and the race
  prediction sits in the `/goal` A / B race column rather than in a second card
  below it (#894, #895).
- **The review list is a detail route.** `/plan` replaced 週次レビュー in the nav
  (#983): the list was only an index over weeks, which the month grid now is, so
  the sixth question became 「この1ヶ月どう積むか?」. Both review routes stay
  reachable — the grid links each week row to `/weekly-reviews/:weekStart`, and
  the list links back to `/plan`.

## API

All endpoints are read-only `GET` under `/api`.

The table below is generated from the FastAPI routers; each description is the
first line of the route handler's docstring. Regenerate after route changes:
`uv run --directory packages/garmin-web python -m garmin_web.scripts.generate_api_doc`
(append `--check` to verify drift). Path parameters appear as `{name}`; query
parameters are documented in each handler's docstring.

<!-- BEGIN GENERATED: web-api-table -->
| Endpoint | Description |
|----------|-------------|
| `/api/activities` | Return activities sorted by date descending. |
| `/api/activities/{activity_id}` | Return aggregated detail for one activity, or 404 if unknown. |
| `/api/activities/{activity_id}/report` | Return the deterministic run report for one activity, or 404 if unknown. |
| `/api/activities/{activity_id}/sections` | Return section analyses keyed by section_type. |
| `/api/activities/{activity_id}/sections/versions` | Return saved analysis runs for an activity (newest first). |
| `/api/activities/{activity_id}/similar-run` | Return the latest earlier run of the same kind and a like distance. |
| `/api/activities/{activity_id}/split-anomalies` | Return per-split form-anomaly counts for an activity (empty when no raw details). |
| `/api/activities/{activity_id}/time-series` | Return downsampled time series for the requested metrics. |
| `/api/activities/{activity_id}/track` | Return the GPS track for an activity. |
| `/api/body-composition-trend` | Body-composition trend over the trailing ``weeks`` weeks (#501). |
| `/api/daily-wellness` | Resting HR, HRV, sleep and readiness of every day of the last ``weeks``. |
| `/api/durability-trend` | Return the long-run decoupling trend over a date window. |
| `/api/energy-balance` | Logged energy balance (intake - expenditure) over a window (#1439). |
| `/api/form-anomaly-flags` | "今週の注意点": form-anomaly flags across the trailing ``weeks`` runs (#636). |
| `/api/goal` | Return the athlete goal payload (profile + goals + retrospectives). |
| `/api/plan/blocks` | Return the mesocycle block ledger in display order. |
| `/api/plan/month` | Return the monthly plan grid: weeks x days, prescriptions vs actuals. |
| `/api/race-prediction-history` | Return the dated race-time prediction series for the active goal race. |
| `/api/race-readiness` | Return current VDOT (+ its source), race-time predictions, goal progress. |
| `/api/recovery-status` | Morning go/no-go recovery status for ``date`` (#500). |
| `/api/recovery-trend` | RHR / HRV recovery trend over the trailing ``weeks`` weeks (#499). |
| `/api/training-load` | Return the current ACWR snapshot plus the weekly load/ACWR trend. |
| `/api/training-load/daily` | Return the ACWR each of the last ``days`` days was left with. |
| `/api/trends/critical-speed` | Quarterly threshold-anchored Critical Speed fit (CS pace + R^2). |
| `/api/trends/easy-pace` | Pace of every easy run, scaled to a heart rate of 140 bpm. |
| `/api/trends/form` | Form deviation trend, with the sensor behind each run. |
| `/api/trends/heat-adjusted` | Climate-neutral HR-at-pace trend with per-run heat_cost. |
| `/api/trends/intensity` | Seconds spent in each heart-rate zone per calendar month. |
| `/api/trends/mornings` | Resting HR and overnight HRV of each morning in a date range. |
| `/api/trends/narration` | Latest-version narration for the most recent period of a granularity. |
| `/api/trends/narration/notice` | Last week, when its weekly narration should exist by now and does not. |
| `/api/trends/narration/versions` | All saved narration versions for a single period, newest first. |
| `/api/trends/narration/weeks` | The weeks that have a saved narration, newest first. |
| `/api/trends/objective-fitness` | Objective (real-run derived) fitness curve vs Garmin VO2max + optimism gap. |
| `/api/trends/physiology` | VO2max and lactate threshold time series. |
| `/api/trends/volume` | Running volume aggregated per calendar week or calendar month. |
| `/api/weekly-reviews` | Return recent weekly reviews (newest first), one per week. |
| `/api/weekly-reviews/{week_start_date}` | Return a single weekly review by its week-start date. |
| `/api/weekly-reviews/{week_start_date}/versions` | Return all saved versions for a single week (newest first). |
| `/api/weight-economy-coupling` | Weight <-> easy-run economy (EF) coupling over the trailing ``weeks`` (#554). |
| `/api/weight-goal` | The target weight the athlete set in Garmin; null when there is none (#1908). |
| `/api/wellness-baseline-deviation` | Personal-baseline deviation for HRV / readiness / RHR on ``date`` (#555). |
<!-- END GENERATED: web-api-table -->

> Weekly reviews are versioned: re-running `/weekly-review` for the same week appends a new row instead of overwriting (Epic #311). The list view de-duplicates to the latest version per week; the detail page fetches `/versions` to switch between past versions.

> The per-day plan is **not** stored on the review: `review_data.verdict` is derived from `weekly_prescriptions` at read time (#1021) — the batch linked to that review version, else the week's canonical batch, else the stored payload for pre-split weeks (`verdict_source` = `prescriptions` / `stored`, plus `prescription_batch_id`). The review detail table therefore reads the rating and comment from the prescription row (`rating` / `rationale`) and only falls back to the stored verdict.

> Section analyses are versioned by **`run_id`** (#776): one analysis run shares a single `run_id` across every section it writes, so one run is one version. A current run has a single `run_note` section; the five legacy section types (`split` / `phase` / `summary` / `efficiency` / `environment`) survive as historical rows and render in the `以前の分析（旧形式）` disclosure. `/sections/versions` returns one entry per run (newest first); the detail page pins `/sections?run_id=N` to view an older run (each section's latest version at or before that run).

## Architecture

```
Browser (React SPA)
  └── /api/*  → FastAPI routers (api/)
                  └── queries/  → SQL query functions
                        └── garmin_mcp.database.connection.get_connection()
                              └── DuckDB (read-only)
  └── /*      → SPA fallback (frontend/dist/index.html)
```

- **Read-only DB access**: reuses `get_connection()` from
  `garmin-mcp-server` (workspace dependency). The DB path resolves from
  `GARMIN_DATA_DIR` unless `create_app(db_path=...)` is given.
- **Connection per request**: each request opens and closes its own
  connection via a context manager. No connection pooling or shared
  state, which keeps the app safe alongside the single-writer ingest
  process.
- **App factory**: `create_app(db_path=None, static_dir=None)`.
  `static_dir` overrides the default package-relative `frontend/dist`
  (used by tests).
- **Route precedence**: API routers are registered before the SPA
  catch-all, so `/api/*` is never shadowed; unknown `/api/*` paths
  return 404 JSON, not HTML.

## Tests

```bash
uv run --directory packages/garmin-web pytest -m unit -v
uv run --directory packages/garmin-web pytest -m integration -v
npm --prefix packages/garmin-web/frontend run test
```

CI runs both backend (pytest + ruff) and frontend (tsc + vitest + build)
jobs when `packages/garmin-web/**`, `packages/garmin-mcp-server/src/**`, `packages/garmin-mcp-server/tests/support/**` or a
workflow changes (`.github/workflows/ci.yml`).
