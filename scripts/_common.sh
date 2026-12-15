#!/usr/bin/env bash
# 公共启动检查函数（供 .command / .sh 脚本 source 使用）

pause_if_interactive() {
  if [ -t 0 ]; then
    echo
    read -r -p "按回车键退出..." _
  fi
}

fail_and_exit() {
  echo
  echo "[错误] $1"
  pause_if_interactive
  exit 1
}

# 补充 macOS Finder 双击启动时可能缺失的 PATH（Homebrew / nvm / fnm / volta）
setup_node_env() {
  for p in /opt/homebrew/bin /usr/local/bin "$HOME/.volta/bin" "$HOME/.fnm/aliases/default/bin"; do
    if [ -d "$p" ] && [[ ":$PATH:" != *":$p:"* ]]; then
      export PATH="$p:$PATH"
    fi
  done

  if ! command -v node >/dev/null 2>&1; then
    export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
    if [ -s "$NVM_DIR/nvm.sh" ]; then
      # shellcheck disable=SC1091
      . "$NVM_DIR/nvm.sh"
    fi
  fi

  if ! command -v node >/dev/null 2>&1; then
    fail_and_exit "未检测到 Node.js，请先安装 Node.js 20 及以上版本（推荐：brew install node 或 https://nodejs.org/）"
  fi

  local node_major
  node_major="$(node -p "process.versions.node.split('.')[0]" 2>/dev/null || echo 0)"
  if [ "$node_major" -lt 20 ]; then
    fail_and_exit "当前 Node.js 版本为 $(node -v)，项目需要 Node.js 20 及以上版本"
  fi
}

# 检测是否存在 Windows 编译环境残留或缺失依赖，必要时自动清理重装
ensure_dependencies() {
  local need_install=0

  if [ ! -d "node_modules" ]; then
    need_install=1
  elif find node_modules -maxdepth 3 -name "*-win32-*" -print -quit 2>/dev/null | grep -q .; then
    echo "[警告] 检测到 Windows 平台原生依赖残留，正在清理并重新安装 macOS 依赖..."
    rm -rf node_modules .next tsconfig.tsbuildinfo
    need_install=1
  elif ! node -e "require('better-sqlite3')" >/dev/null 2>&1; then
    echo "[警告] 检测到原生模块 (better-sqlite3) 与当前系统不兼容，正在清理并重新安装..."
    rm -rf node_modules .next tsconfig.tsbuildinfo
    need_install=1
  fi

  if [ "$need_install" -eq 1 ]; then
    echo "[依赖] 正在执行 npm install ..."
    if ! npm install; then
      fail_and_exit "依赖安装失败，请检查网络连接或 npm 配置"
    fi
  else
    echo "[依赖] 已就绪，跳过安装"
  fi
}

# 检查端口是否被占用
check_port_available() {
  local port="${1:-3789}"
  if command -v lsof >/dev/null 2>&1; then
    local pids
    pids="$(lsof -i :"$port" -sTCP:LISTEN -t 2>/dev/null || true)"
    if [ -n "$pids" ]; then
      echo "[错误] 端口 $port 已被占用（PID: $(echo "$pids" | tr '\n' ' ')）："
      lsof -i :"$port" -sTCP:LISTEN 2>/dev/null || true
      fail_and_exit "请先关闭占用端口 $port 的进程，或通过 PORT 参数指定其他端口"
    fi
  fi
}
