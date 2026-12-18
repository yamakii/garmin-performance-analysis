#!/bin/bash
# PreToolUse guard hook 共通: 危険な操作を「人間に聞く」に回す。
#
# 以前は ALLOW_PUSH / CONFIRM_DELETE / CI_CHECKED の ack 変数をコマンドに付ければ通る
# 避難経路があったが、その文字列は Claude 自身が付けられるため、取り返しのつかない
# 操作の最終判断がモデルに残っていた（#1704）。ここでは exit 2 で止める代わりに
# permissionDecision "ask" を返し、承認を人間のプロンプトに渡す。
#
# 使い方（hook 側で source する）:
#   source "$(dirname "${BASH_SOURCE[0]}")/lib-ask.sh"
#   command=$(read_hook_command) || emit_ask "…解析できませんでした"   # fail closed
#   emit_ask "理由"   # stdout に JSON を出して exit 0

# stdin の hook JSON から tool_input.command を取り出す。解析できなければ非 0。
read_hook_command() {
  python3 -c "
import sys, json
print(json.load(sys.stdin).get('tool_input',{}).get('command',''))
" 2>/dev/null
}

# $1 = 理由（日本語）。PreToolUse の ask 決定を出力して exit 0。
emit_ask() {
  local reason="$1"
  REASON="$reason" python3 -c '
import json, os
print(json.dumps({"hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "ask",
    "permissionDecisionReason": os.environ["REASON"],
}}, ensure_ascii=False))
'
  exit 0
}
