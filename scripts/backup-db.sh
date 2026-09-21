#!/usr/bin/env bash
set -e

# 切换到项目根目录（脚本位于 scripts 文件夹内）
cd "$(dirname "$0")/.."

echo
echo "============================================"
echo " 青戈技术小栈 - 数据库备份"
echo "============================================"
echo

if ! command -v node >/dev/null 2>&1; then
  echo "[错误] 未检测到 Node.js，请先安装 Node.js 18 或更高版本。"
  echo "       下载地址：https://nodejs.org/"
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "[提示] 未检测到依赖，正在执行 npm install ..."
  npm install
fi

node scripts/backup-db.mjs

echo
echo "备份文件位于 data/backups/ 目录。"
