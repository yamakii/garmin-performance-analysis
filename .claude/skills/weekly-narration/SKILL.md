---
name: weekly-narration
description: Write the weekly coach narration (週の解説) for every finished week that lacks one and save it for the Web app — syncs the data, then reads and saves one week at a time, without asking anything, so it can run on a schedule. Use when a scheduled task or the user asks to write the weekly narration (例:「先週の解説を作って」「週の解説を作って」「抜けている週の解説を作って」). Planning the next week goes to /weekly-review.
---

# Weekly Narration（週の解説）

終わった週のうち解説がまだ無い週を、古い順に書いて保存します。予定で動き、見ている人がいないことがあるので、
**途中で質問や確認をせず**、できない理由があれば止めて報告します。

使うツールは garmin-db の `catch_up_ingest` / `get_weekly_narration_inputs` / `save_weekly_narration` だけです。

## 手順

1. **データを揃える**。`catch_up_ingest()` を 1 回呼ぶ。`running` か `wellness` が `error` を持つときは、その週の数字が
   欠けているかもしれないので、解説は書かずに終わる。ほかの項目のエラーでは止めない
2. **書き方を読む**。このスキルと同じ場所の [writing-rules.md](writing-rules.md)
3. **週を受け取る**。`get_weekly_narration_inputs()` を呼ぶ。`period` が null なら、書く週はもう無いので「報告」へ。
   対象の週はツールが決める。自分で日付を選ばない
4. **書く**。`context` が writing-rules.md の CONTEXT にあたり、`page_materials` が部品で指せるものの一覧。
   下の「ページの組み立て」の形にする。足りない材料を他のツールで集めない
5. **保存する**。`save_weekly_narration(period_start=<period の値>, page)`。
   断られたら、返ってきた理由のところだけを直してもう一度保存する。3 回断られたら止める
6. **次の週へ**。3 に戻る。いま保存したのと同じ週が返ってきたら止める。1 回の実行は 4 週まで

## ページの組み立て

解説は `page = {headline, lead, blocks}` で書く。部品の種類と形は `save_weekly_narration` の `page` の説明にある。

- `headline` はその週がどんな週だったかの見出し、`lead` は週全体の見方。`blocks` は、言いたいことに合う部品だけを
  伝えたい順に並べる。合う部品が無い話は文章の部品（`text`）に書く
- 数字・図・日付はサイトが記録から入れ、コーチの文はその横で読まれる。写しではなく、そこから何が言えるかを書く
- ランを比べるときは、`page_materials` にある両方のランの条件（気温・風・その週に先に走った距離・荷物）と、本人が話した
  事情を見てから、差の理由を言う。条件で決まらない理由は、決まらないと言う
- 本人の言葉（`quote`）は `athlete_words` の `text` から一字も変えずに抜き出す。記録したときの補足が混ざって
  いるので、本人が言った部分だけを使う
- writing-rules.md が `narrative` / `key_learnings` / `recommendations` に書くとしている内容は、`lead` と部品の文に書く。
  次のアクションは、次の予定の部品（`next_session`。予定が `next_week` に無ければ使えない）か文章の部品に置く

## 報告

- 書けたとき: 何日から何日までの週を書いたかと、その週の一番大事な点を 1 文。Web で読めることを添える
- 書く週が無かったとき: そのことを 1 行
- 止めたとき: 書けなかった週（分かれば）と理由を 1〜2 行。garmin-db につながらないときは「garmin-db コネクタに接続できません
  （自宅のマシンかトンネルが止まっている可能性があります）」と伝える。次に動いたときに、抜けた週もまとめて書く（4 週前まで）
