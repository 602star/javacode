#!/usr/bin/env bash
set -euo pipefail
umask 077

# ==============================================================================
# 新 Linux 服务器首次一键安装脚本（设计基线 4.1 / 4.2）
#
# 功能：
# 1. 检查 Docker Engine 与 docker compose 插件；
# 2. 创建安装目录 /opt/codenice 与受限权限 secrets/ 目录；
# 3. 交互式输入 GHCR 私有镜像拉取凭据（宿主机 docker login，绝不进镜像）；
# 4. 交互式输入独立只读 GitHub Release Token（写入 secrets/release_read_token）；
# 5. 生成 .env 与 docker-compose.yml，拉取镜像启动并检查 /api/health 与 /api/version。
# ==============================================================================

INSTALL_DIR="${INSTALL_DIR:-/opt/codenice}"
APP_PORT="${APP_PORT:-3789}"

echo "=== CodeNice 首次安装向导 ==="

if ! command -v docker >/dev/null 2>&1; then
  echo "✗ 未检测到 Docker，请先安装 Docker Engine 后重试。"
  exit 1
fi
if ! docker compose version >/dev/null 2>&1; then
  echo "✗ 未检测到 docker compose 插件，请先安装 Docker Compose v2。"
  exit 1
fi

if [[ -f "${INSTALL_DIR}/.env" || -e "${INSTALL_DIR}/secrets/release_read_token" ]]; then
  echo "✗ 已有部署配置，首次安装脚本不会覆盖已有凭据。请在原目录中维护配置。"
  exit 1
fi
mkdir -p "${INSTALL_DIR}/secrets"
chmod 700 "${INSTALL_DIR}/secrets"

read -rp "请输入 GitHub 私有仓库（格式 owner/repo）: " UPDATE_REPO
read -rp "请输入 GHCR 镜像标签（默认 latest）: " IMAGE_TAG
IMAGE_TAG="${IMAGE_TAG:-latest}"
if [[ ! "$UPDATE_REPO" =~ ^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$ || ! "$IMAGE_TAG" =~ ^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$ ]]; then
  echo "✗ 仓库名称或镜像标签无效"
  exit 1
fi
APP_IMAGE="ghcr.io/${UPDATE_REPO,,}:${IMAGE_TAG}"

read -rp "请输入 GitHub 用户名（用于宿主机登录 GHCR）: " GHCR_USER
read -rsp "请输入 GHCR 拉取 Token（需 read:packages 权限，输入不回显）: " GHCR_TOKEN
echo

printf '%s' "${GHCR_TOKEN}" | docker login ghcr.io -u "${GHCR_USER}" --password-stdin
unset GHCR_TOKEN

read -rsp "请输入独立只读 Release Token（供容器内 Web 更新器读取私有 Release，输入不回显）: " RELEASE_TOKEN
echo
[[ -n "$RELEASE_TOKEN" ]] || { echo "✗ Release Token 不能为空"; exit 1; }
printf '%s' "${RELEASE_TOKEN}" > "${INSTALL_DIR}/secrets/release_read_token"
unset RELEASE_TOKEN
# 容器内运行用户为 uid 1001 (nextjs)，确保可读且最小权限
chmod 400 "${INSTALL_DIR}/secrets/release_read_token"
chown 1001:1001 "${INSTALL_DIR}/secrets/release_read_token"

read -rp "请输入更新签名公钥 UPDATE_SIGNING_PUBLIC_KEYS (Base64 PEM，留空使用镜像公钥): " PUB_KEY
SESSION_SECRET="$(openssl rand -hex 32 2>/dev/null || head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"

cat > "${INSTALL_DIR}/.env" <<EOF
APP_IMAGE=${APP_IMAGE}
APP_PORT=${APP_PORT}
UPDATE_REPO=${UPDATE_REPO}
UPDATE_CHANNEL=stable
UPDATE_SIGNING_PUBLIC_KEYS=${PUB_KEY}
ADMIN_SESSION_SECRET=${SESSION_SECRET}
TRUSTED_PROXIES=127.0.0.1,10.0.0.0/8,172.16.0.0/12
BARK_ENABLED=false
BARK_URL=https://api.day.app
BARK_DEVICE_KEY=
EOF
chmod 600 "${INSTALL_DIR}/.env"

if [ ! -f "${INSTALL_DIR}/docker-compose.yml" ]; then
  cat > "${INSTALL_DIR}/docker-compose.yml" <<'EOF'
services:
  app:
    image: ${APP_IMAGE}
    container_name: codenice-app
    restart: unless-stopped
    init: true
    ports:
      - "${APP_PORT:-3789}:3789"
    environment:
      NODE_ENV: production
      APP_RUNTIME_DIR: /app/runtime
      APP_DATA_DIR: /app/data
      APP_STORAGE_DIR: /app/storage
      RELEASE_TOKEN_FILE: /run/secrets/release_read_token
      UPDATE_REPO: ${UPDATE_REPO}
      UPDATE_CHANNEL: ${UPDATE_CHANNEL:-stable}
      UPDATE_SIGNING_PUBLIC_KEYS: ${UPDATE_SIGNING_PUBLIC_KEYS}
      ADMIN_SESSION_SECRET: ${ADMIN_SESSION_SECRET}
      TRUSTED_PROXIES: ${TRUSTED_PROXIES:-127.0.0.1,10.0.0.0/8,172.16.0.0/12}
      BARK_ENABLED: ${BARK_ENABLED:-false}
      BARK_URL: ${BARK_URL:-https://api.day.app}
      BARK_DEVICE_KEY: ${BARK_DEVICE_KEY:-}
    secrets:
      - release_read_token
    volumes:
      - app_runtime:/app/runtime
      - app_data:/app/data
      - app_storage:/app/storage
    logging:
      driver: local
      options:
        max-size: "20m"
        max-file: "5"

secrets:
  release_read_token:
    file: ./secrets/release_read_token

volumes:
  app_runtime:
  app_data:
  app_storage:
EOF
fi

echo "=== 拉取镜像并启动容器 ==="
cd "${INSTALL_DIR}"
docker compose pull
docker compose up -d

echo "=== 等待服务就绪探活 ==="
for i in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:${APP_PORT}/api/readyz" >/dev/null 2>&1; then
    echo "✓ 服务已启动就绪！"
    curl -fsS "http://127.0.0.1:${APP_PORT}/api/version" && echo
    echo "后台地址: http://<你的服务器IP>:${APP_PORT}/admin"
    echo "查看初始超管口令: docker compose logs app | grep security"
    exit 0
  fi
  sleep 2
done

echo "⚠ 服务暂未在预期时间内通过 /api/readyz，请运行 docker compose logs app 排查。"
exit 1
