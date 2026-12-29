#!/bin/bash
set -eu
cd "$(dirname "$0")"
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0])>=24?0:1)'; then
  echo '需要 Node.js 24 或更高版本。'; exit 1
fi
if [ ! -t 0 ]; then echo '请从终端直接运行启动命令。';exit 1; fi
printf '请核对当前密钥所属账户是 Researcher Free，Pay as you go 和 Auto upgrade 均关闭。确认请输入 YES 后回车，其他输入仅整理链接：'
IFS= read -r answer
if [ "$answer" != YES ]; then
  exec node serve.mjs --stdin-key </dev/null
fi
printf '粘贴 Tavily API Key（输入隐藏），然后按回车：'
IFS= read -r -s token
printf '\n'
if [ -z "$token" ]; then echo '未输入密钥，仅启用链接整理。'; fi
printf '%s' "$token" | node serve.mjs --stdin-key --confirmed-off
