import os from "node:os";
import { randomBytes } from "node:crypto";

/**
 * 可观测性全局配置与实例标识（单机优先，预留 serviceId/deploymentId/instanceId）。
 * 使用 globalThis 防止 Next.js 开发热重载期间生成多个实例 ID。
 */

const g = globalThis as unknown as {
  __obsInstanceId?: string;
  __obsStartedAt?: string;
};

if (!g.__obsInstanceId) {
  const host = os.hostname().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 12) || "node";
  g.__obsInstanceId = `${host}-${randomBytes(3).toString("hex")}`;
}
if (!g.__obsStartedAt) {
  g.__obsStartedAt = new Date().toISOString();
}

export const OBS_CONFIG = {
  service: process.env.OBS_SERVICE_NAME || "codenice-web",
  environment: process.env.NODE_ENV || "development",
  deploymentId: process.env.OBS_DEPLOYMENT_ID || "local",
  instanceId: g.__obsInstanceId,
  startedAt: g.__obsStartedAt,
  samplingIntervalSec: 60,
  logSink: {
    queueCapacity: 5000,
    batchSize: 100,
    flushIntervalMs: 1500,
  },
  // 固定延迟直方图上界（毫秒），支持跨桶合并计算 P50/P95/P99
  histogramBoundsMs: [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000],
} as const;

export function generateRequestId(): string {
  return `req_${Date.now().toString(36)}_${randomBytes(4).toString("hex")}`;
}
