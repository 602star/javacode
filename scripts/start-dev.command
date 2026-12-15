#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/.."

# shellcheck disable=SC1091
. "$SCRIPT_DIR/_common.sh"

PORT="${PORT:-3789}"

echo
echo "============================================"
echo "  青戈技术小栈 - 开发模式启动 (Dev)"
echo "============================================"
echo

setup_node_env
ensure_dependencies
check_port_available "$PORT"

echo "[启动] 开发服务器：http://localhost:$PORT"
echo "[提示] 按 Ctrl+C 停止服务"
echo

# 若直接双击启动且无异常，Ctrl+C 停止后正常退出；异常时保留窗口以便查看报错
if ! npm run dev -- -p "$PORT"; then
  fail_and_exit "开发服务器异常退出"
fi
