#!/bin/bash
# 危険な push をブロックする。
# force push と main/master への直接 push は、人間の承認（permissionDecision "ask"）に回す
# （git.md §1: push 済み履歴は書き換えない）。自己 ack の避難経路は持たない（#1704）。
# CWD のブランチ判定はしない（git -C <worktree> push を誤爆させないため、
# command 文字列の ref トークンのみで判定する）。
# クォート内（commit メッセージ・sed 式・credential.helper の中身）は判定前に潰す。
# git のグローバルオプション -C <path> / -c <k=v> を挟んだ正典 push 形も検知する（#1304）。

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib-ask.sh"
input=$(cat)
command=$(printf '%s' "$input" | read_hook_command) || emit_ask "guard-push: hook がコマンドを解析できませんでした。内容を確認してください。"

[ -z "$command" ] && exit 0

# クォート文字列を潰し、git push セグメントだけを取り出す
stripped=$(echo "$command" | sed -E "s/'[^']*'/Q/g; s/\"[^\"]*\"/Q/g")
segments=$(echo "$stripped" | grep -oE 'git( +-[Cc] +[^ ]+)* +push[^&|;]*' || true)
[ -z "$segments" ] && exit 0

# force push 判定（--force-with-lease は除外）
has_force=0
if echo "$segments" | grep -Eq '(--force([[:space:]]|$)|[[:space:]]-f([[:space:]]|$)|[[:space:]]\+[^ ]+)'; then
  has_force=1
fi
echo "$segments" | grep -q -- "--force-with-lease" && has_force=0

if [ "$has_force" -eq 1 ]; then
  emit_ask "force push です（git.md §1: push 済みの履歴は書き換えない）。コンフリクトなら git.md §2 の merge 取り込み → 通常 push で解消できます。本当に force push しますか？"
fi

# main/master への明示 push（ref トークン）
if echo "$segments" | grep -Eq '(\bmain\b|\bmaster\b)'; then
  emit_ask "main/master への直接 push です。通常は worktree + PR 経由です。本当に push しますか？"
fi

exit 0
