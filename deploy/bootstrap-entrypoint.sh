#!/bin/sh
set -eu

# 若以 root 启动，自动确保持久化目录存在并归属 nextjs (1001:1001)，随后降权运行；
# 若已被外部以非 root 用户启动，则直接执行 launcher。
if [ "$(id -u)" = "0" ]; then
  if [ -d /data ] && [ "$(stat -c '%u:%g' /data)" != "1001:1001" ]; then
    chown 1001:1001 /data
  fi
  for dir in \
    "${APP_RUNTIME_DIR:-/data/runtime}" \
    "${APP_DATA_DIR:-/data/db}" \
    "${APP_STORAGE_DIR:-/data/storage}"; do
    mkdir -p "$dir"
    if [ "$(stat -c '%u:%g' "$dir")" != "1001:1001" ]; then
      chown -R 1001:1001 "$dir"
    fi
  done
  exec gosu 1001:1001 node /app/launcher.mjs
fi

exec node /app/launcher.mjs
