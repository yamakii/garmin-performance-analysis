#!/bin/bash
# 不可逆データ削除をブロックする。
# data/ ・ result/ ・ *.duckdb は git 未管理で復元不可（dev-reference §7 / analysis-standards §5）。
# DB 削除フラグ (--delete-db) と sensitive path への rm は人間の承認（"ask"）に回す。
# 自己 ack の避難経路は持たない（#1704）。文字列一致なので python -c や sh -c は素通りする点に注意。

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib-ask.sh"
input=$(cat)
command=$(printf '%s' "$input" | read_hook_command) || emit_ask "guard-data-deletion: hook がコマンドを解析できませんでした。内容を確認してください。"

[ -z "$command" ] && exit 0

danger=0

# --delete-db フラグを含む → 危険
echo "$command" | grep -q -- "--delete-db" && danger=1

# rm を含み、かつ対象に sensitive path を含む → 危険
if echo "$command" | grep -Eq '\brm\b'; then
  if echo "$command" | grep -Eq '\.duckdb' \
    || echo "$command" | grep -Eq 'garmin_data' \
    || echo "$command" | grep -Eq '(^|[[:space:]]|/|=|\./)(data|result)/'; then
    danger=1
  fi
fi

[ "$danger" -eq 0 ] && exit 0

emit_ask "data/・result/・*.duckdb の削除です。git 未管理で復元できません（analysis-standards §4）。削除してよいですか？"
