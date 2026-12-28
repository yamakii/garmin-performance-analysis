# Handoff: garmin-web "Morning Brief" redesign

> **Source of record**: Claude Design project「デザインシステム提案依頼」
> (https://claude.ai/design/p/6bb2bcf1-a731-4bb8-970b-919ad0e73861), folder
> `design_handoff_morning_brief/`. The HTML mocks (`design/*.dc.html`, viewable
> in a browser with the bundled `support.js`) live there and are **not** checked
> in; this file is the handoff README verbatim, kept as the design record for
> Epic #1115 (#1116 P0 … #1122 P3c).

## Overview

garmin-web (packages/garmin-web/frontend, Vite + React 19 + TypeScript + Tailwind v4 + ECharts) の全6ページを
「Morning Brief」デザインシステムへ移行する。
目的は **情報の優先順位が一目で分かること**: 各ページ冒頭に「判定 + 行動」の1文、
数字は等幅で罫線区切り、色は例外(注意/悪/今日)にだけ使う。既存の IA(1ページ1問い、
QueryBoundary によるカード単位の失敗、URL に持つフィルタ)は変更しない。

## About the Design Files

`design/*.dc.html` は **HTML で作ったデザインリファレンス**(静的モック、サンプルデータ入り)であり、
そのまま出荷するコードではない。既存の React コンポーネント構造・Tailwind v4 `@theme`・
`react-router`・`@tanstack/react-query`・ECharts をそのまま使い、**見た目だけを置き換える**こと。
ブラウザで直接開けば見た目を確認できる(Google Fonts を参照)。

- `design/Design System - Morning Brief.dc.html` — トークン・タイポ・コンポーネント仕様(最初に読む)
- `design/Home Redesign - Morning Brief.dc.html` — `/`
- `design/Activity Detail Redesign - Morning Brief.dc.html` — `/activities/:id`
- `design/Plan Redesign - Morning Brief.dc.html` — `/plan`
- `design/Condition Redesign - Morning Brief.dc.html` — `/condition`
- `design/Performance Redesign - Morning Brief.dc.html` — `/performance`
- `design/Goal Redesign - Morning Brief.dc.html` — `/goal`
- `design/Audit Report & Roadmap.dc.html` — 現状の問題点と根拠(なぜ変えるか)

## Fidelity

**High-fidelity.** 色・書体・サイズ・余白・罫線は最終値。ただしチャート領域は
「斜線プレースホルダー + 仕様ラベル」で表現しているので、ECharts のオプションはラベルの指示
(系列色・基準帯・点線)に従って既存 `chartTheme.ts` を更新して実装する。
サンプルデータの文言は既存 API の値で置き換える(文言テンプレートは各画面の節を参照)。

## Design Tokens

### Tailwind v4 `@theme` (src/index.css を置き換え)

```css
@import "tailwindcss";

@theme {
  --font-sans: "BIZ UDPGothic", "Hiragino Sans", "Noto Sans JP", system-ui, sans-serif;
  --font-mono: "IBM Plex Mono", ui-monospace, monospace;   /* 数値・日付・ラベル */
  /* --font-display / --font-numeric は削除。numeric → mono に一括置換 */

  --color-paper:      #f4f1ea;  /* body 背景 */
  --color-surface:    #fbfaf7;  /* 操作可能な面のみ(ほぼ使わない) */
  --color-hairline:   #dcd7cc;  /* 罫線 */
  --color-hairline-strong: #1c1b18; /* セクション冒頭の罫線 = ink */
  --color-ink:        #1c1b18;  /* 見出し・数値 */
  --color-ink-soft:   #3d3a34;  /* 本文 */
  --color-ink-muted:  #6b675e;  /* 補足・ラベル (5.0:1 on paper) */
  --color-ink-faint:  #9a9489;  /* 月外セルなど非活性 */
  --color-well:       #ebe7de;  /* バー背景・スケルトン */

  --color-accent:      #1f6f6b; /* 今日・リンク・主操作 */
  --color-accent-tint: #e6f0ef;
  --color-status-good: #2f7a45; /* テキストのみ、塗らない */
  --color-status-warn: #9a5b12;
  --color-warn-tint:   #fdf1e4;
  --color-warn-line:   #e7c9a4;
  --color-status-bad:  #a83a2e;
  --color-bad-tint:    #fbe7e3;
  --color-bad-line:    #e6b3ab;
  --color-star:        #b07a1d; /* ★評価 */

  /* metric colors (chartTheme.ts と同期) */
  --color-metric-hr:      #b8433f;
  --color-metric-pace:    #1f6f6b;
  --color-metric-cadence: #b07a1d;
  --color-metric-power:   #6a4fb3;
  --color-metric-form:    #6a4fb3;
  --color-metric-elevation:#6b675e;
  --color-metric-compare: #c9c3b6; /* 比較系列・基準線 */
  /* HR zones: 単色明度ランプ */
  --color-zone-1: #e8c9c7; --color-zone-2: #d49c98; --color-zone-3: #c2716c;
  --color-zone-4: #b8433f; --color-zone-5: #8a2e2a;

  --radius-sm: 2px;  --radius-md: 4px;   /* xl / 2xl / full / shadow は使わない */
}

@layer base {
  body { @apply bg-paper font-sans text-ink antialiased; }
  a { @apply text-accent; }
  a:hover { @apply underline; }
}
```

フォント: `npm i @fontsource/biz-udpgothic @fontsource/ibm-plex-mono` → `main.tsx` で
`@fontsource/biz-udpgothic/400.css`, `/700.css`, `@fontsource/ibm-plex-mono/400.css`, `/500.css`, `/600.css` を import。
`@fontsource/zen-kaku-gothic-new`, `@fontsource/barlow-condensed` は削除。

### Type scale (Tailwind class → 値)

| 用途 | class | 値 |
|---|---|---|
| Verdict Line (h1) | `text-[36px] md:text-[40px] leading-[1.15] font-bold tracking-[-0.01em]` | 36–40 / 1.15 / 700 |
| Verdict 後半 | `font-normal text-ink-soft` | 同サイズ、400、ink-soft |
| h1 (通常) | `text-[28px] leading-tight font-bold` | 28 / 1.2 / 700 |
| h2 セクション | `text-lg font-bold` | 18 / 1.4 / 700 |
| body | `text-[15px] leading-[1.7] text-ink-soft` | 15 / 1.7 |
| caption | `text-xs leading-normal text-ink-muted` | 12 / 1.5 |
| KPI xl | `font-mono text-[40px] leading-none font-medium` | 40 / 1 / 500 |
| KPI (vitals) | `font-mono text-[30px] leading-none font-medium` | 30 / 1 / 500 |
| KPI 単位 | `text-[13px] text-ink-muted ml-[3px]` | 13 |
| mono label | `font-mono text-xs text-ink-muted` | 12 |
| Status tag | `font-mono text-[11px] font-medium tracking-[0.04em] px-1.5 py-[3px] rounded-sm` | 11 |

### Spacing / shape

- スケール 4 / 8 / 12 / 16 / 24 / 32 / 48。セクション間 `gap-12`(48)、ブロック内 `gap-4`、行内 `gap-2`。
- 本文幅 `max-w-[880px]`(Plan のみ `max-w-[960px]`)、左右 `px-6`。
- 角丸: `rounded-sm`(2px)タグ/セル、`rounded-md`(4px)面。**shadow・rounded-xl・bg-gradient・SVG 等高線は全廃。**
- 区切り: `border-t border-ink`(セクション冒頭の強い罫)、`border-b border-hairline`(行区切り)。

## Shared Components (置き換え・新規)

| 既存 | 変更 |
|---|---|
| `components/Layout.tsx` | 2段ヘッダー。1段目: ブランド(`text-[15px] font-bold`)+ 右端に日付 `font-mono text-xs text-ink-muted` (`YYYY-MM-DD DDD`)。2段目: nav 6 リンク `gap-5 text-sm`、active は `font-bold text-ink border-b-2 border-ink -mb-px`、非 active は `text-ink-muted`。名前は幅 390 で 1 段に収まる長さにし、折り返しも横スクロールもしない（#1835）。ヘッダー全体 `border-b border-hairline`、sticky・shadow なし。`<main>` は `max-w-[880px] mx-auto px-6 pt-10 pb-24 flex flex-col gap-12`。skip link は維持。 |
| `components/Card.ts` `CARD_CLASS` | `"border-t border-hairline pt-4"` に変更(白カード廃止)。`Card.test.ts` の禁止文字列も更新し、`rounded-xl`, `shadow-sm`, `bg-gradient-to-br` を新たに禁止。 |
| `components/SectionHeading.tsx` | eyebrow(英語アイブロウ)を削除。`as="h2"` は `text-lg font-bold`。新 prop `note?: string` を右に `font-mono text-xs text-ink-muted` で。 |
| `components/StatusBadge.tsx` | 丸ピル廃止。`font-mono text-[11px] font-medium tracking-[0.04em] px-1.5 py-[3px] rounded-sm border`。tone: `good` → `border-hairline text-ink-soft`(無塗り)、`info` → 同じ、`warn` → `bg-warn-tint border-warn-line text-status-warn`、`bad` → `bg-bad-tint border-bad-line text-status-bad`。新 tone `today` → `bg-accent text-paper border-accent`。 |
| **新規** `components/VerdictLine.tsx` | `{ verdict: string; verdictTone?: "neutral"\|"warn"\|"bad"; rest: string; lead?: string; actions?: ReactNode }`。`<h1>` に `verdict`(700)+ `rest`(400, ink-soft)。tone warn/bad のときだけ verdict を status 色に。`lead` は `text-[15px] leading-[1.7] text-ink-soft max-w-[640px]`。 |
| **新規** `components/VitalsRow.tsx` | `{ items: { label; value; unit?; note; noteTone?: "muted"\|"warn"\|"bad"; to? }[] }`。`grid grid-cols-2 md:grid-cols-4 border-t border-ink border-b border-hairline`。各セル `py-4`、最初以外 `pl-4`、最後以外 `pr-4 border-r border-hairline`。label mono 12 muted / value mono 30 500 / note 12(warn は `text-status-warn font-bold`)。`to` があれば `<Link>` でセル全体をリンク。 |
| **新規** `components/SectionBlock.tsx` | `{ title; note?; children }` → `grid md:grid-cols-[160px_1fr] gap-x-8 gap-y-4 scroll-mt-[60px]`。左に `<h2 text-lg font-bold>` と note(mono 12 muted または body 13 muted)。 |
| **新規** `components/CoachNote.tsx` | `{ children; source?: { label; to } }` → `border-l-2 border-ink pl-4 py-0.5 text-[15px] leading-[1.7] text-ink-soft`。source は mono 12 accent リンク、`ml-2 whitespace-nowrap`。 |
| **新規** `components/ChartHeader.tsx` | チャート上の1行: `flex items-baseline gap-3 font-mono text-xs text-ink-muted`、先頭 `text-ink font-semibold`、右端 `ml-auto` にステータス文。 |
| `components/SectionNav.tsx` | 白カード → `sticky top-0 z-20 bg-paper border-b border-hairline flex gap-5 text-sm overflow-x-auto`。リンク `py-2.5 pb-3 text-ink-muted whitespace-nowrap`、現在位置(IntersectionObserver)は `text-ink font-bold border-b-2 border-ink -mb-px`。 |
| `components/EmptyState.tsx` | `text-sm text-ink-muted`、CLI コマンドは `font-mono bg-well px-1.5 rounded-sm text-ink`。 |
| `components/CardSkeleton.tsx` | 罫線 + `font-mono text-[28px] text-metric-compare tracking-[0.1em]` の「——」のみ。パルスアニメなし。 |
| `components/chartTheme.ts` | 下記「Charts」参照。 |
| `components/Disclosure.tsx` | トリガーを `font-mono text-[13px] text-accent` の「… ↓」テキストリンクに。展開時「↑」。 |

## Charts (`chartTheme.ts` / ECharts 共通)

- `INK_COLOR = "#1c1b18"`, `GRID_LINE_COLOR = "#dcd7cc"`, `AXIS_LABEL_COLOR = "#6b675e"`, `CHART_FONT_SIZE = 11`, `textStyle.fontFamily = "IBM Plex Mono"`。
- `METRIC_COLORS`: heart_rate `#b8433f`, speed `#1f6f6b`, cadence `#b07a1d`, power / GCT / VO / VR `#6a4fb3`, elevation `#6b675e`, vo2max / weight / objective 主系列 `INK_COLOR`, 比較系列(Garmin VO2max 等)`#c9c3b6`, hrv `INK_COLOR`, ef `#1f6f6b`, acwr `#3d3a34`, heat_cost `#9a5b12`, fat_mass `#b07a1d`, lean_mass `#1f6f6b`。
- `ZONE_COLORS = ["#e8c9c7","#d49c98","#c2716c","#b8433f","#8a2e2a"]`。
- 基準帯(個人ベースライン・最適帯)は `markArea` `rgba(28,27,24,0.06)`。閾値線は `markLine` 点線: 注意 `#9a5b12`, 高リスク `#a83a2e`。ラベルは mono 11。
- `splitLine` は Y のみ表示(`xAxis.splitLine.show = false`)、`axisLine` なし、`legend` は不要なら省略(直接ラベル)。
- 測る日が飛び飛びの系列は、実際の日付の間隔で描く（`components/timeAxis.ts` の `dateAxis`）。目盛りは数週間なら月曜、それより長ければ月初。category 軸は、週や月のように等間隔のときだけ。
- まだ終わっていない週や月の棒は色を変え、凡例に「途中」と書く。積み上げの棒は色が内訳を表すので、薄くする。途中の数字を文で言うときは「ここまで…です」と書き、終わった週や月の「…でした」と分ける（#1876）。90 日を超えて走っていない期間は、走力の線を切る（#1874）。
- 単位の違う 2 つの値を左右 2 軸で重ねない。段を分ける（#1768）。
- 1 日ごとにぶれる値は、点（`READING_DOT_COLOR`）と平均の線に分ける。
- 棒の `borderRadius` は 0。ホームにチャートは置かない(`Sparkline.tsx` は削除)。

## Screens

### 1. Home `/` — `Home Redesign - Morning Brief.dc.html`

Layout: `flex flex-col gap-12`。
1. **今日やること**（#1837）— 見出しは処方だけ（`{purposeLabel} {量}。` + `心拍 {hr_high} 以下。`）。体の判定は並べない。
   lead = 処方の `rationale`、段取り（`structure`）があれば 1 段 1 行、その下に体の状態と理由を 1 行（色は状態の語だけ）+「体調 →」。
   判定が rest で走る予定がある日、または easy でポイント練・ロング・レースの日に、処方が今日になってから保存も変更もされていなければ、見出しは「走る前に見直し。」（warn）にして元のメニューを下に残す。
   続けて **明日**: 名前・段取り・コメント。ポイント練の量は `target_minutes`（主練習だけ）ではなく段取りの合計。
2. **VitalsRow** 4 セル: HRV 夜間(`latest_ms` ms、note `いつもは {lo}–{hi}` / 外れたら warn `いつもの {lo}–{hi} より低い`（高い）)、安静時心拍(`median_7d`)、睡眠 / 準備度(`74 / 68` を `/` mono 13 muted 区切り、note 睡眠時間)、負荷 ACWR(note `{status label} · 直近7日 {acute_load_7d}km`)。各セルは `/condition#recovery` 等へリンク。**Hero のチップと SnapshotTiles は削除**(重複排除)。
3. **今週** — 見出し `今週` + mono note `MM/DD – MM/DD · {phase} {n}/{total}週 · 走った {km}km`（計画 km は時間で処方した日が 0km になるので出さない）、右に「月間計画 →」。
   **WeekStrip**: Plan と同じ部品で描く。`md` 未満は **WeekList**（見出しなし、1 日 1 行）、`md` 以上は曜日の行と **DayCell** 7 つ。横スクロールなし。隣の月の日も薄くしない。
   休養と代替に注意色は使わない（どちらも問題ではないため）。
   下に **CoachNote**(`recommendations[0]`、source = `/weekly-reviews/:weekStart`)。
4. **進捗** 2 列 `grid md:grid-cols-2 gap-8 border-t border-hairline pt-6`。左: レース(`pickFeaturedRace` 維持)—mono 12 `{race_name} · {priority}`、数字 mono 44 + 「日」15 bold、mono 13 `予測 … · 目標 … · {gap}`。右(`border-l border-hairline pl-8`): 前回のラン 1 本のみ — mono 12 `前回 · MM/DD DDD · {種類か大会名}`、距離 mono 44 + km、`{pace}/km · {hr}bpm`、`評価 {stars} — {summary lead}` + 「すべてのラン →」。**RecentRuns の 5 行リストは廃止。**

### 2. Activity Detail `/activities/:id` — #1766 で作り直し（元のモックから変更）

`gap-8 md:gap-10`。SectionBlock は `stacked`（見出しと右の補足が 1 行、中身は全幅）。点数と★は出さない。SectionNav は置かない。
1. ヘッダ: 「← 一覧へ」と右端に VersionSelect / 13px muted `YYYY年M月D日（曜） HH:MM · {場所}` / `<h1 text-[26px] md:text-[32px]>` = `{目的} {距離}km`（レースと目的不明のランは元の名前）/ VerdictLine（計画どおりか、注意点。処方も注意も無いランでは出さない）/ **KPI** 距離・時間・平均ペース・平均心拍（mono 30、心拍に `上限 {bpm} · 超過 {m:ss}`）/ 距離の近い前回のランとの比較を 1 文（`/similar-run`。心拍 ±2bpm、ペース 3 秒未満は「ほぼ同じ」、気温は 3℃ 以上の差だけ）。
2. コーチの総評: 本文と「持ち越す 1 点」だけを開き、良かった点・伸ばせる点・確認したいことは、件数を書いた Disclosure に入れる。総評が無いランは、見出しなしの 1 行だけ。
3. ランの流れ: 図は 1 枚。横軸は距離（レップのある日は経過時間）。指標ごとに段を分け、太線が 1km（区間）ごとの値、細線（opacity .35）が実測、いちばん下に高低。段の名前と `点線は上限 {bpm}` は段の上の専用の行に置く（図の中に文字を重ねない）。上限は ink の点線。既定はペースと心拍で、ほかの指標はトグルで段を足す。スマホのトグルはペース・心拍・「その他の指標」。場面の帯と番号は、区間が 2 つ以上あるランだけ。場面の一覧は、参考（neutral）の札を出さない。文も札も 1 つも無いときは一覧にせず、番号のあるランだけ凡例 1 行にする。ペースの段の目盛りは、2:00/km より速い実測と 15:00/km より遅い実測（GPS の飛びと立ち止まり）を除いて決める。
   その下に **1kmごとの記録**: km / ペース / 心拍 / 上り の 4 列で全行（数字だけ。ペースの形は上の図が描く）。横スクロールなし、9 行以上は `md` で 2 列に割る。フォーム異常の行は `bg-warn-tint` と凡例 1 行。区間が 2 つ以上なら区間の表を出し、ラップは Disclosure。
4. 計画との照合: 計画どおりの項目は実績と目標の短い一覧、ずれた項目だけを 項目 / 目標 / 実績 / 状態 の表にする。見出しの右に `N項目すべて計画どおり`。判定に使えた割合は 95% を切ったときだけ。処方の無いランは `継続`（`最後まで大きな崩れなし` / `{km} km から崩れ`）を出し、「達成」とは書かない。
5. `lg` で 2 列。左: いつもと比べて（範囲を外れた項目だけ図にし、残りは名前。図と数値は Disclosure。1 つも比べられないときは名前を並べず 1 文）。右: コースと条件（条件 1 行、Leaflet 高 280、タイル grayscale、トラック ink 2px）。
6. 次のセッション（計画に名前があるときだけ）、フェーズ別の平均と旧形式の分析の Disclosure。

**レースの日**（登録したレースと日付が同じで、距離の差が 5% 以内。#1840）は、題名を大会名、判定の行をゴールタイムと目標との差にする。数字は距離・平均ペース・平均心拍の 3 つ。続けて「ペースの運び」（10km ごと、15km 未満は 5km ごと、8km 未満は出さない）と「同じ距離のこれまで」（距離の差 2% 以内、最大 3 件）。計画との照合といつもと比べては 1 つの Disclosure に入れる。

### 3. Plan `/plan` — #1761 で作り直し（元のモックから変更）

幅はほかの画面と同じ列（左端をそろえる）。`gap-6`。
1. 月ナビ: 「← 8月」「10月 →」の副ボタンと `<h1>` `YYYY年M月`、「週次レビュー一覧 →」。
2. 月の要約 1 文: `{phase}期 {n}/{total} 週。`（今月だけ）+ `今月はここまで {km}km 走りました。次のロングは M/D の {目標}。`
3. 数字 4 つ: 走った距離 / 予定したラン `{走った}/{結果が決まった}本` / やらなかった / 次のロング（今月だけ。今月に残っていなければ翌月から取る）。計画 km は出さない（時間で処方した日が 0km になり、実績と比べられない）。ランの本数に休養・筋トレ・クロスを数えない。記録があれば、ステータスの更新前でも走ったとみなす。
4. コーチの一言: 引用元の週を含む月にだけ出す。
5. `md` 以上は **MonthGrid**（`grid-cols-[88px_repeat(7,minmax(0,1fr))]`）。期は帯ではなく、始まる週の上の見出し行（`bg-well`）。週の列は、週ラベル（レビューへのリンク）・走った km・`ラン n/m本`。
   **DayCell**: 走った日は、名前・距離（mono 17 600、セルで一番大きい）・ペースと心拍。セル全体がアクティビティ詳細へのリンク。休養は muted の 1 語だけ。代替は「予定: {元のセッション}」を添える。やらなかったものは取り消し線と「やらなかった」。これからのロングは accent の細枠、過ぎても記録が無いものは「記録なし」。1 日に 2 本走った日は、目標距離に近いほうを処方と組にし、セルの色は主な 1 本で決める。ロング階段の目標は、処方がまだ無い週にだけ出す。今日は accent の太枠と「n 今日」。
6. `md` 未満は **WeekList**（今週を 1 日 1 行。休養の理由はここに出す）の下に **MiniMonth**（距離だけの小さな月表、横スクロールなし）。数字 4 つは一番下。

### 3b. Week `/weekly-reviews/:weekStart` — #1839 で作り直し

1. 一覧・前の週・次の週へのリンクと `<h1>` `M/D〜M/D の週`。
2. 総評。書いた日を「コーチの見立て（M/D 時点）」と添える（走る前に書くので、終わった週では結果への講評に読める）。
3. 7 日間: 1 日 1 行で、予定・実績・計画のねらい。`md` 以上は 3 列、未満は縦に積む。長いコメントは 3 行で畳む。「注意」「要改善」は先の予定にだけ付け、「良好」は出さない。
4. 申し送り（最初の 1 件だけ開く）、「レビューの材料」の Disclosure、版の切り替え。

### 4. Condition `/condition` — #1768 で作り直し（元のモックから変更）

1. VerdictLine: 回復の状態 + 基準外の項目、lead は `reasons[0]`。フォームの注意点の件数は書かない（調べるのに時間がかかり、後から見出しが伸びる。#1835）。
2. VitalsRow 4（HRV / RHR / 睡眠・準備度・Body Battery / ACWR）。id `today`。準備度が基準外の朝は、そのセルに基準を出す（下のグラフには無いため）。
3. `id="recovery"` 回復の推移: 1 文（今朝の状態と、期間中に基準の外だった日数）→ 凡例 → 安静時心拍と HRV の 2 枚（高 160）。1 日の値は点、7 日平均は ink の線（7 日のうち 4 回以上測れた日だけ）、基準は帯。悪い側に外れた点だけ注意色。「個人基準との差」はここにまとめた。
4. `id="training-load"` 訓練の負荷: 1 文 → 週の距離の棒と ACWR の線を上下の段に分ける（2 軸で重ねない）。途中の週の棒だけ accent。ACWR は 0.8〜1.3 の帯と 1.5 の点線。「1.5から高リスク」は線の上ではなく、段の見出しに添える（#1876）。
5. 体組成: 1 文 → 体重は全幅、体脂肪と除脂肪は `md` 以上で横並び。実際の kg で、縦の幅（kg）は 3 枚とも同じ。
6. `id="form-anomaly"` 今週の注意点と `id="energy-balance"` エネルギー収支は最後。伝えることが無い日は見出しと 1 文を 1 行で出し、あるときだけ節に広げる。

### 5. Performance `/performance` — `Performance Redesign`

1. VerdictLine: `速くなっている。` / `停滞。` / `落ちている。` + rest に動いた指標（実走の VDOT と、同じ心拍でのペース）。lead は 4 週で VDOT と心拍140のペースがどう動いたか（#1842）。週次 narration は「M/D〜M/D のコーチ解説 →」のリンクで `/weekly-notes/:weekStart` へ（#1888）。
2. VitalsRow 4: 実走からのVDOT / 心拍140のペース / 低い強度の割合 / 後半の落ち（5% 超は warn）。
3. 期間セグメント（半年 / 1年 / 全期間、既定 1年）。下の全グラフの期間が一緒に切り替わる。
4. SectionNav（6 項目）と、`SectionBlock stacked` の 6 節（2026-12-19 に 9 節から組み直し）: 走力 / 同じ心拍でのペース / 走行量 / 強度の配分 / 後半の落ち / フォーム。各節は「グラフが言っていることの 1 文 → 凡例 → グラフ → 読み方の注」の順で、補助の指標は節の下に畳む。
5. 横軸は実際の日付。1 本ずつのランは点で描き、線で結ばない。測り方の違うセンサー（手首とランニングポッド）は 1 本の系列にしない。

### 6. Goal `/goal` — `Goal Redesign`

1. VerdictLine: `目標 {target} に対して予測 {pred}。` + `あと {days} 日、{順調|前倒し|遅れ}。差 {gap} は{要因}で埋める。` lead に VDOT 推移と到達見込み。
2. **A/B 2 列** `grid md:grid-cols-2 border-t border-ink border-b border-hairline`(左 `pr-8 border-r`、右 `pl-8`): 1 行目 mono 12 `[A] {race} · YYYY-MM-DD DDD · {type} {km}`(A タグ `bg-ink text-paper`、B タグ `border border-ink`)、日数 mono 64 500 + 「日」18 bold、dl 3 列 mono(目標 / 予測(VDOT x) / 差、差が負なら status-warn)、notes 13。
3. 予測の推移(新規チャート 180): 目標との差の 1 文 → 凡例 → グラフ。予測フルタイム ink、目標 点線、レース日縦線。必要な傾きの hairline は、予測が目標より遅いときだけ引いて凡例に名前を書く。速いときに引くと、これから遅くなる予測に見える（#1874）。データは `race-readiness` の履歴が無ければ省略可。
4. 現フェーズ: 計画の期と何週目か、`current_focus` の最初の 1 文を `text-xl font-bold`、残りは「ねらいの続き」の Disclosure、`/plan` へのリンク（#1842）。`parseFocusNotes` の節を `grid-cols-[160px_1fr]` の罫線行に(4 件目以降は「ルール(n件) 展開 ↓」)。
5. その他のレース: `grid-cols-[120px_1fr_100px_90px_70px]` 罫線行(日付 mono / 名前 bold / 種別 / 目標 / `{priority} · {status}` mono 11)。RaceCard は廃止。
6. 昨季の振り返り: `grid-cols-[120px_1fr]` 行、左に季節ラベル + 期間 mono 12、右 narrative 14、`key_learnings` は `border-l-2 border-ink pl-3` で「学び:」太字。開くのは最新の 1 期だけで、それより前は「それより前の振り返り n件」の Disclosure（#1842）。

## Interactions & Behavior

- ナビ active: `border-b-2 border-ink font-bold`。hover: `text-ink`(下線なし)。リンク hover は `underline`。
- VitalsRow / 進捗セル全体がリンクのときは `hover:bg-surface`。
- SectionNav の現在位置は IntersectionObserver(`rootMargin: -60px 0px -70%`)で更新。`scroll-mt-[60px]`。
- Disclosure トリガーは常にテキストリンク(「… ↓ / ↑」)。
- `stagger-in` アニメーションは削除(`index.css` から `@keyframes stagger-rise` を除去)。`prefers-reduced-motion` 配慮不要になる。
- Loading: `CardSkeleton`(罫線 + 「——」)。Error: `bg-bad-tint border border-bad-line text-status-bad rounded-md px-4 py-3 text-sm` + 副ボタン「再試行」。
- 空状態: `EmptyState`(text-sm muted + mono CLI コマンド)。
- レスポンシブ: `md` 未満で VitalsRow は 2 列、SectionBlock は 1 列(ラベルが上)、Goal の A/B は縦積み、WeekStrip は 1 日 1 行。
- スマホ（#1761 で対象に追加）: 横スクロールで読ませる表は、`md` 未満で縦の並びに組み替える。ナビゲーションやカレンダーなど、押して移動するものは高さ 44px 以上（文中のリンクは除く）。
- 色の意味（#1761）: 注意色（warn）は、体の状態や記録が注意を求めているときだけ。休養日・内容の変更・やらなかった練習には使わない。練習の種別は、ロング = `accent` / `accent-tint`、ポイント練 = `quality` #6a4fb3 / `quality-tint` #ece7f4、レース = `ink` の塗り、その他 = 塗りなし。

## State Management

既存の hooks(`useRecoveryStatus`, `useMonthPlan`, `useWeeklyReviews`, `useTrainingLoad`, `useRecoveryTrend`,
`useWellnessBaselineDeviation`, `useRaceReadiness`, `useGoal`, `useActivities`, `useTrendNarration` 等)を
そのまま使う。新しい API は不要。追加が必要なロジック:
- `utils/verdict.ts`(新規): `homeVerdict(status, todayPrescription)`, `conditionVerdict(...)`, `performanceVerdict(narration, kpis)`, `goalVerdict(readiness, race)` — 各ページの VerdictLine 文字列を組む純関数(テストしやすく)。
- `utils/format.ts`: `formatDateLabel(iso) → "MM/DD DDD"`(DDD = MON…)と `formatHeaderDate(date) → "YYYY-MM-DD DDD"` を追加し、日付表記をこの 2 種 + `YYYY年M月` に統一。
- `utils/baselineZ.ts`(新規): WellnessBaselineDeviation → z スコア(中央値 ± MAD)。

## Implementation Order (Phase 0 → 3)

1. **Phase 0 — トークン**: `index.css` 置換、fontsource 差替え、`chartTheme.ts` 更新、`CARD_CLASS` / `StatusBadge` / `SectionHeading` / `SectionNav` / `EmptyState` / `CardSkeleton` / `Disclosure` / `Layout` を上表どおりに変更。`ConditionCard.tsx` と `TrainingLoadBlock.tsx` の直書き `emerald-100` 等をトークンへ。`Card.test.ts` の禁止リストに `rounded-xl` `rounded-2xl` `shadow-sm` `bg-gradient` `rounded-full` を追加。この時点で全ページが新パレットで動くこと(見た目は暫定)。
2. **Phase 1 — 共通プリミティブ + Home**: `VerdictLine` `VitalsRow` `SectionBlock` `CoachNote` `ChartHeader` を追加。`Dashboard.tsx` を仕様 1 に組み替え(`TodayHero` `SnapshotTiles` `Sparkline` `RecentRuns` は削除、`ThisWeekPlan` → `WeekStrip`、`RaceProgress` → 進捗左列)。テストを新構造に更新。
3. **Phase 2 — Plan / ActivityDetail**: `MonthGrid` を grid 化、`DayCell` の状態表現、`BlockBands` を帯に。ActivityDetail のヘッダ・トグル・スプリット行ハイライト・フェーズ行。`HeroHeader` から等高線 SVG とグラデーションを除去(`CONTOUR_PATTERN` 定数は 3 ファイルとも削除)。
4. **Phase 3 — Condition / Performance / Goal**: 各 VerdictLine、Condition の 2 枚チャート化と z スコア棒、Performance の 1 列化 + 週/月セグメント、Goal の 2 列 hero と表化。

各 Phase の完了条件: `npm run build && npm run test` が通り、`grep -rn "rounded-xl\|shadow-sm\|bg-gradient\|font-display\|font-numeric" src/` が 0 件。

## Assets

- フォント: BIZ UDPGothic(400/700)、IBM Plex Mono(400/500/600)— いずれも @fontsource(SIL OFL)。
- アイコン・画像なし。★は文字(U+2605 / U+2606)。矢印は「→ ← ↓ ↑ ▾」の文字。
- 等高線 SVG(`CONTOUR_PATTERN`)は削除。
