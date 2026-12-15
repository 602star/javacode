#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/.."

# shellcheck disable=SC1091
. "$SCRIPT_DIR/_common.sh"

PORT="${PORT:-3789}"

echo
echo "============================================"
echo "  青戈技术小栈 - 生产模式启动 (Prod)"
echo "============================================"
echo

setup_node_env
ensure_dependencies
check_port_available "$PORT"

echo "[构建] 正在构建生产版本 (npm run build) ..."
if ! npm run build; then
  fail_and_exit "生产版本构建失败"
fi

echo
echo "[启动] 生产服务器：http://localhost:$PORT"
echo "[提示] 按 Ctrl+C 停止服务"
echo

if ! npm start -- -p "$PORT"; then
  fail_and_exit "生产服务器异常退出"
fi
