import type { NextRequest } from "next/server";

type Bucket = { count: number; resetAt: number };

export type RateLimitResult = {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
};

// 进程内简易限流：单实例部署够用。
// 多实例 / Serverless 部署请替换为 Redis 或网关层限流。
export function createRateLimiter(max: number, windowMs: number) {
  const buckets = new Map<string, Bucket>();

  return function check(key: string): RateLimitResult {
    const now = Date.now();

    // 防止 Map 无限增长（异常流量下兜底清理）
    if (buckets.size > 10000) buckets.clear();

    const b = buckets.get(key);
    if (!b || now >= b.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return { ok: true, remaining: max - 1, retryAfterSec: 0 };
    }
    if (b.count >= max) {
      return {
        ok: false,
        remaining: 0,
        retryAfterSec: Math.ceil((b.resetAt - now) / 1000),
      };
    }
    b.count += 1;
    return { ok: true, remaining: max - b.count, retryAfterSec: 0 };
  };
}

export function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "unknown";
}
