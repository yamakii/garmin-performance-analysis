---
name: log-meal
description: Log meals to the athlete's own food log from a chat message — estimates kcal and PFC per food, shows the estimate, and saves only after the athlete says OK; also corrects or deletes logged foods, shows a day's log, marks a day's log as complete, and checks or resends what goes on to Garmin. Use when the user says what they ate or asks about the food log (例:「朝 トーストと卵2つ、コーヒー」「昼はラーメン大盛り」「さっきの卵は1つだった」「昨日の夕飯のビールを消して」「今日は何 kcal 食べた？」「今日はこれで全部」「Garmin に送れてる？」). Argument is the meal in the athlete's words (optional).
argument-hint: [食べたもの]
---

# Log Meal（食事の記録）

走者が書いた食事 `$ARGUMENTS`（省略時は会話の内容）を見積もり、**本人の OK の後に**自前の食事ログへ保存します。
書いてもらう → 見積もりを見せる → OK で保存、の 2 手で終わるように、確認の質問は増やしません。

使うツールは garmin-db の `log_meal` / `get_food_log` / `update_food_item` / `delete_food_item` /
`save_intake_confirmation` / `sync_food_log_to_garmin`。見つからない・接続エラーのときは、保存できていないことと「garmin-db コネクタに
接続できません（自宅のマシンかトンネルが止まっている可能性があります）」を伝えます。

## 保存は OK の後だけ

`log_meal` / `update_food_item` / `delete_food_item` は、いま見せている内容に本人が OK と答えてから呼びます。
食べたものを書いてきただけでは OK ではありません。直しが入ったら前の OK は使わず、直した内容を見せてもう一度待ちます。

## 新しい食事を記録する

1. **日付と食事区分を決める**。書かれていればそれに従う。書かれていなければ、日付は送られた時刻の Asia/Tokyo の
   日付、区分はその時刻から（〜10:30 朝 `breakfast`、〜15:00 昼 `lunch`、〜21:00 夕 `dinner`、それ以降は間食 `snack`）。
   時刻が分からないときは食べ物から仮に決め、見積もりの中で「昼としています」のように示す
2. **見積もりを見せる**。1 品 1 行の表（品名 / 量 / kcal / P / F / C）と食事の合計。日付と区分、
   **見積もり**であることを書き、最後に「これで記録しますか？（Garmin にも送ります）」と聞く。Garmin の分の OK は別に取らない。複数の食事が書かれていたら食事ごとに分け、確認は 1 回にまとめる
3. **直し**（「卵は1つ」）には、見積もりを作り直して 2 に戻る
4. **OK で保存する**。`log_meal` を食事ごとに 1 回。`name` は本人の言葉、`amount_text` は見せた量、絵文字は入れない。
   `basis` は見積もりなら `estimate`、本人が栄養表示の値を書いたものは `label`。
   返り値の `day_total` で、記録したことと、その日の合計（kcal と PFC）を 1〜2 行で返す

保存がエラーや時間切れになったら、`get_food_log` で入っていないことを確かめてから、もう一度だけ呼びます（二重の記録を防ぐため）。

## Garmin への送信

保存・修正・削除のたびに、同じ内容が Garmin の栄養ログへ自動で送られ、結果は返り値の `garmin.status` に入ります。

- `pending`: 自前のログへの保存（修正・削除）は済んでいて、Garmin へ送れていないだけ。「記録は保存済みです。Garmin へは
  まだ送れていないので、次の記録か毎日の同期で送ります」と一言添える。`log_meal` は呼び直さない（二重の記録になるため）
- `synced` / `off`: Garmin のことは何も言わない
- 「Garmin に送れてる？」「送り直して」と言われたら、`sync_food_log_to_garmin(date=<日付>)` を呼び、送れたかと、
  その日の合計が Garmin と合っているかを返す。日付を省くと、未送信のある日を全部送る

## 見積もりの決まり

- 量が書かれていなければ標準量で見積もり、その量を表に書く。目安: ご飯 1 膳 150 g・大盛り 250 g、食パン 6 枚切り 1 枚、
  卵 1 個 50 g、外食・コンビニは一般的な 1 人前
- 確かな値に見せない。kcal は 10 刻み、PFC は 1 g 刻みで、「約」を付ける。本人が栄養表示の値を書いたときはその値を使う
- 量しだいで大きく変わる品（揚げ物、酒、大皿の取り分けなど）は、置いた量を一言添える。聞き返すより、仮の量を見せて直してもらう
- 写真からの見積もりはまだ扱わない。写真が来たら、そう伝えて、食べたものを文章で書いてもらう

## 記録済みのものを見る・直す・消す

- 見るだけなら `get_food_log(start_date=<日付>)` の合計と品目を返す
- 直す・消すときは、`get_food_log` で対象の品目を探して「何をどう変えるか」を示し、OK の後に `update_food_item` /
  `delete_food_item`。候補が複数あるときは、どれかを聞く
- 渡さなかった項目は元の値のまま残るので、量を直すときは `amount_text`・`kcal`・PFC をまとめて渡す
- 直した品目は `item_id` が変わる。続けて直すときは返り値の新しい `item_id` を使う
- `update_food_item` では日付を変えられない。日付の間違いは、OK の後に正しい日付へ `log_meal` してから元の品目を消す

## 「今日はこれで全部」

`save_intake_confirmation(date=<日付>, status="complete")` を呼びます。この一言が本人の確認なので、聞き直しません。
まだ保存していない見積もりがあれば、先にその OK を待って保存します（確認の後に摂取が変わると、確認は無効になるため）。
確認した日の記録を後から変えたときは、変更後の内容で全部かを聞き、そうなら呼び直します。

## やらないこと

- 食事の良し悪しの評価や、聞かれていない食事の助言
- MyFitnessPal への書き込み
