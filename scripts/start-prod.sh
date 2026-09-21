#!/usr/bin/env bash
set -e

# 切换到项目根目录（脚本位于 scripts 文件夹内）
cd "$(dirname "$0")/.."

echo
echo "============================================"
echo "  青戈技术小栈 - 生产模式启动 (Prod)"
echo "============================================"
echo

# 检查 Node.js
if ! command -v node >/dev/null 2>&1; then
  echo "[错误] 未检测到 Node.js，请先安装 Node.js 20 及以上版本"
  exit 1
fi

# 检查依赖
if [ ! -d "node_modules" ]; then
  echo "[1/3] 正在安装依赖 (npm install) ..."
  npm install
else
  echo "[1/3] 依赖已安装，跳过"
fi

echo "[2/3] 构建生产版本 (npm run build) ..."
npm run build

echo "[3/3] 启动生产服务器：http://localhost:3789"
echo "按 Ctrl+C 停止服务"
echo
npm start
