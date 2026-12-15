#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/.."

# shellcheck disable=SC1091
. "$SCRIPT_DIR/_common.sh"

echo
echo "============================================"
echo "  青戈技术小栈 - 数据库备份"
echo "============================================"
echo

setup_node_env
ensure_dependencies

if ! node scripts/backup-db.mjs; then
  fail_and_exit "数据库备份失败"
fi

echo
echo "备份完成，文件位于 data/backups/ 目录。"
pause_if_interactive
