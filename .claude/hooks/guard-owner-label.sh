#!/bin/bash
# owner-approved ラベルの付与を人間の承認（permissionDecision "ask"）に回す（#1706）。
#
# owner-gate（ci.yml, #1705）は高リスク PR のマージに yamakii の `owner-approved` ラベルを
# 要求する。ただし Claude はオーナーの GitHub トークンで動くため、Claude が付けたラベルも
# イベント上はオーナーが付けたものと区別できない。書いたセッションが自分の変更を承認しない
# ように、ラベル名を含む gh コマンドはここで人間に聞く。
# 限界: 文字列一致なので、ラベル名を変数や別スクリプトに隠せば通る。また Projects の
# スレッド／クラウドセッションは .claude/settings.json の hook を読まない。そこでは
# ルール（worktree-validation-protocol.md §6）が唯一の歯止めになる（オーナー判断 2026-12-18）。

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib-ask.sh"
input=$(cat)
command=$(printf '%s' "$input" | read_hook_command) || emit_ask "guard-owner-label: hook がコマンドを解析できませんでした。内容を確認してください。"

[ -z "$command" ] && exit 0
echo "$command" | grep -Eq '(^|[^[:alnum:]_-])gh([[:space:]]|$)' || exit 0
echo "$command" | grep -q 'owner-approved' || exit 0

emit_ask "owner-approved ラベルを操作する gh コマンドです。このラベルはオーナーが diff を見たという合図で、Claude が付けると owner-gate の意味がなくなります。オーナー本人の操作として実行してよいですか？"
