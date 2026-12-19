# syntax=docker/dockerfile:1

# ---------- 依赖层 ----------
FROM node:24-bookworm-slim AS deps
WORKDIR /app
# better-sqlite3 是原生模块，需要编译工具链
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 make g++ ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ---------- 构建层 ----------
FROM node:24-bookworm-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# ---------- 运行层 ----------
FROM node:24-bookworm-slim AS runner
WORKDIR /app

ARG APP_VERSION=0.0.0-dev
ARG APP_BUILD_COMMIT=dev
ARG UPDATE_SIGNING_PUBLIC_KEYS=""

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3789 \
    HOSTNAME=0.0.0.0 \
    APP_VERSION=${APP_VERSION} \
    APP_BUILD_COMMIT=${APP_BUILD_COMMIT} \
    APP_RUNTIME_DIR=/data/runtime \
    APP_DATA_DIR=/data/db \
    APP_STORAGE_DIR=/data/storage \
    IMAGE_SIGNING_PUBLIC_KEYS=${UPDATE_SIGNING_PUBLIC_KEYS}

# 仅安装最小运行工具（tar 用于安全解压自更新包，ca-certificates 用于 HTTPS，gosu 用于入口降权至 1001）
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates tar gosu \
    && rm -rf /var/lib/apt/lists/*

RUN groupadd --system --gid 1001 nodejs \
    && useradd --system --uid 1001 --gid nodejs nextjs

# 镜像内置 bootstrap 产物（绝不内置任何 GitHub Token 或签名私钥）
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone /app/bootstrap/
COPY --from=builder --chown=nextjs:nodejs /app/.next/static /app/bootstrap/.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public /app/bootstrap/public
COPY deploy/launcher.mjs /app/launcher.mjs
COPY deploy/bootstrap-entrypoint.sh /app/bootstrap-entrypoint.sh
RUN chmod +x /app/bootstrap-entrypoint.sh \
    && printf '{"version":"%s","commit":"%s","builtAt":"%s"}\n' \
       "${APP_VERSION}" "${APP_BUILD_COMMIT}" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
       > /app/bootstrap/release-meta.json \
    && chown nextjs:nodejs /app/bootstrap/release-meta.json

# 持久化目录：统一挂载 /data（包含 runtime 自更新目录、db SQLite、storage 交付与媒体文件）
# 同时清理可能被 Next.js 文件追踪带入的源码、脚本与服务端 sourcemap
RUN rm -rf \
      /app/bootstrap/data \
      /app/bootstrap/storage \
      /app/bootstrap/src \
      /app/bootstrap/tests \
      /app/bootstrap/scripts \
      /app/bootstrap/deploy \
      /app/bootstrap/docker-compose*.yml \
    && find /app/bootstrap/.next -type f -name '*.map' -delete \
    && mkdir -p /data/runtime /data/db /data/storage \
    && chown -R nextjs:nodejs /data

VOLUME ["/data"]

# 入口脚本以 root 检查并修正挂载卷权限后，通过 gosu 降权为 nextjs (1001:1001) 运行应用
EXPOSE 3789

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3789/api/livez').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/app/bootstrap-entrypoint.sh"]
