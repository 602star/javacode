#!/bin/sh
set -eu

RUNTIME_DIR="${APP_RUNTIME_DIR:-/app/runtime}"
BOOTSTRAP_DIR="/app/bootstrap"
RELEASES_DIR="${RUNTIME_DIR}/releases"
CURRENT_LINK="${RUNTIME_DIR}/current"
PREVIOUS_LINK="${RUNTIME_DIR}/previous"
BOOT_VERSION="${APP_VERSION:-0.1.0}"
BOOT_VERSION_CLEAN="${BOOT_VERSION#v}"
BOOT_TARGET="releases/v${BOOT_VERSION_CLEAN}"

mkdir -p "${RELEASES_DIR}" "${RUNTIME_DIR}/tmp"

init_from_bootstrap() {
  echo "[bootstrap] 初始化持久化运行版本 v${BOOT_VERSION_CLEAN} ..."
  DEST="${RUNTIME_DIR}/${BOOT_TARGET}"
  if [ ! -f "${DEST}/server.js" ]; then
    rm -rf "${DEST}"
    mkdir -p "${DEST}"
    cp -a "${BOOTSTRAP_DIR}/." "${DEST}/"
  fi
  ln -sfn "${BOOT_TARGET}" "${CURRENT_LINK}.next"
  mv -Tf "${CURRENT_LINK}.next" "${CURRENT_LINK}"
}

# 1. 若 Volume 为空或 current 缺失，尝试从 previous 恢复或用镜像 bootstrap 初始化
if [ ! -f "${CURRENT_LINK}/server.js" ]; then
  if [ -f "${PREVIOUS_LINK}/server.js" ]; then
    echo "[bootstrap] 检测到 current 不可用，自动回退至 previous 版本"
    PREV_TARGET="$(readlink "${PREVIOUS_LINK}")"
    ln -sfn "${PREV_TARGET}" "${CURRENT_LINK}.next"
    mv -Tf "${CURRENT_LINK}.next" "${CURRENT_LINK}"
  else
    init_from_bootstrap
  fi
fi

# 2. 切换工作目录至 current 并以 exec 启动 Node（PID 1 直管，退出即交由 Docker restart）
ACTIVE_REAL="$(readlink -f "${CURRENT_LINK}")"
echo "[bootstrap] 启动运行目录: ${ACTIVE_REAL}"
cd "${ACTIVE_REAL}"
exec node server.js
