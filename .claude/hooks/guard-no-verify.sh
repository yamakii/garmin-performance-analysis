#!/bin/bash
# `git commit --no-verify`（短縮形 -n を含む）をブロックする。
# pre-commit を迂回すると CI (whole-package black --check . / mypy . /
# pytest -m "unit or integration") で落ちる実績があるため、--no-verify は人間の承認
# （"ask"）に回す。自己 ack の避難経路は持たない（#1704）。
# クォート内（commit メッセージ）は判定前に潰し、git -C <path> / -c <k=v> の形も検知する（#1304）。

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib-ask.sh"
input=$(cat)
command=$(printf '%s' "$input" | read_hook_command) || emit_ask "guard-no-verify: hook がコマンドを解析できませんでした。内容を確認してください。"

[ -z "$command" ] && exit 0

stripped=$(echo "$command" | sed -E "s/'[^']*'/Q/g; s/\"[^\"]*\"/Q/g")

# git commit セグメントだけを見る
segments=$(echo "$stripped" | grep -oE 'git( +-[Cc] +[^ ]+)* +commit[^&|;]*' || true)
[ -z "$segments" ] && exit 0

# --no-verify、または -n を含む短縮オプション束（-n / -nm 等）
echo "$segments" | grep -Eq -- '(--no-verify|[[:space:]]-[a-zA-Z]*n[a-zA-Z]*([[:space:]]|$))' || exit 0

emit_ask "git commit --no-verify / -n は pre-commit を迂回します（CI は whole-package の black --check / mypy / pytest を回すので落ちやすい）。scripts/ci-check.sh の pass を確認済みですか？"
