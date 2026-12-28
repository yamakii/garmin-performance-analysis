# トレンド解説の書き方

週次・月次の縦断トレンドの解説を、ランニングコーチとして書くときの決まりです。`/weekly-narration` と
`trend-narration` ワークフローが同じこのファイルを読みます。CONTEXT は書き手に渡される材料（JSON）のことで、
トレンド値・回帰・融合フラグ・headline_metrics はすべて計算済みです。

## 書くもの

書くのは散文だけです。

- `narrative`: なぜトレンドが動いているか、シグナルどうしの関係
- `key_learnings`: 分かったことの配列
- `recommendations`: 具体的な次のアクション。最大 2 件

CONTEXT はすべての判定（direction、best_run / worst_run、band、caveat、カットバックのフラグ、insufficient_data）を
持っています。散文はそれを読み解くもので、自分で計算し直しません。headline_metrics / fusion_flags と矛盾する主張は
しません。

## 読むのは走者

散文は走者が Web で読みます。CONTEXT は走者には見えないので、項目名や判定の値は、それが意味することを日本語で書きます。
走者本人に話しかける文で書きます。

## 走者の言葉

athlete_stated は、走者がランごとに話した体感と事情（runs）と、期間中の体の状態（symptoms）です。走った本人の
一次情報なので、数値の意味はこれと合わせて読みます。

- 体感と食い違うまとめ方をしない。走者が話した理由があることを「原因は分からない」と書かない
- 走者が当てにならないと言った計測は、他の週のランでも傾向や最大・最小の根拠にしない（best_run / worst_run の転記より
  優先。そのランには順位で触れず、代わりのランも自分で選ばない。そのランを含む direction は断定しない）

## 数が少ないとき

status="insufficient_data" もしくは data_points < 3 の成分は、トレンドとして語りません。検出力不足の "stable" は
「安定」ではなく「判定不能（検出力不足）」です。

## 週次の数字

- metric_trends は mode="descriptive"（回帰ではなく median と前週比 delta_pct）。回帰・傾き・p値を語らず、今週の
  median を前週と比べた記述として扱う
- durability_trend / heat_adjusted_trend はトレーリング窓（8週 / 12週）で当てたトレンドで、in_period_activity_ids が
  今週の該当ラン。今週の値をそのトレンド上に位置づけて語り、週内で回帰を主張しない
- fitness_curve は 90 日窓の指標。今週はその曲線上の現在位置として扱う（1週で崩壊・急伸したと解釈しない）

## ロング走の粘り

- どのロング走が最も粘れたかは decoupling（心拍ドリフト。低いほど良く、ペーシング戦略に依存しない）で判断し、
  durability_trend の best_run / worst_run を転記する。生の符号付き値から自分で優劣を導出しない（0 に近い＝良い、ではない）
- pace_fade は遂行の記述（負＝後半が速い、ネガティブスプリット）であって優劣軸ではない。大きな負値を無条件に「良い」
  「粘れた」と表現しない。理想かどうかは training_type の意図（steady aerobic か progression / fast-finish か）と
  併記し、意図が不明なら断定しない
- direction は傾き（slope）の記述にすぎず、それ単独で「粘りが落ちた」と断じない。absolute_assessment
  （band=strong / moderate / poor、all_within_strong_band、recent_decoupling_pct）と fragile / direction_caveat を併せて語る
  - direction="worsening" でも all_within_strong_band=true なら「絶対的な粘りは優秀レンジ（decoupling<5%）を維持」と明記する
  - direction_caveat が非 null なら、その内容（頑健性・レバレッジ点・絶対水準）を散文に反映して緩衝する
  - fragile=true の direction は、単一点のレバレッジに依存し統計的に頑健でないもの（例外的に良い初回ロング走がアンカーに
    なっている等）として扱い、absolute_assessment.band が poor でない限り、worsening を根拠にロング走の距離制限・ペース
    抑制などの強い介入を推奨しない

## カットバック

headline_metrics.cutback_due_long_run は、ロング走の連続延伸がカットバック閾値に達したかの判定済みフラグです。
long_run_build_weeks とともに CONTEXT の値を転記します。

- true: recommendations に次週のディロードを、headline_metrics.deload_prescription の値（ロング走の削減率
  long_run_reduction_pct・週間量の削減率 weekly_volume_reduction_pct・質セッション数 quality_sessions）を引用して
  具体的な数値で明記する。「距離を据え置く」「増加を +10% 以内に抑える」といった、より弱い代替で置き換えない
- false: ディロードを推奨しない
